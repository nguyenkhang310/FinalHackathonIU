import { useEffect, useRef } from "react";
import type { Props } from "./film";

/** On the web the 3D page comes from the same address as the app. */
export function Film({ film, dark }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (
        e.source !== frame.current?.contentWindow ||
        e.origin !== window.location.origin ||
        e.data !== "show-ready"
      )
        return;
      frame.current!.contentWindow!.postMessage(
        { ...film, dark },
        window.location.origin,
      );
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [film, dark]);
  return (
    <iframe
      ref={frame}
      src="/show.html"
      title="Cắt 3D"
      allow="fullscreen"
      style={{ border: 0, width: "100%", height: "100%", display: "block" }}
    />
  );
}
