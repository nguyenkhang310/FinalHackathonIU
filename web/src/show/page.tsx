// The 3D view alone on a page. The phone app opens it and hands over the plan.
import { createRoot } from "react-dom/client";
import {
  toMarkers,
  type Head,
  type Input,
  type Result,
  type Route,
} from "../domain";
import Player from "./Player";
import "../styles.css";
import "../final.css";
import "./player.css";
import "./page.css";

type Sent = {
  data: Input;
  result: Result;
  dark?: boolean;
  marker?: number;
  /** The ways of the knife that the ticket carries, by number of the marker. */
  routes?: Record<string, Head & Route>;
};
const root = createRoot(document.getElementById("root")!);
let shown = 0;
function open({ data, result, dark = false, marker = 0, routes }: Sent) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  root.render(
    <Player
      key={++shown}
      dark={dark}
      first={marker}
      film={{
        ...data,
        markers: toMarkers(data, result),
        routes: Object.fromEntries(
          Object.entries(routes ?? {}).map(([id, r]) => [
            id,
            { start: r.start, back: r.back, after: r },
          ]),
        ),
      }}
    />,
  );
}
const host = window as unknown as {
  openShow: typeof open;
  ReactNativeWebView?: { postMessage(s: string): void };
};
host.openShow = open;
// The frame around the page is the app on the web, from the same address.
window.addEventListener("message", (e) => {
  if (e.origin === window.location.origin && e.data?.data && e.data?.result)
    open(e.data as Sent);
});
if (host.ReactNativeWebView) host.ReactNativeWebView.postMessage("ready");
else if (window.parent !== window)
  window.parent.postMessage("show-ready", window.location.origin);
