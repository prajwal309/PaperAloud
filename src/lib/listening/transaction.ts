import { listeningDatabase } from "./store";

type Progress = { expiry: number; sequence: number; wall: number; media: number; duration: number };
type Operation =
  | { action: "start"; challenge?: { id: string; correct: boolean } }
  | { action: "cancel"; expiry: number }
  | ({ action: "heartbeat" } & Progress);

export async function transactListening(
  visitor: string, paper: string, mode: string, id: string, operation: Operation,
) {
  const progress = operation.action === "heartbeat" ? operation : undefined;
  const challenge = operation.action === "start" ? operation.challenge : undefined;
  const { rows: [result] } = await listeningDatabase().query<{ outcome: string; reason: string | null; value: string | null }>(
    "SELECT * FROM paperaloud_listening.transact($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [
      operation.action, visitor, paper, mode, id, operation.action === "start" ? null : operation.expiry,
      progress?.sequence, progress?.wall, progress?.media, progress?.duration, challenge?.id, challenge?.correct ?? false,
    ],
  );
  if (!result) throw new Error("Listening database returned no outcome");
  return result;
}
