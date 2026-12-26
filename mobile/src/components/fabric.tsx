import React, { useMemo } from "react";
import { Platform } from "react-native";
import Svg, { G, Path, Rect, Text } from "react-native-svg";
import { heart, tint, type View, type XY } from "@/lib/model";

// Without a family the browser falls back to a serif font inside a drawing.
const family = Platform.OS === "web" ? "system-ui, sans-serif" : undefined;

const none: number[] = [];

/** One marker, coloured by size. `small` leaves out the names for previews. */
export function Fabric({
  view,
  margin,
  vertical = false,
  selected = null,
  picked = null,
  spoilt = none,
  small = false,
}: {
  view: View;
  margin?: { bottom: number; top: number };
  vertical?: boolean;
  selected?: number | null;
  picked?: number | null;
  /** Pieces on a flaw of the cloth. */
  spoilt?: number[];
  small?: boolean;
}) {
  const { L, W, items } = view;
  const red = (index: number) => index === picked || spoilt.includes(index);
  const paths = useMemo(() => {
    // Few large paths are much faster on a phone than hundreds of small ones.
    const groups = new Map<
      string,
      { fill: string; path: string; focus: boolean }
    >();
    const point = ([x, y]: XY) =>
      (vertical ? [y, x] : [x, W - y]).map((v) => +v.toFixed(2)).join(" ");
    for (const { piece, index } of items) {
      const focus = selected === null || piece.set_id === selected,
        fill = red(index) ? "#ff5260" : tint(piece.size)[0];
      const key = fill + focus;
      const group = groups.get(key) ?? { fill, focus, path: "" };
      group.path += "M" + piece.vertices.map(point).join("L") + "Z";
      groups.set(key, group);
    }
    return [...groups.values()];
  }, [items, vertical, W, selected, picked, spoilt]);
  const names = useMemo(() => {
    if (small) return [];
    return items.flatMap(({ piece, index }) => {
      const at = heart(piece.vertices),
        w = vertical ? at.h : at.w,
        h = vertical ? at.w : at.h;
      const kit = piece.size + " · " + piece.set_id;
      const size = Math.min(
        42,
        w / (0.7 * Math.max(piece.piece_id.length, kit.length)),
        h / 2.5,
      );
      if (size < 9) return [];
      const [x, y] = vertical ? [at.y, at.x] : [at.x, W - at.y];
      return [{ index, x, y, size, kit, piece }];
    });
  }, [items, vertical, W, small]);
  const strip = (from: number, wide: number) =>
    wide > 0 && (
      <Rect
        x={vertical ? from : 0}
        y={vertical ? 0 : W - from - wide}
        width={vertical ? wide : L}
        height={vertical ? L : wide}
        fill="#8c7a55"
      />
    );
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${vertical ? W : L} ${vertical ? L : W}`}
    >
      {!!margin && strip(0, margin.bottom)}
      {!!margin && strip(W - margin.top, margin.top)}
      {paths.map((v, i) => (
        <Path
          d={v.path}
          key={i}
          fill={v.fill}
          opacity={v.focus ? 1 : 0.16}
          stroke="#101012"
          strokeWidth={Math.min(W, L) * (small ? 0.004 : 0.002)}
          strokeLinejoin="round"
        />
      ))}
      {names.map(({ index, x, y, size, kit, piece }) => (
        <G
          key={index}
          opacity={selected === null || piece.set_id === selected ? 1 : 0.16}
        >
          <Text
            x={x}
            y={y - size * 0.15}
            fontSize={size}
            fontWeight="700"
            fontFamily={family}
            textAnchor="middle"
            fill={red(index) ? "#fff" : tint(piece.size)[1]}
          >
            {piece.piece_id}
          </Text>
          <Text
            x={x}
            y={y + size * 0.95}
            fontSize={size * 0.86}
            fontFamily={family}
            textAnchor="middle"
            fill={red(index) ? "#fff" : tint(piece.size)[1]}
          >
            {kit}
          </Text>
        </G>
      ))}
    </Svg>
  );
}
