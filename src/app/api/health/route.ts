import { connection } from "next/server";
import { readStoredFeed, researchErrorDetails } from "../../../lib/research";
import { redisConfigured, ResearchStoreError } from "../../../lib/research-store";

export async function GET() {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  const unavailable = { snapshotAvailable: false, lastSuccessfulArxivRefresh: null };
  if (!redisConfigured()) {
    return Response.json({ redis: "not_configured", ...unavailable }, { status: 503, headers });
  }

  try {
    const snapshot = await readStoredFeed();
    const snapshotAvailable = snapshot !== null && ("days" in snapshot
      ? snapshot.days.some((day) => day.papers.length > 0)
      : snapshot.papers.length > 0);
    return Response.json({
      redis: "connected",
      snapshotAvailable,
      lastSuccessfulArxivRefresh: snapshot?.updatedAt ?? null,
    }, { status: snapshotAvailable ? 200 : 503, headers });
  } catch (error) {
    console.warn("research.health.failed", researchErrorDetails(error));
    const redis = error instanceof ResearchStoreError ? "unavailable" : "connected";
    return Response.json({ redis, ...unavailable }, { status: 503, headers });
  }
}
