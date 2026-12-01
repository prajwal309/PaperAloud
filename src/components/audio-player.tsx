"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronDown, ChevronUp, Circle, CircleDashed, Headphones, LoaderCircle, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Square, Volume2, VolumeX } from "lucide-react";
import type { Narrator } from "@/lib/speech/types";
import type { SpeechSegment } from "@/lib/speech/segments";
import type { NarrationMode } from "@/lib/narration/types";
import { bufferedRanges, chapterInfo } from "@/lib/speech/buffering";
import type { timeline } from "@/lib/speech/buffering";
import { AuthorList } from "./author-list";

export type PlayerView = {
  documentId: string;
  title: string;
  authors: string[];
  mode: NarrationMode;
  segment: SpeechSegment | null;
  chapters: { id: string; title: string; index: number }[];
  buffered: number[];
  completed: number[];
  generating: number | null;
  expanded: boolean;
  status: string;
  error: string;
  warning: string;
  notice: string;
  voice: Narrator;
  speed: number;
  volume: number;
  muted: boolean;
  playing: boolean;
  position: { index: number; total: number; elapsed: number; duration: number };
  timing: ReturnType<typeof timeline> | null;
  overall: number;
  togglePlayback: () => void;
  toggleExpanded: () => void;
  stop: () => void;
  changeSection: (direction: -1 | 1) => void;
  selectChapter: (index: number) => void;
  seek: (time: number) => void;
  changeVoice: (voice: Narrator) => void;
  changeSpeed: (speed: number) => void;
  changeVolume: (volume: number) => void;
  toggleMute: () => void;
  retry: () => void;
  clearAudio: () => void;
  clearModels: () => void;
};

function time(value: number) {
  const seconds = Math.max(0, Math.floor(value));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const remainder = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}` : `${minutes}:${remainder}`;
}

function Progress({ player }: { player: PlayerView }) {
  const { timing, position, overall } = player;
  if (!timing) return <div className="audio-progress-placeholder" aria-hidden="true" />;
  const total = timing.total || 1;
  const buffered = new Set(player.buffered);
  if (player.playing && position.duration > 0) buffered.add(position.index - 1);
  return (
    <div className="audio-progress">
      <span className="audio-time">{time(overall)}</span>
      <div className="audio-progress-track">
        <div className="audio-progress-rail" aria-hidden="true">
          {bufferedRanges(timing.lengths, buffered).map((range) => (
            <span key={range.start} className="audio-progress-buffered" style={{ left: `${range.start / total * 100}%`, width: `${range.length / total * 100}%` }} />
          ))}
          <span className="audio-progress-played" style={{ width: `${Math.min(overall / total * 100, 100)}%` }} />
        </div>
        <input aria-label="Seek through paper" aria-valuetext={`${time(overall)} of ${time(timing.total)}${timing.estimated ? ", estimated" : ""}`} type="range" min={0} max={timing.total} step={0.1} value={Math.min(overall, timing.total)} onChange={(event) => player.seek(Number(event.target.value))} />
      </div>
      <span className="audio-time" title={timing.estimated ? "Estimated total duration" : "Total duration"}>{timing.estimated ? "~" : ""}{time(timing.total)}</span>
    </div>
  );
}

function Transport({ player }: { player: PlayerView }) {
  const disabled = !player.segment;
  return (
    <div className="audio-transport" role="group" aria-label="Playback controls">
      <button className="audio-icon" title="Previous chapter" aria-label="Previous chapter" disabled={disabled} onClick={() => player.changeSection(-1)}><SkipBack size={18} /></button>
      <button className="audio-icon" title="Rewind 15 seconds" aria-label="Rewind 15 seconds" disabled={disabled} onClick={() => player.seek(player.overall - 15)}><RotateCcw size={19} /><span>15</span></button>
      <button className="audio-play" title={player.playing ? "Pause" : "Play"} aria-label={player.playing ? "Pause" : "Play"} disabled={disabled} onClick={player.togglePlayback}>{player.playing ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}</button>
      <button className="audio-icon" title="Forward 30 seconds" aria-label="Forward 30 seconds" disabled={disabled} onClick={() => player.seek(player.overall + 30)}><RotateCw size={19} /><span>30</span></button>
      <button className="audio-icon" title="Next chapter" aria-label="Next chapter" disabled={disabled} onClick={() => player.changeSection(1)}><SkipForward size={18} /></button>
    </div>
  );
}

function Settings({ player }: { player: PlayerView }) {
  return (
    <div className="audio-settings">
      <label>Speed
        <select value={player.speed} onChange={(event) => player.changeSpeed(Number(event.target.value))} aria-label="Playback speed">
          {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((value) => <option key={value} value={value}>{value}×</option>)}
        </select>
      </label>
      <div className="audio-voices" role="group" aria-label="Narrator voice">
        {(["female", "male"] as const).map((voice) => (
          <button key={voice} aria-pressed={player.voice === voice} onClick={() => player.changeVoice(voice)}>{voice === "female" ? "Female" : "Male"}</button>
        ))}
      </div>
      <div className="audio-volume">
        <button className="audio-icon" title={player.muted ? "Unmute" : "Mute"} aria-label={player.muted ? "Unmute" : "Mute"} onClick={player.toggleMute}>{player.muted || player.volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
        <input aria-label="Volume" type="range" min={0} max={1} step={0.05} value={player.muted ? 0 : player.volume} onChange={(event) => player.changeVolume(Number(event.target.value))} />
      </div>
    </div>
  );
}

function Chapters({ player }: { player: PlayerView }) {
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const activeId = player.segment?.sectionId;
  useEffect(() => {
    const list = listRef.current;
    const active = activeRef.current;
    if (!list || !active) return;
    const listBounds = list.getBoundingClientRect();
    const activeBounds = active.getBoundingClientRect();
    if (activeBounds.top < listBounds.top) list.scrollTop -= listBounds.top - activeBounds.top;
    else if (activeBounds.bottom > listBounds.bottom) list.scrollTop += activeBounds.bottom - listBounds.bottom;
  }, [activeId]);

  const completed = new Set(player.completed);
  const buffered = new Set(player.buffered);
  if (player.playing && player.position.duration > 0) buffered.add(player.position.index - 1);
  return (
    <section className="audio-chapters" aria-label="Chapters">
      <div className="audio-chapters-heading"><span>Chapters</span><span>{player.chapters.length || ""}</span></div>
      <div ref={listRef} className="audio-chapters-list">
        {!player.chapters.length && <p className="audio-chapters-empty">Preparing chapter navigation…</p>}
        {player.timing && player.chapters.map((chapter, index) => {
          const end = player.chapters[index + 1]?.index ?? player.position.total;
          const info = chapterInfo(chapter.index, end, player.timing!, completed, buffered, player.generating);
          const active = chapter.id === activeId;
          const Icon = active && player.playing && player.position.duration > 0 ? Headphones
            : info.status === "completed" ? CheckCircle2
              : info.status === "generating" ? LoaderCircle
                : info.status === "available" ? CircleDashed : Circle;
          return (
            <button key={`${chapter.id}-${chapter.index}`} ref={active ? activeRef : undefined} aria-current={active ? "true" : undefined} className="audio-chapter" onClick={() => player.selectChapter(chapter.index)} title={`${chapter.title} · ${info.status} · ${info.estimated ? "estimated" : "actual"} duration ${time(info.duration)}`}>
              <Icon size={16} aria-hidden="true" />
              <span className="audio-chapter-title">{chapter.title}<span className="sr-only">, {info.status}</span></span>
              <span className="audio-chapter-duration" aria-label={`${info.estimated ? "Estimated" : "Actual"} duration ${time(info.duration)}`}>{info.estimated ? "~" : ""}{time(info.duration)}</span>
            </button>
          );
        })}
      </div>
      <div className="audio-chapters-caption"><span>~ Estimated duration</span><Link href="/listening">Transcript &amp; cache</Link></div>
    </section>
  );
}

export function AudioPlayer({ player }: { player: PlayerView }) {
  const dockRef = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const update = () => setHeight(dock.getBoundingClientRect().height);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(dock);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div aria-hidden="true" style={{ height, flex: "none" }} />
      <aside ref={dockRef} aria-label="Audio player" className={`audio-player-dock ${player.expanded ? "is-expanded" : "is-collapsed"}`}>
        <div id="audio-workspace" className="audio-player-inner">
          <div className="audio-controls-panel">
            <div className="audio-player-heading">
              <div className="audio-player-metadata">
                {player.expanded && <p className="audio-eyebrow">{player.mode === "conclusion" ? "Authors' conclusion" : player.mode === "abstract" ? "Authors' abstract" : "Now listening"}</p>}
                <p className="audio-player-title" title={player.title}>{player.title}</p>
                <AuthorList authors={player.authors} />
                <p className="audio-player-chapter">{player.segment?.sectionTitle ?? "Preparing your paper"}</p>
              </div>
            </div>
            <div className="audio-player-main">
              <Transport player={player} />
              <div className="audio-timeline">
                <Progress player={player} />
                <div className="audio-progress-caption">
                  <span role="status">{player.status}</span>
                  {player.timing && <span>{player.timing.estimated ? "Estimated total" : "Total duration"} · {time(player.timing.actual)} generated</span>}
                </div>
              </div>
            </div>
            {player.notice && <p className="audio-message" role="status">{player.notice}</p>}
            {player.expanded && <Settings player={player} />}
            {player.error && <p role="alert" className="audio-message">{player.error}</p>}
            {(player.error || player.warning.startsWith("Buffering stopped:")) && player.segment && <button className="audio-text-button" onClick={player.retry}>Retry audio</button>}
            {player.warning && <details className="audio-details"><summary>Playback and extraction notes</summary><p>{player.warning}</p></details>}
          </div>
          {player.expanded && <Chapters player={player} />}
          <div className="audio-dock-actions">
            <button className="audio-icon" aria-label={player.expanded ? "Collapse player" : "Expand player"} title={player.expanded ? "Collapse player" : "Expand player"} aria-expanded={player.expanded} aria-controls="audio-workspace" onClick={player.toggleExpanded}>{player.expanded ? <ChevronDown size={20} /> : <ChevronUp size={20} />}</button>
            <button className="audio-icon" title="Stop and close player" aria-label="Stop and close player" onClick={player.stop}><Square size={16} /></button>
          </div>
        </div>
      </aside>
    </>
  );
}
