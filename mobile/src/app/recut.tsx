import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  Action,
  Card,
  Icon,
  Page,
  Press,
  SizeTag,
  Txt,
  apart,
  line,
} from "@/components/ui";
import { Fabric } from "@/components/fabric";
import { useField } from "@/lib/context";
import {
  answers,
  likelySpread,
  number,
  openFlaws,
  recutView,
  type Recut,
} from "@/lib/model";

/** Pieces on a flaw of the cloth, and the small marker that cuts exactly those again. */
export default function RecutPage() {
  const field = useField();
  const { sheet: s, view, c, practice, blocked, busy } = field;
  const { at } = useLocalSearchParams<{ at?: string }>();
  const index = at === undefined ? -1 : Number(at),
    piece = s.placements[index];
  const lays = s.spreads.filter((p) => p.marker_id === piece?.marker_id);
  const [picked, pick] = useState<number | null>(null),
    [wish, setWish] = useState(1);
  const lay =
    lays.find((p) => p.id === picked) ??
    (piece && likelySpread(s, piece.marker_id));
  const layers = Math.min(wish, lay?.layers ?? 1);
  useEffect(() => {
    pick(null);
    setWish(1);
  }, [at]);
  const open = openFlaws(s),
    recuts = s.recuts ?? [],
    waiting = recuts.find((r) => !r.done),
    fresh = !!waiting && answers(waiting, open);
  const back = () => {
    if (piece) field.locate(index);
    router.navigate("/board");
  };
  const add = async () => {
    if (await field.spoil([index], layers, lay?.id ?? null))
      router.setParams({ at: undefined });
  };
  return (
    <Page title="Cắt bù">
      <Press
        label="Về sơ đồ"
        style={{ ...line, gap: 4, alignSelf: "flex-start", marginTop: -6 }}
        onPress={back}
      >
        <Icon name="chevron-back" color={c.accent} />
        <Txt tone={c.accent} weight="600">
          Sơ đồ {piece?.marker_id ?? view.marker.marker_id}
        </Txt>
      </Press>
      {piece && (
        <Card>
          <View style={apart}>
            <View style={{ flex: 1, gap: 4 }}>
              <Txt size={19} weight="600" lines={2}>
                {piece.piece_id}
              </Txt>
              <Txt size={15} tone={c.muted}>
                Bộ {piece.set_id} · Sơ đồ {piece.marker_id}
              </Txt>
            </View>
            <SizeTag size={piece.size} />
          </View>
          {lays.length > 1 && (
            <View style={{ ...line, flexWrap: "wrap", gap: 8 }}>
              {lays.map((p) => {
                const on = p.id === lay?.id;
                return (
                  <Press
                    key={p.id}
                    label={`Lỗi ở bàn ${p.id}`}
                    tabSelected={on}
                    onPress={() => pick(p.id)}
                    style={{
                      paddingHorizontal: 14,
                      borderRadius: 22,
                      backgroundColor: on ? c.indicator : c.raised,
                    }}
                  >
                    <Txt size={15} weight="600" tone={on ? c.accent : c.ink}>
                      Bàn {p.id} · {number(p.layers)} lớp
                    </Txt>
                  </Press>
                );
              })}
            </View>
          )}
          <View style={apart}>
            <Txt>Số lớp bị lỗi</Txt>
            <View
              style={{
                ...line,
                gap: 0,
                borderRadius: 22,
                backgroundColor: c.raised,
              }}
            >
              <Press
                label="Bớt một lớp"
                disabled={layers <= 1}
                onPress={() => setWish(layers - 1)}
              >
                <Icon name="remove" />
              </Press>
              <Txt
                size={18}
                weight="600"
                style={{ minWidth: 34, textAlign: "center" }}
              >
                {number(layers)}
              </Txt>
              <Press
                label="Thêm một lớp"
                disabled={layers >= (lay?.layers ?? 1)}
                onPress={() => setWish(layers + 1)}
              >
                <Icon name="add" />
              </Press>
            </View>
          </View>
          <Action
            title="Cần cắt bù mảnh này"
            icon="bandage-outline"
            disabled={practice || blocked}
            onPress={add}
          />
        </Card>
      )}
      <Card>
        <View style={apart}>
          <Txt size={18} weight="600">
            Mảnh cần cắt lại
          </Txt>
          <Txt tone={c.muted}>{number(open.length)}</Txt>
        </View>
        {open.map((f) => (
          <View key={f.id} style={line}>
            <SizeTag size={f.size} />
            <Press
              label={`Xem ${f.piece_id} bộ ${f.set_id} trên sơ đồ`}
              disabled={f.at === null}
              style={{ flex: 1, alignItems: "flex-start", gap: 3, opacity: 1 }}
              onPress={() => {
                field.locate(f.at!);
                router.navigate("/board");
              }}
            >
              <Txt weight="600" lines={1}>
                {f.piece_id}
              </Txt>
              <Txt size={14} tone={c.muted} lines={1}>
                Bộ {f.set_id} · Sơ đồ {f.marker_id}
                {f.spread !== null && ` · Bàn ${f.spread}`} · {number(f.layers)}{" "}
                lớp
              </Txt>
            </Press>
            <Press
              label={`Bỏ ${f.piece_id} bộ ${f.set_id}`}
              disabled={blocked}
              onPress={() => void field.unspoil(f.id)}
            >
              <Icon name="close" size={18} />
            </Press>
          </View>
        ))}
        {!open.length && (
          <Txt size={15} tone={c.muted}>
            {practice
              ? "Mẫu thực hành không gửi được. Hãy quét mã phiếu cắt."
              : "Chưa có mảnh nào. Bấm vào mảnh trên sơ đồ, hoặc chụp chỗ vải bị lỗi."}
          </Txt>
        )}
        <View style={{ ...line, flexWrap: "wrap" }}>
          <View style={{ flex: 1, minWidth: 130 }}>
            <Action
              quiet
              icon="grid-outline"
              title="Chọn mảnh"
              onPress={() => router.navigate("/board")}
            />
          </View>
          <View style={{ flex: 1, minWidth: 130 }}>
            <Action
              quiet
              icon="camera-outline"
              title="Chụp vải"
              onPress={() => router.navigate("/fit")}
            />
          </View>
        </View>
        {open.length > 0 && !fresh && (
          <Action
            icon="cut-outline"
            title={
              busy
                ? "Đang xếp mảnh…"
                : waiting
                  ? "Lập lại sơ đồ cắt bù"
                  : "Lập sơ đồ cắt bù"
            }
            disabled={blocked}
            onPress={() => void field.recut()}
          />
        )}
      </Card>
      {[...recuts].reverse().map((r) => (
        <Small
          key={r.id + "|" + r.time}
          r={r}
          old={!answers(r, open)}
          last={r.id === recuts[recuts.length - 1].id}
        />
      ))}
    </Page>
  );
}

/** The small marker with what the table needs to lay and cut it. */
function Small({
  r,
  old,
  last,
}: {
  r: Recut;
  /** The list of flaws has changed since. */
  old: boolean;
  last: boolean;
}) {
  const { sheet: s, c, blocked, recutDone } = useField();
  const view = useMemo(() => recutView(s, r), [s.W, r.items, r.length]);
  const facts: [string, string][] = [
    ["Số lớp", number(r.layers)],
    ["Dài", number(r.length, 3) + " m"],
    ["Vải cắt bù", number(r.fabric, 2) + " m"],
    ["Số mảnh", number(r.pieces.reduce((n, p) => n + p.count, 0))],
  ];
  // The longer side lies across the screen.
  const vertical = view.L < view.W;
  return (
    <Card>
      <View style={apart}>
        <Txt size={18} weight="600">
          Sơ đồ cắt bù {r.id}
        </Txt>
        {r.done && <Icon name="checkmark-circle" color={c.green} />}
      </View>
      {r.items ? (
        <View
          accessibilityLabel={"Sơ đồ cắt bù " + r.id}
          style={{
            width: "100%",
            aspectRatio: vertical ? view.W / view.L : view.L / view.W,
            borderRadius: 10,
            overflow: "hidden",
            backgroundColor: "#222224",
          }}
        >
          <Fabric view={view} margin={s.margin} vertical={vertical} />
        </View>
      ) : (
        <ActivityIndicator color={c.accent} />
      )}
      <View style={{ gap: 9 }}>
        {facts.map(([name, value]) => (
          <View key={name} style={apart}>
            <Txt tone={c.muted}>{name}</Txt>
            <Txt weight="600">{value}</Txt>
          </View>
        ))}
      </View>
      {old && (
        <Txt size={15} tone={c.red}>
          Danh sách lỗi đã đổi. Lập lại sơ đồ trước khi cắt.
        </Txt>
      )}
      {(last || !r.done) && (
        <Action
          quiet={r.done}
          icon={r.done ? "arrow-undo-outline" : "checkmark-circle-outline"}
          title={r.done ? "Hoàn tác" : "Đã cắt bù"}
          disabled={blocked || (old && !r.done)}
          onPress={() => void recutDone(r.id, !r.done)}
        />
      )}
    </Card>
  );
}
