export function listeningConfigured() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL?.startsWith("https://") && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export async function listeningRedis(command: (string | number)[]): Promise<unknown> {
  if (!listeningConfigured()) throw new Error("Listening store unavailable");
  const response = await fetch(process.env.UPSTASH_REDIS_REST_URL!, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(command.map(String)),
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error("Listening store unavailable");
  const data = await response.json();
  if (data.error || !Object.hasOwn(data, "result")) throw new Error("Listening store command failed");
  return data.result;
}

export const listeningPrefix = "paperaloud:listening:v1:";
export const listeningTotalKey = (paper: string) => `${listeningPrefix}total:${paper}`;
