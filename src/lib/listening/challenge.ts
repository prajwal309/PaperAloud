import { randomBytes, randomInt } from "node:crypto";
import { equalMac, listeningMac } from "./identity";

const segments = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];
const strokes = [
  [1, 0, 9, 0], [10, 1, 10, 9], [10, 11, 10, 19],
  [1, 20, 9, 20], [0, 11, 0, 19], [0, 1, 0, 9], [1, 10, 9, 10],
];

function challengeImage(code: string) {
  const width = 152;
  const height = 44;
  const pixels = Buffer.alloc(54 + width * height * 3, 255);
  pixels.fill(0, 0, 54);
  pixels.write("BM");
  pixels.writeUInt32LE(pixels.length, 2);
  pixels.writeUInt32LE(54, 10);
  pixels.writeUInt32LE(40, 14);
  pixels.writeInt32LE(width, 18);
  pixels.writeInt32LE(height, 22);
  pixels.writeUInt16LE(1, 26);
  pixels.writeUInt16LE(24, 28);
  const background = randomBytes(width * height);

  function dot(x: number, y: number, shade: number) {
    const column = Math.round(x);
    const row = Math.round(y);
    if (column < 0 || row < 0 || column >= width || row >= height) return;
    const offset = 54 + (column + (height - 1 - row) * width) * 3;
    pixels.fill(Math.min(shade, pixels[offset]), offset, offset + 3);
  }

  background.forEach((shade, i) => dot(i % width, Math.floor(i / width), 200 + shade % 56));
  for (let i = 0; i < 7; i++) {
    const center = randomInt(5, 39);
    const wave = randomInt(10, 25);
    for (let x = 0; x < width; x++) dot(x, center + 5 * Math.sin(x / wave + i), 125);
  }
  [...code].forEach((digit, index) => {
    const angle = randomInt(-24, 25) * Math.PI / 180;
    const x0 = 14 + index * 24 + randomInt(-2, 3);
    const y0 = randomInt(9, 19);
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    strokes.forEach(([left, top, right, bottom], segment) => {
      if (!segments[Number(digit)].includes("abcdefg"[segment])) return;
      for (let step = 0; step <= 24; step++) {
        const x = left + (right - left) * step / 24 - 5;
        const y = top + (bottom - top) * step / 24 - 10;
        const column = x0 + x * cos - y * sin;
        const row = y0 + 10 + x * sin + y * cos;
        dot(column, row, 35);
        dot(column + 1, row, 45);
        dot(column, row + 1, 45);
      }
    });
  });
  return `data:image/bmp;base64,${pixels.toString("base64")}`;
}

function answer(secret: string, visitor: string, nonce: string) {
  return Array.from(Buffer.from(listeningMac(secret, "challenge-answer", `${visitor}:${nonce}`), "base64url")
    .subarray(0, 6), (byte) => byte % 10).join("");
}

export function makeListeningChallenge(secret: string, visitor: string) {
  const nonce = `${randomBytes(16).toString("hex")}.${Date.now() + 120_000}`;
  const signature = listeningMac(secret, "challenge", `${visitor}:${nonce}`);
  return { token: `${nonce}.${signature}`, image: challengeImage(answer(secret, visitor, nonce)) };
}

export function verifyListeningChallenge(secret: string, visitor: string, token: unknown, input: unknown) {
  if (typeof token !== "string" || typeof input !== "string" || !/^\d{6}$/.test(input)) return null;
  const match = /^([a-f0-9]{32})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || Number(match[2]) <= Date.now()) return null;
  const nonce = `${match[1]}.${match[2]}`;
  if (!equalMac(match[3], listeningMac(secret, "challenge", `${visitor}:${nonce}`))) return null;
  return { id: match[1], correct: equalMac(input, answer(secret, visitor, nonce)) };
}
