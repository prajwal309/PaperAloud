import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP, SocketAddress } from "node:net";

export function listeningMac(secret: string, scope: string, value: string) {
  return createHmac("sha256", secret).update(scope).update("\0").update(value).digest("base64url");
}

export function equalMac(actual: string, expected: string) {
  return actual.length === expected.length &&
    /^[A-Za-z0-9_-]+$/.test(actual) &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

export function listeningIdentity(request: Request, secret: string) {
  const ip = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")
    : process.env.NODE_ENV === "development" && process.env.PAPERALOUD_LISTENING_LOCAL === "1"
      ? "127.0.0.1"
      : null;
  if (!ip || ip.includes("%") || !isIP(ip)) return null;
  let address = new SocketAddress({ address: ip, family: isIP(ip) === 6 ? "ipv6" : "ipv4" }).address;
  if (address.startsWith("::ffff:") && isIP(address.slice(7)) === 4) address = address.slice(7);
  return listeningMac(secret, "visitor", address);
}
