import { describe, expect, it } from "vitest";
import { fitAuthors } from "./fit-authors";

describe("fitAuthors", () => {
  const authors = ["Alice Smith", "Bob Jones", "Catherine Lee"];
  const measure = (count: number) =>
    (authors.slice(0, count).join(", ") + (count < authors.length ? ", et al." : "")).length;

  it("shows all authors without reserving space for a suffix when they fit", () => {
    expect(fitAuthors(authors, authors.join(", ").length, measure)).toBe(3);
  });

  it("fits the most complete names alongside the suffix", () => {
    expect(fitAuthors(authors, "Alice Smith, Bob Jones, et al.".length, measure)).toBe(2);
    expect(fitAuthors(authors, "Alice Smith, et al.".length, measure)).toBe(1);
  });

  it("omits an entire name when it cannot fit and handles empty lists", () => {
    expect(fitAuthors(authors, 5, measure)).toBe(0);
    expect(fitAuthors([], 100, measure)).toBe(0);
    expect(fitAuthors(authors, 0, measure)).toBe(0);
  });
});
