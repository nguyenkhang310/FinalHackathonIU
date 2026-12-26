import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { ActivityIndicator, Linking, View } from "react-native";
import { Action, Txt } from "./ui";
export type Picture = { uri: string; base64: string };
export type Props = {
  title: string;
  onPicture: (picture: Picture) => void;
  onError: (message: string) => void;
};
/** The camera with one button. The picture goes back as base64. */
export function Shutter({ title, onPicture, onError }: Props) {
  const [permission, request] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false);
  if (!permission) return <ActivityIndicator />;
  if (!permission.granted)
    return (
      <View style={{ gap: 12 }}>
        <Txt>Cho phép camera để chụp vải trên bàn cắt.</Txt>
        <Action
          quiet
          title={permission.canAskAgain ? "Cho phép camera" : "Mở cài đặt"}
          onPress={() => {
            if (permission.canAskAgain) void request();
            else void Linking.openSettings();
          }}
        />
      </View>
    );
  async function take() {
    setBusy(true);
    try {
      const shot = await camera.current?.takePictureAsync({
        base64: true,
        quality: 0.5,
        shutterSound: false,
      });
      if (!shot?.base64) throw Error();
      onPicture({ uri: shot.uri, base64: shot.base64 });
    } catch {
      onError("Chưa chụp được. Hãy thử lại.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <View style={{ borderRadius: 21, overflow: "hidden" }}>
        <CameraView
          ref={camera}
          style={{ aspectRatio: 3 / 4, width: "100%" }}
          facing="back"
          onCameraReady={() => setReady(true)}
        />
      </View>
      <Action
        icon="camera-outline"
        title={title}
        disabled={!ready || busy}
        onPress={() => void take()}
      />
    </View>
  );
}
