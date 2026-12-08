// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Publication } from "../lib/research";
import { ResearchList } from "./research-list";
import { publishListeningScore } from "../lib/listening/scores";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("./speech-player", () => ({
  useSpeechPlayer: () => ({ listenPaper: vi.fn(), player: { documentId: "", mode: "full", playing: false, status: "", error: "" } }),
}));

function paper(number: number, date: string, title: string, topic: Publication["topic"] = "Planet Formation"): Publication {
  const id = `2612.${String(number).padStart(5, "0")}`;
  return {
    id, arxivId: id, title, authors: ["A. Researcher"], abstract: "Paper abstract.", topic,
    listingDate: date, submitted: `${date}T12:00:00Z`, pdfUrl: "", absUrl: `https://arxiv.org/abs/${id}`,
  };
}

describe("paper listings", () => {
  let container: HTMLDivElement;
  let root: Root;
  const latest = paper(1, "2026-12-07", "Recent atmosphere", "Exoplanet Atmospheres");
  const older = paper(2, "2026-12-05", "A much longer historic title about the origin and evolution of planetary rings");
  const tied = paper(3, "2026-12-06", "A newer study of planetary rings");
  const fillers = Array.from({ length: 21 }, (_, index) => paper(index + 10, "2026-12-07", `Additional planet study ${index}`));
  const papers = [latest, ...fillers, tied, older];
  const render = () => act(() => root.render(<ResearchList papers={papers} listeningTotals={{
    [older.id]: 5,
    [tied.id]: 5,
  }} />));
  const rows = () => [...container.querySelectorAll("article")];
  const titles = () => rows().map((row) => row.querySelector("h3")?.textContent);
  const sorted = (value: string) => changeSelect("Sort papers", value);

  function changeSelect(label: string, value: string) {
    const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("defaults to popularity across the full collection, then pages and sorts chronologically", () => {
    render();
    expect(titles().slice(0, 3)).toEqual([tied.title, older.title, latest.title]);
    expect(rows()).toHaveLength(20);
    expect(rows()[0].classList.contains("paper-row-most-played")).toBe(true);
    const badges = container.querySelectorAll(".paper-popularity-badge");
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toBe("Most Popular");
    expect(badges[0].nextElementSibling).toBe(rows()[0].querySelector(".paper-title-row"));
    expect(rows()[2].querySelector(".paper-listening-count")?.textContent).toContain("0");
    expect(container.querySelector(".lucide-bookmark")).toBeNull();
    for (const row of rows()) {
      expect(row.querySelector(".paper-title-row > .paper-listening-count")?.tagName).toBe("SPAN");
      expect(row.querySelector(".paper-listening-count svg.lucide-headphones")).not.toBeNull();
    }

    sorted("chronology");
    expect(titles()[0]).toBe(latest.title);
    expect(titles()).not.toContain(tied.title);
    const load = [...container.querySelectorAll("button")].find(({ textContent }) => textContent === "Load more")!;
    act(() => load.click());
    expect(titles().slice(-2)).toEqual([tied.title, older.title]);
    expect(rows().find((row) => row.classList.contains("paper-row-most-played"))?.querySelector("h3")?.textContent)
      .toBe(tied.title);
  });

  it("applies date, category and search filters before sorting", () => {
    render();
    const filter = [...container.querySelectorAll(".filter-button")].find(({ textContent }) => textContent === "Planet Formation") as HTMLButtonElement;
    act(() => filter.click());
    const search = container.querySelector<HTMLInputElement>("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "rings");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(titles()).toEqual([tied.title, older.title]);
    changeSelect("Filter by publication date", "2026-12-05");
    expect(titles()).toEqual([older.title]);
    sorted("chronology");
    expect(titles()).toEqual([older.title]);
    expect(rows()[0].classList.contains("paper-row-most-played")).toBe(true);
  });

  it("shows unknown instead of zero when the score database is unavailable", () => {
    act(() => root.render(<ResearchList papers={papers} listeningTotals={null} />));
    expect(rows()[0].querySelector(".paper-listening-count > span")?.textContent).toBe("—");
    expect(rows()[0].querySelector(".paper-listening-count")?.textContent).toContain("Listening count unavailable");
  });

  it("uses the server-confirmed score to reorder across a remount without another request", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render();
    act(() => publishListeningScore(older.id, 8));
    act(() => publishListeningScore(older.id, 6));
    expect(fetch).not.toHaveBeenCalled();
    expect(titles()[0]).toBe(older.title);
    expect(rows()[0].classList.contains("paper-row-most-played")).toBe(true);
    expect(rows()[0].querySelector(".paper-listening-count")?.textContent).toContain("8");
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(titles()[0]).toBe(older.title);
  });
});
