import { NextRequest, NextResponse } from "next/server";

function validArxivId(value: string) {
  return /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})\/\d{7})(?:v\d+)?$/i.test(value);
}

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const format = request.nextUrl.searchParams.get("format") === "pdf" ? "pdf" : "html";
  if (!validArxivId(id)) return NextResponse.json({ error: "Invalid arXiv identifier" }, { status: 400 });

  const target = format === "pdf"
    ? `https://arxiv.org/pdf/${encodeURIComponent(id)}`
    : `https://arxiv.org/html/${encodeURIComponent(id)}`;
  try {
    const response = await fetch(target, {
      signal: AbortSignal.timeout(30_000),
      redirect: "follow",
      headers: { "User-Agent": "PaperAloud/1.0 (scientific document reader)" },
      // Stream the upstream body through the function. The response headers cache it at the CDN.
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      return NextResponse.json({ error: `arXiv returned ${response.status}` }, { status: response.status });
    }

    const contentType = format === "pdf"
      ? "application/pdf"
      : (response.headers.get("content-type") ?? "text/html").split(";")[0];
    if (response.body && (format === "pdf" || contentType.includes("text/html"))) {
      return new NextResponse(response.body, {
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=3600, s-maxage=86400",
          "X-Content-Source": "arxiv.org",
        },
      });
    }
    await response.body?.cancel();
  } catch {
    console.warn("arxiv.document.request_failed", { format });
  }

  return NextResponse.json({ error: "Document unavailable" }, { status: 502 });
}
