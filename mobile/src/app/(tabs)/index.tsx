import { View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import Svg, { Circle } from "react-native-svg";
import { useField } from "@/lib/context";
import {
  Txt,
  Page,
  Icon,
  Press,
  apart,
  line,
  Action,
  Bar,
  Card,
  Kits,
  SizeTag,
} from "@/components/ui";
import { Brand } from "@/components/brand";
import { PatternArt } from "@/components/pattern";
import { Fabric } from "@/components/fabric";
import {
  figuresOf,
  label,
  layersOf,
  modes,
  number,
  openFlaws,
  products,
  sizesOf,
  viewOf,
  type Sheet,
} from "@/lib/model";

function Heading({ children }: { children: string }) {
  return (
    <Txt weight="700" size={23} style={{ letterSpacing: -0.55 }}>
      {children}
    </Txt>
  );
}
type Line = [name: string, value: string, unit: string];
/** The indicators of the exam in the same order and words as on the web. The lengths
 * and efficiencies of single markers stand on their own cards below. */
function indicators(s: Sheet): Line[] {
  const f = figuresOf(s);
  return [
    ["Số lượng sơ đồ", number(s.markers.length), "sơ đồ"],
    ["Số bàn trải", number(s.spreads.length), "bàn"],
    ["Hiệu suất toàn đơn hàng", number(s.efficiency, 2), "%"],
    ["Tổng lượng vải sử dụng", number(s.fabric, 2), "m"],
    ["Định mức bình quân", number(f.consumption, 4), "m/sản phẩm"],
    ...sizesOf(f.consumption_by_size).map((k): Line => [
      "Định mức cỡ " + k,
      number(f.consumption_by_size[k]!, 4),
      "m/sản phẩm",
    ]),
    ["Lượng vải thừa", number(f.waste, 2), "m"],
    ...(f.minutes
      ? [["Thời gian xử lý", number(f.minutes, 2), "phút"] satisfies Line]
      : []),
  ];
}
export default function Home() {
  const { sheet: s, c, practice, blocked, mark, show, dark } = useField();
  const { width, fontScale } = useWindowDimensions();
  const small = width < 370 || fontScale > 1.22;
  const all = s.spreads.length,
    count = s.completed.length,
    next = s.spreads.find((p) => !s.completed.includes(p.id)),
    left = layersOf(s, false);
  const open = (marker_id: number) => {
    show(marker_id);
    router.navigate("/board");
  };
  const work = () => router.navigate("/work");
  const spoilt = openFlaws(s).length;
  const compared = s.modes ?? [],
    least = Math.min(...compared.map((m) => m.fabric));
  const stats = [
    ["Sơ đồ", number(s.markers.length)],
    ["Bàn trải", number(all)],
    ["Tận dụng", number(s.efficiency, 2) + "%"],
  ];
  return (
    <Page title={Brand}>
      <View
        style={{
          borderRadius: 29,
          borderCurve: "continuous",
          backgroundColor: dark ? "#211f1e" : "#fff",
          overflow: "hidden",
        }}
      >
        <Press
          label="Mở sơ đồ cắt"
          onPress={() => open((next ?? s.spreads[0]).marker_id)}
          style={{ width: "100%", overflow: "hidden", alignItems: "stretch" }}
        >
          <View
            style={{
              position: "absolute",
              right: -6,
              top: 0,
              bottom: 0,
              width: small ? "45%" : "53%",
            }}
            pointerEvents="none"
          >
            <PatternArt />
          </View>
          <View
            style={{
              padding: 20,
              alignItems: "flex-start",
              gap: 5,
              width: "68%",
            }}
          >
            <Txt weight="500" size={14} tone={c.muted}>
              {practice ? "Thực hành" : "Đang sản xuất"}
            </Txt>
            <Txt
              lines={2}
              size={small ? 23 : 28}
              weight="700"
              style={{ letterSpacing: -0.8 }}
            >
              {label(s.name)}
            </Txt>
            <Txt size={14} tone={c.muted}>
              Khổ {number(s.W)} mm
            </Txt>
            <View
              style={{
                ...line,
                gap: 5,
                marginTop: 10,
                backgroundColor: dark ? "#ffffff17" : "#f2f2f7",
                borderRadius: 24,
                paddingVertical: 9,
                paddingHorizontal: 14,
              }}
            >
              <Txt size={15} weight="600">
                Mở sơ đồ
              </Txt>
              <Icon name="chevron-forward" size={14} />
            </View>
          </View>
        </Press>
      </View>
      <View
        style={{ ...apart, paddingHorizontal: 4, gap: 8, flexWrap: "wrap" }}
      >
        {stats.map(([title, value], i) => (
          <View key={title} style={{ gap: 4, alignItems: "flex-start" }}>
            <Txt size={14} weight="500" tone={c.muted}>
              {title}
            </Txt>
            <Txt
              size={small ? 22 : 26}
              weight="600"
              style={{ letterSpacing: -0.8 }}
              tone={i === 2 ? c.accent : c.ink}
            >
              {value}
            </Txt>
          </View>
        ))}
      </View>
      <View style={{ gap: 6 }}>
        <View style={apart}>
          <Heading>Tiến độ</Heading>
          <Press
            label="Chi tiết tiến độ"
            onPress={work}
            style={{ ...line, gap: 3 }}
          >
            <Txt tone={c.accent} size={16}>
              Chi tiết
            </Txt>
            <Icon name="chevron-forward" color={c.accent} size={16} />
          </Press>
        </View>
        <Card style={{ padding: 16, gap: 14 }}>
          <View style={{ ...line, gap: small ? 9 : 15 }}>
            <View
              style={{
                width: 60,
                height: 60,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <View style={{ position: "absolute" }}>
                <Svg width={60} height={60} viewBox="0 0 60 60">
                  <Circle
                    cx={30}
                    cy={30}
                    r={26}
                    stroke={c.raised}
                    strokeWidth={6}
                    fill="none"
                  />
                  {count > 0 && (
                    <Circle
                      cx={30}
                      cy={30}
                      r={26}
                      stroke={c.green}
                      strokeWidth={6}
                      fill="none"
                      strokeLinecap="round"
                      strokeDasharray={[(count / all) * 163.36, 164]}
                      rotation={-90}
                      origin="30,30"
                    />
                  )}
                </Svg>
              </View>
              <Icon
                name={next ? "cut-outline" : "checkmark"}
                color={next ? c.ink : c.green}
                size={25}
              />
            </View>
            <View style={{ gap: 4, flex: 1 }}>
              <Txt size={small ? 16 : 19} weight="600">
                {next ? `Đã cắt ${count} / ${all} bàn trải` : "Hoàn thành"}
              </Txt>
              <Txt tone={s.issue ? c.red : c.muted} size={15} lines={2}>
                {s.issue ||
                  (next
                    ? `Còn ${number(left)} lớp vải`
                    : `Đủ ${number(products(s).reduce((n, p) => n + p.want, 0))} sản phẩm`)}
              </Txt>
            </View>
          </View>
          {next && (
            <View
              style={{
                ...apart,
                flexWrap: "wrap",
                gap: 8,
                paddingTop: 13,
                borderTopWidth: 0.5,
                borderColor: c.line,
              }}
            >
              <Txt size={15} weight="600">
                Bàn {next.id} · Sơ đồ {next.marker_id} · {number(next.layers)}{" "}
                lớp
              </Txt>
              <Kits
                ratio={
                  s.markers.find((m) => m.marker_id === next.marker_id)!.ratio
                }
              />
            </View>
          )}
          {next ? (
            <Action
              title={`Đã cắt bàn ${next.id}`}
              icon="checkmark-circle-outline"
              disabled={blocked}
              onPress={() => mark(next.id)}
            />
          ) : (
            <Action
              title="Xem các bàn đã cắt"
              icon="checkmark-done-outline"
              quiet
              onPress={work}
            />
          )}
        </Card>
      </View>
      {spoilt > 0 && (
        <Press
          label="Mở cắt bù"
          onPress={() => router.navigate("/recut")}
          style={{
            ...line,
            gap: 12,
            padding: 16,
            borderRadius: 24,
            backgroundColor: c.panel,
          }}
        >
          <Icon name="bandage-outline" color={c.red} />
          <Txt weight="600" style={{ flex: 1 }}>
            {number(spoilt)} mảnh cần cắt bù
          </Txt>
          <Icon name="chevron-forward" color={c.muted} size={16} />
        </Press>
      )}
      <View style={{ gap: 10 }}>
        <Heading>Đơn hàng</Heading>
        <Card style={{ padding: 16, gap: 15 }}>
          {products(s).map(({ size, want, done }) => (
            <View key={size} style={{ ...line, gap: 12 }}>
              <View style={{ width: 42 }}>
                <SizeTag size={size} />
              </View>
              <View style={{ flex: 1 }}>
                <Bar value={done / want} />
              </View>
              <Txt size={15} weight="600">
                {number(done)}
                <Txt size={15} tone={c.muted}>
                  {" "}
                  / {number(want)}
                </Txt>
              </Txt>
            </View>
          ))}
          <View
            style={{
              ...apart,
              paddingTop: 13,
              borderTopWidth: 0.5,
              borderColor: c.line,
            }}
          >
            <Txt size={15} tone={c.muted}>
              Tổng vải cần trải
            </Txt>
            <Txt size={15} weight="600">
              {number(s.fabric, 2)} m
            </Txt>
          </View>
        </Card>
      </View>
      <View style={{ gap: 10 }}>
        <Heading>Chỉ tiêu</Heading>
        <Card style={{ padding: 16, gap: 12 }}>
          {indicators(s).map(([name, value, unit]) => (
            <View key={name} style={apart}>
              <Txt size={15} tone={c.muted} style={{ flex: 1 }}>
                {name}
              </Txt>
              <Txt size={15} weight="600">
                {value}
                <Txt size={13} tone={c.muted}>
                  {" " + unit}
                </Txt>
              </Txt>
            </View>
          ))}
        </Card>
      </View>
      {compared.length > 1 && (
        <View style={{ gap: 10 }}>
          <Heading>Cả 3 chế độ quay</Heading>
          <Card style={{ padding: 16, gap: 15 }}>
            {compared.map((m) => (
              <View key={m.mode} style={{ gap: 7 }}>
                <View style={apart}>
                  <Txt size={15} weight={m.mode === s.mode ? "700" : "400"}>
                    {modes[m.mode] ?? m.mode}
                    {m.mode === s.mode ? " (đang cắt)" : ""}
                  </Txt>
                  <Txt size={15} weight="600">
                    {number(m.efficiency, 2)}%
                  </Txt>
                </View>
                <Bar value={m.efficiency / 100} />
                <Txt size={13} tone={c.muted}>
                  {number(m.fabric, 2)} m vải
                  {m.fabric > least
                    ? ` · thêm ${number(m.fabric - least, 2)} m`
                    : " · ít vải nhất"}
                </Txt>
              </View>
            ))}
          </Card>
        </View>
      )}
      <View style={{ gap: 10 }}>
        <Heading>Sơ đồ cắt</Heading>
        {s.markers.map((m) => {
          const mine = s.spreads.filter((p) => p.marker_id === m.marker_id),
            done = mine.every((p) => s.completed.includes(p.id));
          return (
            <Press
              key={m.marker_id}
              label={"Xem sơ đồ " + m.marker_id}
              onPress={() => open(m.marker_id)}
              style={{
                backgroundColor: c.panel,
                borderRadius: 24,
                padding: 16,
                gap: 11,
                alignItems: "stretch",
              }}
            >
              <View style={{ ...apart, flexWrap: "wrap", gap: 8 }}>
                <View style={{ ...line, gap: 7 }}>
                  <Txt size={17} weight="600">
                    Sơ đồ {m.marker_id}
                  </Txt>
                  {done && (
                    <Icon name="checkmark-circle" size={19} color={c.green} />
                  )}
                </View>
                <Kits ratio={m.ratio} />
              </View>
              <View
                style={{
                  width: "100%",
                  aspectRatio: Math.max(1.6, (m.length * 1000) / s.W),
                  borderRadius: 6,
                  overflow: "hidden",
                  backgroundColor: c.mat,
                }}
              >
                <Fabric view={viewOf(s, m.marker_id)} margin={s.margin} small />
              </View>
              {[
                ["Chiều dài", number(m.length, 3) + " m"],
                ["Hiệu suất", number(m.efficiency, 2) + "%"],
                ["Số lớp", mine.map((p) => number(p.layers)).join(" + ")],
              ].map(([name, value]) => (
                <View key={name} style={{ ...apart, flexWrap: "wrap", gap: 4 }}>
                  <Txt size={15} tone={c.muted}>
                    {name}
                  </Txt>
                  <Txt size={15} weight="600" style={{ flexShrink: 1 }}>
                    {value}
                  </Txt>
                </View>
              ))}
            </Press>
          );
        })}
      </View>
      <View style={{ ...line, justifyContent: "center", flexWrap: "wrap" }}>
        <Txt size={14} tone={c.muted} style={{ textAlign: "center" }}>
          Chế độ quay: {modes[s.mode] ?? s.mode}
          {!practice &&
            " · Phiếu đến hạn " +
              new Date(s.expires * 1000).toLocaleString("vi-VN", {
                hour: "2-digit",
                minute: "2-digit",
                day: "2-digit",
                month: "2-digit",
              })}
        </Txt>
      </View>
    </Page>
  );
}
