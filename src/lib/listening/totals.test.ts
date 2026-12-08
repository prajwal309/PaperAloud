import { afterEach, expect, it, vi } from "vitest";
import { readListeningTotals } from "./totals";

const db = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./store", () => ({
  listeningConfigured: () => true,
  listeningDatabase: () => db,
  listeningDatabaseReason: () => "database_connectivity",
  reportListeningProblem: vi.fn(),
}));

afterEach(() => db.query.mockReset());

it("reads canonical IDs in one batch, leaving absent papers at zero", async () => {
  db.query.mockResolvedValue({ rows: [{ paper: "2612.00001", points: "7" }] });
  expect(await readListeningTotals(["2612.00001", "2612.00001v2", "2612.00002", "invalid"]))
    .toEqual({ "2612.00001": 7 });
  expect(db.query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("ANY"), [["2612.00001", "2612.00002"]]);
});

it("distinguishes unknown scores from confirmed zeros", async () => {
  db.query.mockRejectedValue(new Error("unreachable"));
  expect(await readListeningTotals(["2612.00001"])).toBeNull();
});
