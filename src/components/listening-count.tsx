"use client";

import { useEffect, useState } from "react";
import { useListeningScores } from "@/lib/listening/scores";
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
        if (!response.ok) return;
        const { count } = await response.json();
        if (!controller.signal.aborted && Number.isSafeInteger(count)) setResult({ id, count });
      } catch {
        // Counts are optional when the network or store is unavailable.
      }
    };
    void refresh();
    return () => controller.abort();
  }, [id]);

  if (!id) return null;
  const count = Math.max(scores[id] ?? 0, result?.id === id ? result.count : 0);
  return <span className="text-xs text-[var(--muted)]" aria-live="polite">{count.toLocaleString()} listening points</span>;
}
