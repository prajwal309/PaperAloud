"use client";

import { useCallback, useEffect, useState } from "react";
import type { ListingDates } from "./listing-dates";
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

  const updateListingDates = useCallback((dates: ListingDates) => {
    setPapers((current) => {
      let changed = false;
      const next = current.map((paper) => {
        if (paper.listingDate || !dates[paper.arxivId]) return paper;
        changed = true;
        return { ...paper, listingDate: dates[paper.arxivId] };
      });
      if (changed) localStorage.setItem(KEY, JSON.stringify(next));
      return changed ? next : current;
    });
  }, []);

  return { papers, save, remove, updateListingDates };
}
