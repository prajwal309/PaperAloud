import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllGlobals());

it("passes a large arXiv PDF through as a stream without buffering the upstream response", async () => {
  const chunk = new Uint8Array(1024 * 1024);
  const upstream = new Response(new ReadableStream({
    start(controller) {
      for (let index = 0; index < 5; index++) controller.enqueue(chunk);
      controller.close();
    },
  }));
  const buffer = vi.spyOn(upstream, "arrayBuffer");
  vi.stubGlobal("fetch", vi.fn(async () => upstream));
  const response = await GET(new NextRequest("http://localhost/api/document/2612.00135?format=pdf"), {
    params: Promise.resolve({ id: "2612.00135" }),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(buffer).not.toHaveBeenCalled();
  expect((await response.arrayBuffer()).byteLength).toBe(5 * chunk.byteLength);
});
