import React, { useCallback, useEffect, useMemo, useState } from "react";
import { router } from "expo-router";
import { Platform, ScrollView, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  ReduceMotion,
  cancelAnimation,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Fabric } from "@/components/fabric";
import {
  Txt,
  line,
  apart,
  Icon,
  Press,
  Glass,
  SyncNotice,
} from "@/components/ui";
import { hit, number, openFlaws, ratioText, spot } from "@/lib/model";
import { useField } from "@/lib/context";

const clamp = (x: number, limit: number) => {
  "worklet";
  return Math.min(limit, Math.max(-limit, x));
};
const spring = {
  duration: 330,
  dampingRatio: 1,
  reduceMotion: ReduceMotion.System,
};
export default function Board() {
  const {
    sheet: s,
    view,
    kits,
    show,
    selected,
    select,
    c,
    blocked,
    mark,
    picked,
    centerAt,
    setCenterAt,
    setDraftAt,
  } = useField();
  const safe = useSafeAreaInsets();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const { L, W } = view;
  const vertical = L > W === box.height > box.width;
  const ratio = vertical ? W / L : L / W;
  const width = Math.min(box.width, box.height * ratio),
    height = width / ratio;
  const x = useSharedValue(0),
    y = useSharedValue(0),
    z = useSharedValue(1);
  const x0 = useSharedValue(0),
    y0 = useSharedValue(0),
    z0 = useSharedValue(1),
    fx = useSharedValue(0),
    fy = useSharedValue(0);
  const reset = useCallback(() => {
    x.set(0);
    y.set(0);
    z.set(1);
  }, [x, y, z]);
  useEffect(() => {
    if (!height || !width) return;
    const level = Math.min(
      3,
      Math.max(1, box.width / width, box.height / height),
    );
    z.set(level);
    x.set(0);
    y.set(0);
  }, [x, y, z, width, height, box.width, box.height, view]);
  useEffect(() => {
    if (centerAt === null || !width || !height) return;
    const pos = spot(view, centerAt, vertical);
    if (pos) {
      const level = Math.min(
        4,
        Math.max(2, box.width / width, box.height / height),
      );
      z.set(level);
      x.set(
        clamp(
          (0.5 - pos.x) * width * level,
          Math.max(0, (width * level - box.width) / 2),
        ),
      );
      y.set(
        clamp(
          (0.5 - pos.y) * height * level,
          Math.max(0, (height * level - box.height) / 2),
        ),
      );
    }
    setCenterAt(null);
  }, [
    centerAt,
    setCenterAt,
    vertical,
    view,
    width,
    height,
    box.width,
    box.height,
    x,
    y,
    z,
  ]);
  const locator = useAnimatedStyle(() => {
    const field = Math.max(1, height * z.get());
    const length = Math.min(1, box.height / field);
    return {
      transform: [{ translateY: (-y.get() / field) * 124 }, { scaleY: length }],
    };
  });
  const pick = useCallback(
    (a: number, b: number) => {
      const found = hit(view, a, b, vertical);
      select(found?.piece.set_id ?? null, found?.index ?? null);
    },
    [view, select, vertical],
  );
  const tap = Gesture.Tap().onEnd((e, ok) => {
    if (!ok) return;
    scheduleOnRN(
      pick,
      0.5 + (e.x - box.width / 2 - x.get()) / (width * z.get()),
      0.5 + (e.y - box.height / 2 - y.get()) / (height * z.get()),
    );
  });
  function animate(by: number) {
    const level = Math.max(1, Math.min(9, z.get() * by));
    x.set(
      withSpring(
        clamp(
          (x.get() * level) / z.get(),
          Math.max(0, (width * level - box.width) / 2),
        ),
        spring,
      ),
    );
    y.set(
      withSpring(
        clamp(
          (y.get() * level) / z.get(),
          Math.max(0, (height * level - box.height) / 2),
        ),
        spring,
      ),
    );
    z.set(withSpring(level, spring));
  }
  const pan = Gesture.Pan()
    .maxPointers(1)
    .minDistance(6)
    .onStart(() => {
      cancelAnimation(x);
      cancelAnimation(y);
      x0.set(x.get());
      y0.set(y.get());
    })
    .onUpdate((e) => {
      const a = Math.max(0, (width * z.get() - box.width) / 2),
        b = Math.max(0, (height * z.get() - box.height) / 2);
      const u = x0.get() + e.translationX,
        v = y0.get() + e.translationY;
      x.set(clamp(u, a) * 0.86 + u * 0.14);
      y.set(clamp(v, b) * 0.86 + v * 0.14);
    })
    .onFinalize((e, ok) => {
      if (!ok) return;
      const a = Math.max(0, (width * z.get() - box.width) / 2),
        b = Math.max(0, (height * z.get() - box.height) / 2);
      x.set(
        withSpring(clamp(x.get() + e.velocityX * 0.11, a), {
          ...spring,
          velocity: e.velocityX,
          overshootClamping: true,
        }),
      );
      y.set(
        withSpring(clamp(y.get() + e.velocityY * 0.11, b), {
          ...spring,
          velocity: e.velocityY,
          overshootClamping: true,
        }),
      );
    });
  const pinch = Gesture.Pinch()
    .onStart((e) => {
      cancelAnimation(z);
      cancelAnimation(x);
      cancelAnimation(y);
      z0.set(z.get());
      x0.set(x.get());
      y0.set(y.get());
      fx.set(e.focalX - box.width / 2);
      fy.set(e.focalY - box.height / 2);
    })
    .onUpdate((e) => {
      const level = Math.max(1, Math.min(9, z0.get() * e.scale));
      z.set(level);
      x.set(
        clamp(
          e.focalX - box.width / 2 - ((fx.get() - x0.get()) * level) / z0.get(),
          Math.max(0, (width * level - box.width) / 2),
        ),
      );
      y.set(
        clamp(
          e.focalY -
            box.height / 2 -
            ((fy.get() - y0.get()) * level) / z0.get(),
          Math.max(0, (height * level - box.height) / 2),
        ),
      );
    });
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() },
      { scale: z.get() },
    ],
  }));
  const sel = selected === null ? -1 : kits.indexOf(selected);
  const mine = view.items.filter((i) => i.piece.set_id === selected);
  const marker = view.marker.marker_id;
  // Pieces that wait to be cut again look the same as on the web.
  const open = useMemo(() => openFlaws(s), [s.flaws, s.recuts]);
  const spoilt = useMemo(
    () => open.flatMap((f) => (f.at === null ? [] : [f.at])),
    [open],
  );
  // The next lay of this marker, or the last one to take a mistake back.
  const lays = s.spreads.filter((p) => p.marker_id === marker),
    next = lays.find((p) => !s.completed.includes(p.id)),
    lay = next ?? lays[lays.length - 1];
  return (
    <View
      style={{
        flex: 1,
        paddingTop: safe.top + 19,
        paddingHorizontal: 15,
        paddingBottom: Platform.OS === "web" ? 96 : safe.bottom + 67,
        backgroundColor: c.bg,
        gap: 12,
      }}
    >
      <View style={apart}>
        <Txt
          style={{ paddingLeft: 5, flex: 1 }}
          size={box.width > 0 && box.width < 320 && picked !== null ? 27 : 34}
          weight="700"
        >
          Sơ đồ
        </Txt>
        <Glass style={{ ...line, gap: 0 }}>
          {picked !== null && (
            <Press
              label="Báo lỗi mảnh này"
              disabled={blocked}
              onPress={() => {
                setDraftAt(picked);
                router.navigate("/work");
              }}
            >
              <Icon name="flag-outline" color={c.accent} />
            </Press>
          )}
          {picked === null && (
            <Press label="Căn lên vải" onPress={() => router.navigate("/fit")}>
              <Icon name="camera-outline" color={c.accent} />
            </Press>
          )}
          <Press label="Thu nhỏ" onPress={() => animate(1 / 1.7)}>
            <Icon name="remove" />
          </Press>
          <Press label="Vừa màn hình" onPress={reset}>
            <Icon name="contract-outline" size={19} />
          </Press>
          <Press label="Phóng to" onPress={() => animate(1.7)}>
            <Icon name="add" />
          </Press>
        </Glass>
      </View>
      <SyncNotice />
      {s.markers.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 8 }}
        >
          {s.markers.map((m) => {
            const on = m.marker_id === marker;
            return (
              <Press
                key={m.marker_id}
                label={"Sơ đồ " + m.marker_id}
                tabSelected={on}
                onPress={() => show(m.marker_id)}
                style={{
                  ...line,
                  gap: 7,
                  paddingHorizontal: 15,
                  borderRadius: 22,
                  backgroundColor: on ? c.indicator : c.panel,
                }}
              >
                <Txt size={15} weight="600" tone={on ? c.accent : c.ink}>
                  Sơ đồ {m.marker_id}
                </Txt>
                <Txt size={14} tone={c.muted}>
                  {ratioText(m.ratio)}
                </Txt>
              </Press>
            );
          })}
        </ScrollView>
      )}
      <View style={{ flex: 1 }}>
        <GestureDetector
          gesture={Gesture.Race(pinch, pan, tap)}
          touchAction="none"
        >
          <View
            collapsable={false}
            accessibilityLabel="Vùng vải"
            onLayout={(e) => setBox(e.nativeEvent.layout)}
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 21,
              overflow: "hidden",
              backgroundColor: c.mat,
            }}
          >
            {width > 0 && (
              <Animated.View
                pointerEvents="none"
                style={[{ width, height, backgroundColor: "#222224" }, style]}
              >
                <Fabric
                  view={view}
                  margin={s.margin}
                  vertical={vertical}
                  selected={selected}
                  picked={picked}
                  spoilt={spoilt}
                />
              </Animated.View>
            )}
            {height > 0 && vertical && (
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  right: 10,
                  bottom: 12,
                  padding: 4,
                  backgroundColor: "#151518cf",
                  borderWidth: 1,
                  borderColor: "#ffffff55",
                  borderRadius: 10,
                }}
              >
                <View style={{ width: 31, height: 124 }}>
                  <Fabric view={view} vertical small />
                  <Animated.View
                    style={[
                      {
                        position: "absolute",
                        height: 124,
                        width: 31,
                        top: 0,
                        borderRadius: 2,
                        backgroundColor: "#ffffff3b",
                        borderColor: "#fff",
                        borderWidth: 2,
                      },
                      locator,
                    ]}
                  />
                </View>
              </View>
            )}
          </View>
        </GestureDetector>
        <View
          pointerEvents="box-none"
          style={{ ...line, position: "absolute", left: 10, bottom: 10 }}
        >
          <Glass>
            <Press
              label="Xem cắt 3D"
              style={{ ...line, gap: 7, paddingHorizontal: 14 }}
              onPress={() => router.navigate("/film")}
            >
              <Icon name="cube-outline" size={20} color={c.accent} />
              <Txt size={15} weight="600">
                3D
              </Txt>
            </Press>
          </Glass>
          {(picked !== null || open.length > 0) && (
            <Glass>
              <Press
                label={
                  picked === null
                    ? "Xem mảnh cần cắt bù"
                    : "Mảnh này bị lỗi vải, cần cắt bù"
                }
                style={{ ...line, gap: 7, paddingHorizontal: 14 }}
                onPress={() =>
                  router.navigate(
                    picked === null ? "/recut" : `/recut?at=${picked}`,
                  )
                }
              >
                <Icon name="bandage-outline" size={20} color={c.accent} />
                <Txt size={15} weight="600">
                  Cắt bù{picked === null ? " " + open.length : ""}
                </Txt>
              </Press>
            </Glass>
          )}
        </View>
      </View>
      <View
        style={{ ...apart, justifyContent: "center", gap: 3, minHeight: 53 }}
      >
        <Press
          label="Bộ trước"
          onPress={() => select(kits[sel <= 0 ? kits.length - 1 : sel - 1])}
        >
          <Icon name="chevron-back" />
        </Press>
        <Press
          label="Hiện tất cả"
          style={{ flex: 1, gap: 3 }}
          onPress={() => select(null)}
        >
          <Txt weight="600" size={17} lines={1}>
            {selected === null
              ? `Tất cả ${kits.length} bộ`
              : `Bộ ${selected} · cỡ ${mine[0]?.piece.size ?? ""}`}
          </Txt>
          <Txt size={13} tone={c.muted} lines={1}>
            {selected === null
              ? `${number(view.marker.length, 3)} m × ${number(W)} mm`
              : picked !== null
                ? s.placements[picked]?.piece_id
                : `${mine.length} mảnh`}
          </Txt>
        </Press>
        <Press
          label="Bộ sau"
          onPress={() => select(kits[(sel + 1) % kits.length])}
        >
          <Icon name="chevron-forward" />
        </Press>
        <Press
          disabled={blocked}
          label={next ? `Đã cắt bàn ${lay.id}` : `Hoàn tác bàn ${lay.id}`}
          style={{
            borderRadius: 24,
            paddingHorizontal: 14,
            minHeight: 48,
            backgroundColor: next ? c.action : c.raised,
          }}
          onPress={() => mark(lay.id)}
        >
          <Txt size={14} weight="600" tone={next ? "#121212" : c.ink}>
            {next ? `Đã cắt bàn ${lay.id}` : `Hoàn tác bàn ${lay.id}`}
          </Txt>
          <Txt size={12} tone={next ? "#3b2306" : c.muted}>
            {number(lay.layers)} lớp
          </Txt>
        </Press>
      </View>
    </View>
  );
}
