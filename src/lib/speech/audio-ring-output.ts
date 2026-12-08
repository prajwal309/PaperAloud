export type AudioRingEvents = {
  onStarted: () => void;
  onRendered?: (wallMs: number, mediaMs: number) => void;
  onProgress: (index: number, elapsed: number) => void;
  onSegmentEnded: (index: number) => void;
  onUnderrun: (durationMs: number) => void;
  onEnded: () => void;
};

type PendingWrite = {
  resolve: () => void;
  reject: (error: Error) => void;
};

export class AudioRingOutput {
  private readonly node: AudioWorkletNode;
  private sequence = 0;
  private session = 0;
  private pending = new Map<number, PendingWrite>();
  private disposed = false;

  private constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
    private readonly events: AudioRingEvents,
  ) {
    this.node = new AudioWorkletNode(context, "paperaloud-audio-ring", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.node.port.onmessage = (event: MessageEvent<{ type: string; id?: number; index?: number; elapsed?: number; cancelled?: boolean; session?: number; durationMs?: number; wallMs?: number; mediaMs?: number }>) => {
      const message = event.data;
      if (message.type === "ack" && message.id !== undefined) {
        const request = this.pending.get(message.id);
        if (!request) return;
        this.pending.delete(message.id);
        if (message.cancelled) request.reject(new DOMException("Audio output was reset.", "AbortError"));
        else request.resolve();
      } else if (message.session !== this.session) return;
      else if (message.type === "started") this.events.onStarted();
      else if (message.type === "rendered" && message.wallMs !== undefined && message.mediaMs !== undefined) {
        this.events.onRendered?.(message.wallMs, message.mediaMs);
      } else if (message.type === "progress" && message.index !== undefined && message.elapsed !== undefined) {
        this.events.onProgress(message.index, message.elapsed);
      } else if (message.type === "segment-ended" && message.index !== undefined) this.events.onSegmentEnded(message.index);
      else if (message.type === "underrun-end") this.events.onUnderrun(message.durationMs ?? 0);
      else if (message.type === "ended") this.events.onEnded();
    };
    this.node.connect(destination);
  }

  static async create(context: AudioContext, destination: AudioNode, events: AudioRingEvents) {
    await context.audioWorklet.addModule("/audio-ring-processor.js");
    return new AudioRingOutput(context, destination, events);
  }

  beginSegment(index: number, offset: number) {
    this.node.port.postMessage({ type: "begin-segment", index, offset });
  }

  endSegment(index: number) {
    this.node.port.postMessage({ type: "end-segment", index });
  }

  enqueue(samples: Float32Array) {
    if (this.disposed) return Promise.reject(new Error("Audio output has been disposed."));
    if (!samples.length) return Promise.resolve();
    const id = ++this.sequence;
    const copy = samples.slice();
    return new Promise<void>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.node.port.postMessage({ type: "pcm", id, samples: copy }, [copy.buffer]);
    });
  }

  setStartThreshold(seconds: number) {
    this.node.port.postMessage({ type: "threshold", samples: Math.max(1, Math.floor(seconds * 24000)) });
  }

  setSpeed(speed: number) {
    this.node.port.postMessage({ type: "speed", speed });
  }

  start() {
    this.node.port.postMessage({ type: "resume" });
  }

  pause() {
    this.node.port.postMessage({ type: "pause" });
  }

  finish() {
    this.node.port.postMessage({ type: "finish" });
  }

  reset(session: number) {
    this.session = session;
    for (const [id, request] of this.pending) {
      this.pending.delete(id);
      request.reject(new DOMException("Audio output was reset.", "AbortError"));
    }
    this.node.port.postMessage({ type: "reset", session });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.reset(-1);
    this.node.port.close();
    this.node.disconnect();
  }
}
