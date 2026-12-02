import { createHash, timingSafeEqual } from "node:crypto";
import { refreshPublications, researchErrorDetails } from "../../../lib/research";

export const maxDuration = 60;

const responseHeaders = { "Cache-Control": "no-store" };

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: responseHeaders });
  }

  try {
    const result = await refreshPublications();
    console.info("arxiv.refresh.completed", result);
    return Response.json(result, { headers: responseHeaders });
  } catch (error) {
    const details = researchErrorDetails(error);
    console.warn("arxiv.refresh.failed", details);
    return Response.json({ error: "arXiv refresh failed", ...details }, { status: 503, headers: responseHeaders });
  }
}
