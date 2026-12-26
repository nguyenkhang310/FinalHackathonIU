import { useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { WebView } from "react-native-webview";
import { base } from "@/lib/client";
import type { filmOf } from "@/lib/model";
import { Txt } from "./ui";

export type Props = { film: ReturnType<typeof filmOf>; dark: boolean };

/** The 3D page of the web, opened inside the app. */
export function Film({ film, dark }: Props) {
  const view = useRef<WebView<object>>(null);
  const [state, setState] = useState<"wait" | "ok" | "fail">("wait");
  const back = dark ? "#0b0d12" : "#e6ecf4";
  return (
    <View style={{ flex: 1, backgroundColor: back }}>
      {!!base && state !== "fail" && (
        <WebView<object>
          ref={view}
          source={{ uri: base + "/show.html" }}
          originWhitelist={[base]}
          onMessage={({ nativeEvent: { data } }) => {
            if (data !== "ready") return;
            setState("ok");
            view.current?.injectJavaScript(
              `window.openShow(${JSON.stringify({ ...film, dark })});true;`,
            );
          }}
          onError={() => setState("fail")}
          onHttpError={() => setState("fail")}
          style={{ flex: 1, backgroundColor: back }}
          javaScriptEnabled
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          setSupportMultipleWindows={false}
        />
      )}
      {(!base || state !== "ok") && (
        <View
          style={{
            position: "absolute",
            inset: 0,
            alignItems: "center",
            justifyContent: "center",
            padding: 30,
          }}
        >
          {base && state === "wait" ? (
            <ActivityIndicator />
          ) : (
            <Txt>Chưa kết nối được máy chủ.</Txt>
          )}
        </View>
      )}
    </View>
  );
}
