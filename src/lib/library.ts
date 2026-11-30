"use client";

import { useEffect, useState } from "react";
import type { Publication } from "./research";

const KEY = "auditoria-library";

export function useLibrary() {
  const [papers, setPapers] = useState<Publication[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const sync = () => {
      try {
        setPapers(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
      } catch {
        setPapers([]);
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const save = (paper: Publication) => {
    setPapers((current) => {
      const next = current.some((item) => item.id === paper.id)
        ? current.filter((item) => item.id !== paper.id)
        : [paper, ...current];
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  };

  const remove = (id: string) => {
    setPapers((current) => {
      const next = current.filter((paper) => paper.id !== id);
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  };

  return { papers, save, remove };
}
