class PaperAloudAudioRingProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = 1 << 18;
    this.ring = new Float32Array(this.capacity);
    this.readCursor = 0;
    this.writeCursor = 0;
    this.pendingWrite = null;
    this.markers = [];
    this.activeSegment = null;
    this.startThreshold = 3840;
    this.speed = 1;
    this.paused = true;
    this.started = false;
    this.finished = false;
    this.ended = false;
    this.starved = false;
    this.progressCursor = 0;
    this.starvedAt = 0;
    this.session = 0;
    this.renderedFrames = 0;
    this.renderedSamples = 0;
    this.port.onmessage = ({ data }) => this.handle(data);
  }

  handle(message) {
    if (message.type === "pcm") {
      if (this.pendingWrite) {
        this.port.postMessage({ type: "ack", id: message.id, cancelled: true });
        return;
      }
      this.write(message);
    } else if (message.type === "begin-segment") {
      this.markers.push({ type: "start", at: this.writeCursor, index: message.index, offset: message.offset });
    } else if (message.type === "end-segment") {
      this.markers.push({ type: "end", at: this.writeCursor, index: message.index });
    } else if (message.type === "threshold") {
      this.startThreshold = Math.max(1, message.samples);
    } else if (message.type === "speed") {
      this.speed = Math.min(2, Math.max(0.5, message.speed));
    } else if (message.type === "pause") {
      this.reportRendered();
      this.paused = true;
    } else if (message.type === "resume") {
      this.paused = false;
    } else if (message.type === "finish") {
      this.finished = true;
    } else if (message.type === "reset") {
      if (this.pendingWrite) this.port.postMessage({ type: "ack", id: this.pendingWrite.id, cancelled: true });
      this.pendingWrite = null;
      this.session = message.session;
      this.renderedFrames = 0;
      this.renderedSamples = 0;
      this.readCursor = 0;
      this.writeCursor = 0;
      this.markers = [];
      this.activeSegment = null;
      this.paused = true;
      this.started = false;
      this.finished = false;
      this.ended = false;
      this.starved = false;
      this.starvedAt = 0;
      this.progressCursor = 0;
    }
  }

  write(message) {
    const samples = message.samples;
    const used = this.writeCursor - this.readCursor;
    if (this.capacity - used < samples.length) {
      this.pendingWrite = message;
      return;
    }
    for (let index = 0; index < samples.length; index++) {
      this.ring[(this.writeCursor + index) % this.capacity] = samples[index];
    }
    this.writeCursor += samples.length;
    this.port.postMessage({ type: "ack", id: message.id });
  }

  advanceMarkers() {
    while (this.markers.length && this.markers[0].at <= this.readCursor) {
      const marker = this.markers.shift();
      if (marker.type === "start") {
        this.activeSegment = marker;
        this.port.postMessage({ type: "segment-started", index: marker.index, session: this.session });
      } else {
        this.port.postMessage({ type: "segment-ended", index: marker.index, session: this.session });
      }
    }
  }

  sampleAt(position) {
    const first = Math.floor(position);
    const fraction = position - first;
    const a = this.ring[first % this.capacity];
    const b = first + 1 < this.writeCursor ? this.ring[(first + 1) % this.capacity] : a;
    return a + (b - a) * fraction;
  }

  reportRendered() {
    if (!this.renderedFrames) return;
    this.port.postMessage({
      type: "rendered",
      wallMs: this.renderedFrames / sampleRate * 1000,
      mediaMs: this.renderedSamples / 24,
      session: this.session,
    });
    this.renderedFrames = 0;
    this.renderedSamples = 0;
  }

  process(_inputs, outputs) {
    const output = outputs[0]?.[0];
    if (!output) return true;
    output.fill(0);
    if (this.paused) return true;

    let available = this.writeCursor - this.readCursor;
    if (!this.started) {
      if (available < this.startThreshold && !(this.finished && available > 0)) return true;
      this.started = true;
      this.port.postMessage({ type: "started", session: this.session });
    }

    const step = (24000 / sampleRate) * this.speed;
    let rendered = 0;
    for (let frame = 0; frame < output.length; frame++) {
      this.advanceMarkers();
      available = this.writeCursor - this.readCursor;
      if (available < step) break;
      output[frame] = this.sampleAt(this.readCursor);
      this.readCursor += step;
      rendered++;
    }

    this.renderedFrames += rendered;
    this.renderedSamples += rendered * step;
    if (this.renderedFrames >= sampleRate / 5) this.reportRendered();

    if (rendered < output.length && !this.finished) {
      if (!this.starved) {
        this.starvedAt = currentTime;
        this.port.postMessage({ type: "underrun", session: this.session });
      }
      this.starved = true;
    } else if (this.starved && rendered > 0) {
      this.port.postMessage({ type: "underrun-end", durationMs: (currentTime - this.starvedAt) * 1000, session: this.session });
      this.starved = false;
    }
    this.advanceMarkers();

    if (this.pendingWrite && this.capacity - (this.writeCursor - this.readCursor) >= this.pendingWrite.samples.length) {
      const pending = this.pendingWrite;
      this.pendingWrite = null;
      this.write(pending);
    }

    if (this.activeSegment && this.readCursor - this.progressCursor >= 2400) {
      this.progressCursor = this.readCursor;
      this.port.postMessage({
        type: "progress",
        index: this.activeSegment.index,
        elapsed: this.activeSegment.offset + (this.readCursor - this.activeSegment.at) / 24000,
        session: this.session,
      });
    }
    if (this.finished && !this.pendingWrite && this.writeCursor - this.readCursor < step && !this.ended) {
      this.reportRendered();
      this.ended = true;
      this.port.postMessage({ type: "ended", session: this.session });
    }
    return true;
  }
}

registerProcessor("paperaloud-audio-ring", PaperAloudAudioRingProcessor);
