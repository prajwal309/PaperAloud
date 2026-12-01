// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ListeningModes } from "./listening-modes";

describe("listening mode selection", () => {
  const idlePlayer = { documentId: "", mode: "full" as const, playing: false, status: "", error: "" };

  it("starts each mode directly with no secondary button", () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onListen = vi.fn();
    act(() => root.render(<ListeningModes documentId="paper" player={idlePlayer} onListen={onListen} durations={{
      full: { seconds: 600, estimated: true },
      abstract: { seconds: 120, estimated: true },
      conclusion: { seconds: 180, estimated: true },
    }} />));
    const choices = [...container.querySelectorAll<HTMLButtonElement>('[aria-pressed]')];
    expect(choices.map((button) => button.textContent)).toEqual(["Listen to Full Paper~10 min", "Listen to Abstract~2 min", "Listen to Conclusion~3 min"]);
    expect(choices.every((button) => button.getAttribute("aria-pressed") === "false")).toBe(true);
    expect(container.querySelectorAll("button")).toHaveLength(3);
    for (const [index, mode] of [[0, "full"], [1, "abstract"], [2, "conclusion"]] as const) {
      act(() => choices[index].click());
      expect(onListen).toHaveBeenLastCalledWith(mode);
    }
    expect(onListen).toHaveBeenCalledTimes(3);
    act(() => root.unmount());
    container.remove();
  });

  it("distinguishes pending estimates from not-yet-retrieved text without blocking playback", () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement("div");
    const root = createRoot(container);
    const onListen = vi.fn();
    act(() => root.render(<ListeningModes documentId="paper" player={idlePlayer} onListen={onListen} durations={{}} calculatingModes={["conclusion"]} />));
    const choices = [...container.querySelectorAll<HTMLButtonElement>("[aria-pressed]")];
    expect(choices[0].textContent).toContain("Estimated on playback");
    expect(choices[2].textContent).toContain("Calculating…");
    expect(choices[0].disabled).toBe(false);
    act(() => choices[0].click());
    expect(onListen).toHaveBeenCalledWith("full");
    act(() => choices[2].click());
    expect(onListen).toHaveBeenLastCalledWith("conclusion");
    act(() => root.unmount());
  });

  it("shows preparation and active state only for the current paper and mode", () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement("div");
    const root = createRoot(container);
    const player = { documentId: "paper", mode: "abstract" as const, playing: true, status: "Preparing abstract…", error: "" };
    const render = (next: typeof player, documentId = "paper") =>
      root.render(<ListeningModes documentId={documentId} player={next} onListen={() => {}} durations={{}} />);
    act(() => render(player));
    const choices = [...container.querySelectorAll<HTMLButtonElement>("[aria-pressed]")];
    expect(choices.map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    expect(choices[1].getAttribute("aria-busy")).toBe("true");
    expect(choices[1].querySelector('[aria-label="Preparing audio"]')).not.toBeNull();
    act(() => render({ ...player, status: "Playing." }));
    expect(choices[1].getAttribute("aria-pressed")).toBe("true");
    expect(choices[1].getAttribute("aria-busy")).toBe("false");
    act(() => render({ ...player, playing: false, status: "Paused." }));
    expect(choices[1].getAttribute("aria-pressed")).toBe("true");
    act(() => render(player, "another-paper"));
    expect(choices.every((button) => button.getAttribute("aria-pressed") === "false")).toBe(true);
    act(() => render({ ...player, playing: false, error: "Unavailable" }));
    expect(choices.every((button) => button.getAttribute("aria-pressed") === "false")).toBe(true);
    act(() => root.unmount());
  });
});
