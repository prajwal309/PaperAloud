"use client";

import { AlignLeft, BookOpenCheck, FileText, LoaderCircle } from "lucide-react";
import type { NarrationMode } from "@/lib/narration/types";
import type { CachedDuration } from "@/lib/narration/duration-cache";
import { formatDurationEstimate } from "../lib/narration/duration";
import type { PlayerView } from "./audio-player";

const modes = [
  { value: "full", label: "Full Paper", Icon: FileText },
  { value: "abstract", label: "Abstract", Icon: AlignLeft },
  { value: "conclusion", label: "Conclusion", Icon: BookOpenCheck },
] as const;

export function ListeningModes({
  durations,
  onListen,
  player,
  documentId,
  calculatingModes = [],
}: {
  durations: Partial<Record<NarrationMode, CachedDuration>>;
  onListen: (mode: NarrationMode) => void;
  player: Pick<PlayerView, "documentId" | "mode" | "playing" | "status" | "error">;
  documentId: string;
  calculatingModes?: NarrationMode[];
}) {
  const activeMode = player.documentId === documentId && !player.error &&
    (player.playing || player.status === "Paused.") ? player.mode : undefined;
  const preparing = player.playing && !player.status.startsWith("Playing") && player.status !== "Resuming.";
  return (
    <div className="max-w-3xl">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Listening mode">
        {modes.map(({ value, label: modeLabel, Icon }) => {
          const duration = durations[value];
          const selected = activeMode === value;
          const loading = selected && preparing;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected}
              aria-busy={loading}
              onClick={() => onListen(value)}
              className={`flex min-w-0 flex-col items-start gap-1 border px-2 py-2 text-left sm:px-3 ${
                selected
                  ? "border-[var(--champagne)] bg-[var(--burgundy)] text-white"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--burgundy)]"
              }`}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Icon size={16} aria-hidden="true" /><span className="sr-only">Listen to </span>{modeLabel}{loading && <LoaderCircle size={14} className="animate-spin" aria-label="Preparing audio" />}</span>
              <span className={`text-xs ${selected ? "text-white/80" : "text-[var(--muted)]"}`}>
                {duration ? formatDurationEstimate(duration.seconds, duration.estimated) : calculatingModes.includes(value) ? "Calculating…" : "Estimated on playback"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
