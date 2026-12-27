import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Path, Polygon } from "react-native-svg";
import { Shutter, type Picture } from "@/components/shutter";
import {
  Action,
  Card,
  Icon,
  Page,
  Press,
  Txt,
  apart,
  line,
} from "@/components/ui";
import { useField } from "@/lib/context";
import { look, outlineOf, TicketError } from "@/lib/client";
import {
  inOrder,
  layOn,
  likelySpread,
  number,
  openFlaws,
  readWidth,
  tint,
  under,
  type Look,
  type XY,
} from "@/lib/model";

const names = ["đầu dưới", "cuối dưới", "cuối trên", "đầu trên"];
type Base = { corners: XY[]; length: number };

/** Lay the marker on a picture of the cloth and send the measured width to the web. */
export default function Fit() {
  const field = useField();
  const { sheet: s, view, c, practice, blocked, measured } = field;
  const [picture, setPicture] = useState<Picture | null>(null),
    [seen, setSeen] = useState<Look | null>(null),
    [base, setBase] = useState<Base | null>(null),
    [first, setFirst] = useState(true),
    [camera, setCamera] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sent, setSent] = useState(false),
    [text, setText] = useState(s.cloth ? String(s.cloth.width) : "");
  const [wide, setWide] = useState(0),
    [drag, setDrag] = useState<XY[] | null>(null),
    // Taps on the picture mark flaws of the cloth.
    [marking, setMarking] = useState(false),
    [missed, setMissed] = useState(false),
    [rim, setRim] = useState<XY[] | null>(null),
    [finding, setFinding] = useState(false);
  const turn = useRef(0);

  async function measure(shot: Picture, from: Base | null, corners?: XY[]) {
    const mine = ++turn.current;
    setBusy(true);
    setError("");
    try {
      const out = await look({
        W: s.W,
        span: view.L,
        base: from,
        ...(corners ? { corners, size: seen!.size } : { image: shot.base64 }),
      });
      if (mine !== turn.current) return;
      setSeen(out);
      setFirst(!from);
      if (from) type(out.lost ? String(s.W - out.lost) : "");
      else setBase({ corners: out.corners, length: out.length });
    } catch (e) {
      if (mine !== turn.current) return;
      setError(
        e instanceof TicketError
          ? e.message
          : "Chưa kết nối được. Hãy thử lại khi có mạng.",
      );
      if (!corners) setSeen(null);
    } finally {
      if (mine === turn.current) {
        setBusy(false);
        setDrag(null);
      }
    }
  }
  function type(value: string) {
    setText(value);
    setSent(false);
  }
  function receive(shot: Picture) {
    setPicture(shot);
    setSeen(null);
    setCamera(false);
    setMarking(false);
    setRim(null);
    void measure(shot, base);
  }
  function restart() {
    turn.current++;
    setBase(null);
    setSeen(null);
    setPicture(null);
    setBusy(false);
    setError("");
    setCamera(true);
  }

  const typed = readWidth(text),
    empty = !text.trim(),
    wrong = !empty && !(typed > 0 && typed <= s.W);
  const width = empty || wrong ? s.W : typed;
  // The top margin of the ticket already holds the strip lost before this picture.
  const drawn = useMemo(
    () => seen && layOn(view, seen, width, 0),
    [view, seen, width],
  );
  const corners = drag ?? seen?.corners;
  const high = seen ? (wide * seen.size[1]) / seen.size[0] : 0;
  const short = seen ? view.L - seen.length : 0;
  const state = !seen
    ? null
    : seen.sure < 0.6
      ? "Chưa thấy rõ mép vải. Kéo bốn chấm vào đúng góc."
      : seen.out
        ? "Có góc vải nằm ngoài ảnh. Lùi lại rồi chụp thêm."
        : short > seen.blur
          ? `Vải ngắn hơn sơ đồ ${number(short)} mm. Hãy trải thêm vải.`
          : drawn!.off.length
            ? `${number(drawn!.off.length)} mảnh nằm ngoài vải. Gửi khổ vải để giác lại.`
            : "";
  const facts: [string, string][] = seen
    ? [
        ["Chiều dài vải", number(seen.length) + " mm"],
        ["Sơ đồ " + view.marker.marker_id, number(view.L) + " mm"],
        ...(first
          ? []
          : ([
              ["Lệch dọc", number(Math.round(seen.shift[0]) + 0) + " mm"],
              ["Lệch ngang", number(Math.round(seen.shift[1]) + 0) + " mm"],
              [
                "Góc xoay",
                number(Math.round(seen.angle * 10) / 10 + 0, 1) + "°",
              ],
            ] as [string, string][])),
        ["Sai số ảnh", "±" + number(Math.max(1, seen.blur)) + " mm"],
      ]
    : [];
  const same = s.cloth ? !empty && typed === s.cloth.width : empty;
  const open = openFlaws(s),
    marker = view.marker.marker_id;
  const spoilt = open.flatMap((f) =>
    f.at !== null && f.marker_id === marker ? [f.at] : [],
  );
  const red = useMemo(
    () =>
      drawn && spoilt.length
        ? view.items
            .filter((i) => spoilt.includes(i.index))
            .map((i) => drawn.path(i.piece.vertices))
            .join("")
        : "",
    [drawn, view, spoilt.join()],
  );
  async function tapped(x: number, y: number) {
    if (!seen || !picture || !wide || !high || finding) return;
    const mine = turn.current,
      place: XY = [x / wide, y / high];
    setRim(null);
    setFinding(true);
    // Without the model or the network the tapped point still counts.
    const found = await outlineOf(picture.base64, place).catch(() => null);
    setFinding(false);
    if (mine !== turn.current) return;
    setRim(found?.outline ?? null);
    const { hit, at } = under(view, seen, place, found?.outline);
    setMissed(!hit.length);
    const fresh = hit.filter((i) => !spoilt.includes(i));
    if (fresh.length)
      await field.spoil(fresh, 1, likelySpread(s, marker)?.id ?? null, at);
  }
  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(marking)
    .onEnd((e, ok) => ok && void tapped(e.x, e.y));

  return (
    <Page title="Căn lên vải">
      <View style={{ ...apart, marginTop: -6 }}>
        <Press
          label="Về sơ đồ"
          style={{ ...line, gap: 4 }}
          onPress={() => router.navigate("/board")}
        >
          <Icon name="chevron-back" color={c.accent} />
          <Txt tone={c.accent} weight="600">
            Sơ đồ {view.marker.marker_id}
          </Txt>
        </Press>
        {base && (
          <Press label="Làm lại" onPress={restart}>
            <Txt tone={c.accent} weight="600">
              Làm lại
            </Txt>
          </Press>
        )}
      </View>
      {camera ? (
        <>
          <Shutter
            title={base ? "Chụp lại" : "Chụp bàn cắt"}
            onPicture={receive}
            onError={setError}
          />
          <Txt size={15} tone={c.muted}>
            {base ? "Giữ máy đúng chỗ cũ." : "Chụp đủ bốn góc vải."}
          </Txt>
        </>
      ) : (
        picture && (
          <>
            <GestureDetector gesture={tap}>
              <View
                collapsable={false}
                accessibilityLabel="Ảnh bàn cắt"
                onLayout={(e) => setWide(e.nativeEvent.layout.width)}
                style={{
                  height: high || 220,
                  borderRadius: 21,
                  overflow: "hidden",
                  backgroundColor: c.mat,
                  justifyContent: "center",
                }}
              >
                {seen && (
                  <Image
                    source={{ uri: picture.uri }}
                    accessibilityLabel="Bàn cắt"
                    style={{ position: "absolute", width: wide, height: high }}
                  />
                )}
                {seen && drawn && corners && (
                  <Svg
                    width={wide}
                    height={high}
                    viewBox={`0 0 ${seen.size[0]} ${seen.size[1]}`}
                    style={{ position: "absolute" }}
                    pointerEvents="none"
                  >
                    {!drag &&
                      inOrder(Object.keys(drawn.paths)).map((k) => (
                        <Path
                          key={k}
                          d={drawn.paths[k] || "M0 0"}
                          fill={tint(k)[0]}
                          fillOpacity={0.62}
                          stroke="#fff"
                          strokeWidth={1.6}
                        />
                      ))}
                    {!drag && (
                      <Path
                        d={drawn.wrong || "M0 0"}
                        fill="#ff5260"
                        fillOpacity={0.8}
                        stroke="#fff"
                        strokeWidth={1.6}
                      />
                    )}
                    {!drag && !!red && (
                      <Path
                        d={red}
                        fill="#ff5260"
                        stroke="#fff"
                        strokeWidth={2.4}
                      />
                    )}
                    {!drag && (
                      <Path
                        d={drawn.frame}
                        fill="none"
                        stroke="#ff952f"
                        strokeWidth={3}
                        strokeDasharray="12 8"
                      />
                    )}
                    {!drag && marking && rim && (
                      <Polygon
                        points={rim
                          .map(([x, y]) => [x * seen.size[0], y * seen.size[1]])
                          .join(" ")}
                        fill="#ffd60a"
                        fillOpacity={0.45}
                        stroke="#ffd60a"
                        strokeWidth={5}
                      />
                    )}
                    <Polygon
                      points={corners
                        .map(([x, y]) => [x * seen.size[0], y * seen.size[1]])
                        .join(" ")}
                      fill="none"
                      stroke="#fff"
                      strokeWidth={3}
                    />
                  </Svg>
                )}
                {seen &&
                  !marking &&
                  corners?.map((p, i) => (
                    <Corner
                      key={i}
                      name={names[i]}
                      at={p}
                      box={[wide, high]}
                      onMove={(to) =>
                        setDrag(corners.map((q, k) => (k === i ? to : q)))
                      }
                      onEnd={(to) =>
                        void measure(
                          picture,
                          first ? null : base,
                          corners.map((q, k) => (k === i ? to : q)),
                        )
                      }
                    />
                  ))}
                {(busy || finding) && !drag && (
                  <ActivityIndicator color="#fff" size="large" />
                )}
              </View>
            </GestureDetector>
            {seen && (
              <Action
                quiet={!marking}
                icon={marking ? "checkmark" : "bandage-outline"}
                title={marking ? "Xong đánh dấu" : "Đánh dấu lỗi vải"}
                disabled={practice || blocked || busy}
                onPress={() => {
                  setMarking(!marking);
                  setMissed(false);
                }}
              />
            )}
            {marking && (
              <Txt size={15} tone={missed ? c.red : c.muted}>
                {finding
                  ? "AI đang khoanh vết lỗi."
                  : missed
                  ? "Chỗ này không có mảnh nào, không cần cắt bù."
                  : "Bấm vào chỗ rách, ố hoặc lỗi sợi trên ảnh."}
              </Txt>
            )}
            {spoilt.length > 0 && (
              <Action
                quiet
                icon="cut-outline"
                title={`${number(open.length)} mảnh cần cắt bù`}
                onPress={() => router.navigate("/recut")}
              />
            )}
            <Action
              quiet
              icon="camera-outline"
              title={base ? "Chụp lại khi vải dời" : "Chụp lại"}
              disabled={busy}
              onPress={() => setCamera(true)}
            />
          </>
        )
      )}
      {!!error && (
        <Txt tone={c.red} size={15}>
          {error}
        </Txt>
      )}
      {seen && !camera && (
        <Card>
          <View style={line} accessibilityLiveRegion="polite">
            <Icon
              name={state ? "alert-circle-outline" : "checkmark-circle"}
              color={state ? c.red : c.green}
            />
            <Txt weight="600" style={{ flex: 1 }}>
              {state || "Sơ đồ nằm trọn trên vải."}
            </Txt>
          </View>
          {seen.ai && (
            <Txt tone={c.muted} size={14}>
              AI (SAM 2.1) đã giúp tìm góc vải. Hãy nhìn lại bốn chấm trước khi
              cắt.
            </Txt>
          )}
          <View style={{ gap: 9 }}>
            {facts.map(([name, value]) => (
              <View key={name} style={apart}>
                <Txt tone={c.muted}>{name}</Txt>
                <Txt weight="600">{value}</Txt>
              </View>
            ))}
          </View>
        </Card>
      )}
      <Card>
        <Txt weight="600">Khổ vải đo được (mm)</Txt>
        <TextInput
          accessibilityLabel="Khổ vải đo được"
          keyboardType="decimal-pad"
          placeholder={"Đủ khổ " + number(s.W)}
          placeholderTextColor={c.muted}
          value={text}
          onChangeText={type}
          style={{
            fontSize: 20,
            fontWeight: "600",
            color: c.ink,
            borderRadius: 15,
            padding: 14,
            backgroundColor: c.raised,
          }}
        />
        {wrong && (
          <Txt tone={c.red} size={14}>
            Nhập số từ 1 đến {number(s.W)}.
          </Txt>
        )}
        <Action
          title={sent ? "Đã gửi về web" : "Gửi khổ vải về web"}
          icon={sent ? "checkmark" : "arrow-up-outline"}
          disabled={practice || blocked || wrong || same}
          onPress={async () =>
            setSent(await measured(empty || typed === s.W ? null : typed))
          }
        />
        {practice && (
          <Txt size={14} tone={c.muted}>
            Mẫu thực hành không gửi được. Hãy quét mã phiếu cắt.
          </Txt>
        )}
      </Card>
    </Page>
  );
}

function Corner({
  name,
  at,
  box,
  onMove,
  onEnd,
}: {
  name: string;
  at: XY;
  box: XY;
  onMove: (to: XY) => void;
  onEnd: (to: XY) => void;
}) {
  const from = useRef(at);
  const to = (e: { translationX: number; translationY: number }): XY => [
    from.current[0] + e.translationX / box[0],
    from.current[1] + e.translationY / box[1],
  ];
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onStart(() => {
      from.current = at;
    })
    .onUpdate((e) => onMove(to(e)))
    .onEnd((e) => onEnd(to(e)));
  return (
    <GestureDetector gesture={pan} touchAction="none">
      <View
        collapsable={false}
        accessibilityLabel={"Góc " + name}
        style={{
          position: "absolute",
          left: at[0] * box[0] - 24,
          top: at[1] * box[1] - 24,
          width: 48,
          height: 48,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            width: 18,
            height: 18,
            borderRadius: 9,
            borderWidth: 2.5,
            borderColor: "#fff",
            backgroundColor: "#ff8a22",
          }}
        />
      </View>
    </GestureDetector>
  );
}
