"use client";

import { useSyncExternalStore } from "react";
import { normalizeListeningPaper } from "./policy";

type Scores = Readonly<Record<string, number>>;
const empty: Scores = {};
let scores = empty;
let channel: BroadcastChannel | undefined;
const subscribers = new Set<() => void>();
const reported = new Set<string>();

export function reportScoreSyncProblem(reason: "channel_unavailable" | "channel_send_failed" | "score_read_failed") {
  if (reported.has(reason)) return;
  reported.add(reason);
  console.warn("listening.sync", { reason });
}

function broadcast(message: object) {
  try {
    channel?.postMessage(message);
  } catch {
    reportScoreSyncProblem("channel_send_failed");
  }
}

function accept(paper: unknown, count: unknown): boolean {
  const id = normalizeListeningPaper(paper);
  if (!id || typeof count !== "number" || !Number.isSafeInteger(count) || count <= (scores[id] ?? 0)) return false;
  scores = { ...scores, [id]: count };
  subscribers.forEach((notify) => notify());
  return true;
}

function connect() {
  if (channel) return;
  try {
    channel = new window.BroadcastChannel("paperaloud-listening");
  } catch {
    reportScoreSyncProblem("channel_unavailable");
    return;
  }
  channel.onmessage = ({ data }) => {
    if (data?.type === "scores-request") {
      if (Object.keys(scores).length) broadcast({ type: "scores", scores });
    } else if (data?.type === "scores" && data.scores && typeof data.scores === "object") {
      for (const [paper, count] of Object.entries(data.scores)) accept(paper, count);
    } else {
      accept(data?.paper, data?.count);
    }
  };
  broadcast({ type: "scores-request" });
}

export function publishListeningScore(paper: string, count: number) {
  if (!accept(paper, count)) return;
  connect();
  broadcast({ paper, count });
}

function subscribe(notify: () => void) {
  connect();
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}

export function useListeningScores() {
  return useSyncExternalStore(subscribe, () => scores, () => empty);
}
