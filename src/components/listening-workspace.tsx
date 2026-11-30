"use client";

import Link from "next/link";
import { useSpeechPlayer } from "./speech-player";

export function ListeningWorkspace() {
  const { player } = useSpeechPlayer();
  return (
    <main className="mx-auto w-full max-w-[860px] flex-1 px-5 py-10 lg:px-8 lg:py-14">
      <p className="eyebrow">Listening workspace</p>
      <h1 className="mt-4 font-sans text-[32px] font-medium md:text-[38px]">Your listening workspace</h1>
      {player.title ? (
        <div className="mt-8 border-y border-[var(--line)] py-8">
          <h2 className="text-xl font-medium">{player.title}</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">Playback and chapter navigation are available in the player below.</p>
          {player.segment && <details className="mt-6 text-sm leading-7 text-[var(--muted)]"><summary className="cursor-pointer text-[var(--burgundy)]">Current transcript</summary><p className="mt-3">{player.segment.text}</p>{player.segment.warnings.map((warning, index) => <p key={index} className="mt-2">{warning}</p>)}</details>}
          <div className="mt-6 flex flex-wrap gap-5 text-xs text-[var(--burgundy)] underline underline-offset-4"><button onClick={player.clearAudio}>Clear audio cache</button><button onClick={player.clearModels}>Clear downloaded model</button></div>
        </div>
      ) : (
        <div className="mt-8 border-y border-[var(--line)] py-10">
          <p className="text-sm leading-7 text-[var(--muted)]">Choose a publication to begin listening. Your player will stay with you as you explore.</p>
          <Link href="/discover" className="primary-button mt-5">Discover papers</Link>
        </div>
      )}
    </main>
  );
}
