import Constants from "expo-constants";
import { fetch } from "expo/fetch";
import type { Look, Progress, Sheet, XY } from "./model";
/** The server is set at build time. While developing, it is the computer that serves
 * the app. A scanned code never chooses the server. */
function server() {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  if (process.env.EXPO_OS === "web") return "";
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  return host ? `http://${host}:8786` : "";
}
export const base = server().replace(/\/$/, "");
export class TicketError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
async function request(
  token: string,
  path: string,
  change?: object,
  method = change ? "POST" : "GET",
) {
  if (!base && process.env.EXPO_OS !== "web")
    throw new TicketError("Bản cài này chưa đặt địa chỉ máy chủ.", 0);
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), 35000);
  try {
    const r = await fetch(base + "/api/" + path, {
      method,
      signal: c.signal,
      credentials: "omit",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(change ? { "Content-Type": "application/json" } : {}),
      },
      body: change ? JSON.stringify(change) : undefined,
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data)
      throw new TicketError(
        typeof data?.detail === "string"
          ? data.detail
          : "Chưa kết nối được máy chủ.",
        r.status,
      );
    return data;
  } finally {
    clearTimeout(timer);
  }
}
export const receive = (token: string): Promise<Sheet> =>
  request(token, "ticket?plan=true");
export const update = (
  token: string,
  { revision, issue, issueAt, completed, started }: Progress,
): Promise<Partial<Sheet>> =>
  request(token, "ticket", { revision, issue, issueAt, completed, started });
/** The ticket without its drawings. */
export const peek = (token: string): Promise<Partial<Sheet>> =>
  request(token, "ticket");
/** Width measured at the table, or null when the cloth has its full width. */
export const tellWidth = (
  token: string,
  width: number | null,
): Promise<Partial<Sheet>> => request(token, "ticket/cloth", { width });
/** A piece of the plan lies on a flaw. The same piece on the same spread counts once. */
export const spoil = (
  token: string,
  flaw: {
    version: number;
    at: number;
    layers: number;
    spread: number | null;
    x: number | null;
    y: number | null;
  },
): Promise<Partial<Sheet>> => request(token, "ticket/flaws", flaw);
export const unspoil = (token: string, id: number): Promise<Partial<Sheet>> =>
  request(token, "ticket/flaws/" + id, undefined, "DELETE");
/** One small marker for all spoilt pieces, with its drawing. */
export const recut = (token: string): Promise<Partial<Sheet>> =>
  request(token, "ticket/recut", {});
export const recutDone = (
  token: string,
  id: number,
  done: boolean,
): Promise<Partial<Sheet>> => request(token, "ticket/recut/" + id, { done });
/** Find the cloth in a picture, or measure corners moved by hand. No picture is kept. */
export const look = (body: {
  image?: string;
  size?: XY;
  corners?: XY[];
  W: number;
  span: number;
  base: { corners: XY[]; length: number } | null;
}): Promise<Look> => request("", "cloth", body);
/** The outline of the flaw at a tapped place, null when only the tap is known. */
export const outlineOf = (
  image: string,
  at: XY,
): Promise<{ outline: XY[] | null }> =>
  request("", "cloth/flaw", { image, at });
