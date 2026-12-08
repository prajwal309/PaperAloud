"use client";

import { useEffect, useState } from "react";
import { normalizeListeningPaper } from "@/lib/listening/policy";

export function ListeningCount({ paper }: { paper: string }) {
  const id = normalizeListeningPaper(paper);
  const [result, setResult] = useState<{ id: string; count: number } | null>(null);

  useEffect(() => {
    if (!id) return;
    let request: AbortController | undefined;
    const refresh = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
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
    const counted = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) void refresh();
    };
    window.addEventListener("paperaloud:listen-counted", counted);
    void refresh();
    return () => {
      window.removeEventListener("paperaloud:listen-counted", counted);
      request?.abort();
    };
  }, [id]);

  return result && result.id === id
    ? <span className="text-xs text-[var(--muted)]" aria-live="polite">{result.count.toLocaleString()} listening points</span>
    : null;
}
