import { expect, it } from "vitest";
import { formatFeedUpdateTime } from "./feed-update-time";

it("shows the full Eastern date even when UTC has already rolled over to the next day", () => {
  expect(formatFeedUpdateTime("2026-12-08T02:44:00.000Z")).toBe("December 7, 2026, at 9:44 PM EST");
});

it("automatically uses Eastern daylight time in summer", () => {
  expect(formatFeedUpdateTime("2026-07-07T13:04:00.000Z")).toBe("July 7, 2026, at 9:04 AM EDT");
});
