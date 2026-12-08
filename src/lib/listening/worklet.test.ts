import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

it("meters rendered frames across pauses and underruns without counting seek offsets", () => {
  const messages: { type: string; wallMs?: number; mediaMs?: number }[] = [];
  type Processor = {
    handle: (message: object) => void;
    process: (input: unknown[], output: Float32Array[][]) => void;
  };
  let Worklet!: new () => Processor;
  const script = readFileSync(new URL("../../../public/audio-ring-processor.js", import.meta.url), "utf8");
  runInNewContext(script, {
    AudioWorkletProcessor: class {
      port = { postMessage: (message: typeof messages[number]) => messages.push(message) };
    },
    registerProcessor: (_name: string, value: typeof Worklet) => { Worklet = value; },
    sampleRate: 24000,
    currentTime: 0,
  });

  const output = [[new Float32Array(4800)]];
  const worklet = new Worklet();
  worklet.handle({ type: "reset", session: 1 });
  worklet.handle({ type: "begin-segment", index: 4, offset: 50 });
  worklet.handle({ type: "pcm", samples: new Float32Array(4800) });
  worklet.process([], output);
  expect(messages.filter(({ type }) => type === "rendered")).toHaveLength(0);
  worklet.handle({ type: "speed", speed: 2 });
  worklet.handle({ type: "resume" });
  worklet.process([], output);
  worklet.process([], output);
  worklet.handle({ type: "pause" });
  expect(messages.filter(({ type }) => type === "rendered")).toEqual([
    { type: "rendered", session: 1, wallMs: 100, mediaMs: 200 },
  ]);
});
