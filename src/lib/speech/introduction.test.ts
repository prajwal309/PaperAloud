import { describe, expect, it } from "vitest";
import type { DocumentMetadata } from "../document-schema";
import { introductionSegment } from "./introduction";
import { segmentDuration } from "./buffering";

const metadata: DocumentMetadata = {
  identifier: "paper",
  title: "A Study of Exoplanets",
  authors: ["Ada Lovelace", "Grace Hopper"],
  affiliations: ["An unrelated affiliation"],
  firstAuthorAffiliation: "Example University, 42 Main Street, Boston, MA 02115, USA",
  abstract: "",
};

describe("paper introduction", () => {
  it("uses the first author's explicitly associated first affiliation", () => {
    const intro = introductionSegment(metadata, "paper");
    expect(intro.text).toBe("A paper by Ada Lovelace from Example University, and colleagues.");
    expect(intro.text).not.toContain("A Study of Exoplanets");
    expect(intro.pauseAfterSeconds).toBe(0.3);
    expect(segmentDuration(intro)).toBeGreaterThan(segmentDuration({ ...intro, pauseAfterSeconds: 0 }));
  });

  it("omits unverified affiliations and colleagues for a single author", () => {
    const intro = introductionSegment({ ...metadata, authors: ["Ada Lovelace"], firstAuthorAffiliation: undefined }, "paper");
    expect(intro.text).toBe("A paper by Ada Lovelace.");
    expect(intro.text).not.toContain("An unrelated affiliation");
  });

  it("omits the author clause if no author is known", () => {
    expect(introductionSegment({ ...metadata, authors: [] }, "upload").text).toBe("A paper.");
  });

  it("uses the first institution rather than a department or later affiliation", () => {
    const firstAuthorAffiliation = "Department of Physics, Example University, Other Institute, London";
    expect(introductionSegment({ ...metadata, firstAuthorAffiliation }, "paper").text)
      .toBe("A paper by Ada Lovelace from Example University, and colleagues.");
  });

  it("omits an affiliation when no institution can be identified", () => {
    expect(introductionSegment({ ...metadata, firstAuthorAffiliation: "123 Main Street, Boston" }, "paper").text)
      .toBe("A paper by Ada Lovelace, and colleagues.");
  });

  it("retains a campus name that is part of an institution's official name", () => {
    const firstAuthorAffiliation = "University of California, Berkeley, Berkeley, CA 94720, USA";
    expect(introductionSegment({ ...metadata, firstAuthorAffiliation }, "paper").text)
      .toBe("A paper by Ada Lovelace from University of California, Berkeley, and colleagues.");
  });
});
