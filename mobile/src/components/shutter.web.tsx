import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Action, Txt } from "./ui";
import type { Props } from "./shutter";
const MOST = 1280;
function draw(from: CanvasImageSource, w: number, h: number) {
  const k = Math.min(1, MOST / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  canvas.getContext("2d")!.drawImage(from, 0, 0, canvas.width, canvas.height);
  const uri = canvas.toDataURL("image/jpeg", 0.88);
  return { uri, base64: uri };
}
export function Shutter({ title, onPicture, onError }: Props) {
  const video = useRef<HTMLVideoElement>(null),
    file = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"wait" | "on" | "off">("wait");
  useEffect(() => {
    let gone = false,
      stream: MediaStream | undefined;
    const close = () => stream?.getTracks().forEach((t) => t.stop());
    async function open() {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      if (gone || !video.current) return close();
      video.current.srcObject = stream;
      await video.current.play();
      setState("on");
    }
    open().catch(() => {
      close();
      if (!gone) setState("off");
    });
    return () => {
      gone = true;
      close();
    };
  }, []);
  async function pick(f: File) {
    const img = new Image();
    img.src = URL.createObjectURL(f);
    try {
      await img.decode();
      onPicture(draw(img, img.naturalWidth, img.naturalHeight));
    } catch {
      onError("Không đọc được ảnh. Hãy chọn ảnh JPEG hoặc PNG.");
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      {state === "off" ? (
        <Txt>Không mở được camera. Hãy chụp hoặc chọn ảnh bên dưới.</Txt>
      ) : (
        <video
          playsInline
          muted
          ref={video}
          style={{ width: "100%", borderRadius: 21, background: "#18181a" }}
        />
      )}
      {state !== "off" && (
        <Action
          icon="camera-outline"
          title={title}
          disabled={state !== "on"}
          onPress={() => {
            const v = video.current;
            if (v?.videoWidth) onPicture(draw(v, v.videoWidth, v.videoHeight));
          }}
        />
      )}
      <Action
        quiet
        icon="image-outline"
        title="Chọn ảnh"
        onPress={() => file.current?.click()}
      />
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        aria-label="Chọn ảnh bàn cắt"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void pick(f);
        }}
      />
    </View>
  );
}
