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
async function request(token: string, path: string, change?: object) {
  if (!base && process.env.EXPO_OS !== "web")
    throw new TicketError("Bản cài này chưa đặt địa chỉ máy chủ.", 0);
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), 35000);
  try {
    const r = await fetch(base + "/api/" + path, {
      method: change ? "POST" : "GET",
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
): Promise<Progress> =>
  request(token, "ticket", { revision, issue, issueAt, completed, started });
/** Only the progress, without the drawings. */
export const peek = (token: string): Promise<Progress> =>
  request(token, "ticket");
/** Width measured at the table, or null when the cloth has its full width. */
export const tellWidth = (
  token: string,
  width: number | null,
): Promise<Progress> => request(token, "ticket/cloth", { width });
/** Find the cloth in a picture, or measure corners moved by hand. No picture is kept. */
export const look = (body: {
  image?: string;
  size?: XY;
  corners?: XY[];
  W: number;
  span: number;
  base: { corners: XY[]; length: number } | null;
}): Promise<Look> => request("", "cloth", body);
