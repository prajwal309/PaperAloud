"use client";

import { useEffect, useRef, useState } from "react";
import { fitAuthors } from "@/lib/fit-authors";

export function AuthorList({ authors }: { authors: string[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [visibleCount, setVisibleCount] = useState(0);
  const allAuthors = authors.join(", ");
  const truncated = visibleCount < authors.length;
  const visibleAuthors = authors.slice(0, visibleCount).join(", ");

  useEffect(() => {
    const container = containerRef.current;
    const measureElement = measureRef.current;
    if (!container || !measureElement) return;
    let active = true;

    const update = () => {
      if (!active) return;
      const count = fitAuthors(authors, container.clientWidth, (candidate) => {
        measureElement.textContent = authors.slice(0, candidate).join(", ");
        if (candidate < authors.length) {
          measureElement.append(", ");
          const suffix = document.createElement("i");
          suffix.textContent = "et al.";
          measureElement.append(suffix);
        }
        return measureElement.getBoundingClientRect().width;
      });
      setVisibleCount(count);
    };

    const observer = new ResizeObserver(update);
    observer.observe(container);
    document.fonts?.addEventListener("loadingdone", update);
    void document.fonts?.ready.then(update);
    return () => {
      active = false;
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", update);
    };
  }, [authors]);

  if (authors.length === 0) return null;

  return (
    <div ref={containerRef} className="author-list-container mt-2">
      <span ref={measureRef} className="author-list-measure" aria-hidden="true" />
      <span className="sr-only">{allAuthors}</span>
      <span className="author-list-text" aria-hidden="true">
        {truncated ? <>{visibleAuthors && `${visibleAuthors}, `}<i>et al.</i></> : allAuthors}
      </span>
    </div>
  );
}
