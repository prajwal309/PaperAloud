"use client";

import { useEffect, useState } from "react";
import { reportScoreSyncProblem, useListeningScores } from "@/lib/listening/scores";
import { normalizeListeningPaper } from "@/lib/listening/policy";

export function ListeningCount({ paper }: { paper: string }) {
  const id = normalizeListeningPaper(paper);
  const scores = useListeningScores();
  const [result, setResult] = useState<{ id: string; count: number } | null>(null);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch(`/api/listening?paper=${encodeURIComponent(id)}`, {
          credentials: "omit",
          signal: controller.signal,
        });
        if (!response.ok) {
          reportScoreSyncProblem("score_read_failed");
          return;
        }
        const { count } = await response.json();
        if (!controller.signal.aborted && Number.isSafeInteger(count)) setResult({ id, count });
      } catch {
        if (!controller.signal.aborted) reportScoreSyncProblem("score_read_failed");
      }
    };
    void refresh();
    return () => controller.abort();
  }, [id]);

  if (!id) return null;
  const count = Math.max(scores[id] ?? -1, result?.id === id ? result.count : -1);
  return <span className="text-xs text-[var(--muted)]" aria-live="polite">
    {count < 0 ? "Listening count unavailable" : `${count.toLocaleString()} listening points`}
  </span>;
}
