import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  addVoice: vi.fn(),
  stream: vi.fn(),
  dispose: vi.fn(),
  cancel: vi.fn(),
  chunks: [new Float32Array([0.1, 0.2]), new Float32Array([0.3])],
}));

vi.mock("phonon-tts", () => ({
  PhononTTS: { load: mocks.load },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

describe("Pocket browser streaming prototype", () => {
  it("loads one persistent runtime and exposes native PCM chunks without concatenating them", async () => {
    const { PocketEngine, POCKET_VOICES } = await import("./pocket-engine");
    const stream = {
      sampleRate: 24000,
      done: Promise.resolve({ frames: 2, cancelled: false }),
      cancel: mocks.cancel,
      async *[Symbol.asyncIterator]() {
        for (const chunk of mocks.chunks) yield chunk;
      },
    };
    const runtime = {
      device: "cpu",
      voices: [] as string[],
      addVoice: mocks.addVoice,
      stream: mocks.stream,
      dispose: mocks.dispose,
    };
    mocks.load.mockResolvedValue(runtime);
    mocks.addVoice.mockImplementation(async (name: string) => {
      runtime.voices.push(name);
    });
    mocks.stream.mockReturnValue(stream);
    vi.stubGlobal("Worker", class {});
    vi.stubGlobal("WebAssembly", {});

    const engine = new PocketEngine();
    const firstInit = engine.initialize(() => {});
    const secondInit = engine.initialize(() => {});
    await expect(firstInit).resolves.toBe("wasm");
    await expect(secondInit).resolves.toBe("wasm");
    expect(mocks.load).toHaveBeenCalledTimes(1);

    const speech = await engine.stream("A scientific paragraph.", "female");
    const output: Float32Array[] = [];
    for await (const chunk of speech.chunks) output.push(chunk);
    await speech.done;

    expect(mocks.addVoice).toHaveBeenCalledOnce();
    expect(mocks.addVoice).toHaveBeenCalledWith(POCKET_VOICES.female.name, POCKET_VOICES.female.url);
    expect(mocks.stream).toHaveBeenCalledWith("A scientific paragraph.", {
      voice: POCKET_VOICES.female.name,
      signal: undefined,
    });
    expect(output).toEqual(mocks.chunks);
    expect(output[0]).not.toBe(output[1]);
    engine.dispose();
    expect(mocks.dispose).toHaveBeenCalledOnce();
  });

  it("cancels a native stream when its consumer stops reading", async () => {
    const { PocketEngine } = await import("./pocket-engine");
    const runtime = {
      device: "webgpu",
      voices: ["Easton"],
      addVoice: mocks.addVoice,
      stream: mocks.stream,
      dispose: mocks.dispose,
    };
    mocks.load.mockResolvedValue(runtime);
    mocks.stream.mockReturnValue({
      sampleRate: 24000,
      done: Promise.resolve({ cancelled: true }),
      cancel: mocks.cancel,
      async *[Symbol.asyncIterator]() {
        yield mocks.chunks[0];
        yield mocks.chunks[1];
      },
    });
    vi.stubGlobal("Worker", class {});
    vi.stubGlobal("WebAssembly", {});

    const engine = new PocketEngine();
    await expect(engine.initialize(() => {})).resolves.toBe("webgpu");
    const speech = await engine.stream("Cancel this stream.", "male");
    for await (const chunk of speech.chunks) {
      expect(chunk).toBe(mocks.chunks[0]);
      break;
    }
    expect(mocks.cancel).toHaveBeenCalledOnce();
    engine.dispose();
  });

  it("warms the existing engine silently with the selected voice", async () => {
    const { PocketEngine, POCKET_VOICES } = await import("./pocket-engine");
    const runtime = {
      device: "cpu",
      voices: [] as string[],
      addVoice: mocks.addVoice,
      stream: mocks.stream,
      dispose: mocks.dispose,
    };
    mocks.load.mockResolvedValue(runtime);
    mocks.addVoice.mockImplementation(async (name: string) => { runtime.voices.push(name); });
    mocks.stream.mockReturnValue({
      sampleRate: 24000,
      done: Promise.resolve({ cancelled: false }),
      cancel: mocks.cancel,
      async *[Symbol.asyncIterator]() { yield mocks.chunks[0]; },
    });
    vi.stubGlobal("Worker", class {});
    vi.stubGlobal("WebAssembly", {});

    const engine = new PocketEngine();
    await engine.initialize(() => {});
    await engine.warmup("female");
    await engine.stream("A paper.", "female");
    expect(mocks.load).toHaveBeenCalledOnce();
    expect(mocks.addVoice).toHaveBeenCalledOnce();
    expect(mocks.stream).toHaveBeenNthCalledWith(1, "Research.", {
      voice: POCKET_VOICES.female.name,
      signal: undefined,
    });
    expect(mocks.stream).toHaveBeenNthCalledWith(2, "A paper.", {
      voice: POCKET_VOICES.female.name,
      signal: undefined,
    });
    engine.dispose();
  });

  it("allows initialization to retry after a failed download", async () => {
    const { PocketEngine } = await import("./pocket-engine");
    mocks.load.mockRejectedValueOnce(new Error("download failed")).mockResolvedValueOnce({
      device: "cpu",
      voices: [],
      dispose: mocks.dispose,
    });
    vi.stubGlobal("Worker", class {});
    vi.stubGlobal("WebAssembly", {});
    const engine = new PocketEngine();
    await expect(engine.initialize(() => {})).rejects.toThrow("download failed");
    await expect(engine.initialize(() => {})).resolves.toBe("wasm");
    expect(mocks.load).toHaveBeenCalledTimes(2);
    engine.dispose();
  });
});
