import { connection } from "next/server";
import { fetchListingDates } from "@/lib/research";

export async function GET() {
  await connection();
  try {
    return Response.json(await fetchListingDates(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load arXiv listing dates", error);
    return Response.json({ error: "arXiv listing dates are unavailable" }, { status: 502 });
  }
}
