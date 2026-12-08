import { timingSafeEqual } from "node:crypto";
import { postgresDatabase } from "../../../../lib/postgres";
import { updateResearchFeed } from "../../../../lib/research-ingest";

export const maxDuration = 60;

function authorized(header: string | null, secret: string) {
  if (!header) return false;
  const provided = Buffer.from(header);
  const expected = Buffer.from(`Bearer ${secret}`);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return Response.json({ status: "unavailable" }, { status: 503, headers });
  if (!authorized(request.headers.get("authorization"), secret)) {
    return Response.json({ status: "unauthorized" }, { status: 401, headers });
  }
  try {
    const result = await updateResearchFeed(postgresDatabase(), { scheduled: true });
    return Response.json({ status: result.changed ? "updated" : "unchanged", ...result }, { headers });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    console.warn("research.refresh_failed", { code: code ?? "refresh_unavailable" });
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
