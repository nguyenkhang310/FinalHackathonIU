import { useState, useMemo, useEffect } from "react";
import { View, TextInput } from "react-native";
import { router } from "expo-router";
import { useField } from "@/lib/context";
import {
  Txt,
  Card,
  Page,
  Press,
  Action,
  apart,
  line,
  Icon,
  Bar,
  Kits,
} from "@/components/ui";
import { Segments } from "@/components/segments";
import { label, layersOf, number, openFlaws, stateOf } from "@/lib/model";
export default function Work() {
  const {
    sheet: s,
    c,
    blocked,
    mark,
    begin,
    renewed,
    seen,
    report,
    practice,
    show: open,
    locate,
    draftAt,
    setDraftAt,
  } = useField();
  const [note, edit] = useState(s.issue),
    [show, expand] = useState(false);
  const [at, attach] = useState(s.issueAt ?? null);
  const reported = s.issueAt == null ? undefined : s.placements[s.issueAt];
  const piece = at === null ? undefined : s.placements[at];
  const unchanged =
    note.trim() === s.issue && (at ?? null) === (s.issueAt ?? null);
  const [page, move] = useState(0),
    [filter, choose] = useState(0);
  useEffect(() => {
    edit(s.issue);
    attach(s.issueAt ?? null);
    move(0);
  }, [s.placements, s.issue, s.issueAt]);
  useEffect(() => {
    if (draftAt === null) return;
    if (s.placements[draftAt]) {
      attach(draftAt);
      expand(true);
    }
    setDraftAt(null);
  }, [draftAt, setDraftAt, s.placements]);
  const targets = useMemo(
    () =>
      s.spreads.filter(
        (p) => filter === 0 || s.completed.includes(p.id) === (filter === 2),
      ),
    [s.spreads, s.completed, filter],
  );
  const last = Math.max(0, Math.ceil(targets.length / 12) - 1),
    current = Math.min(last, page);
  const go = (marker_id: number) => {
    open(marker_id);
    router.navigate("/board");
  };
  const cut = layersOf(s, true),
    layers = cut + layersOf(s, false);
  const spoilt = openFlaws(s),
    small = s.recuts?.find((r) => !r.done);
  return (
    <Page title="Tiến độ" key={at ?? "general"}>
      <View style={{ gap: 12 }}>
        <View style={apart}>
          <Txt size={18} weight="600" lines={1} style={{ flex: 1 }}>
            {label(s.name)}
          </Txt>
          <Txt tone={c.muted} weight="500" size={16}>
            {s.completed.length} / {s.spreads.length} bàn
          </Txt>
        </View>
        <Bar value={cut / layers} />
        <Txt size={14} tone={c.muted}>
          {number(cut)} / {number(layers)} lớp vải
        </Txt>
      </View>
      {renewed > 0 && (
        <Card style={{ ...apart, paddingVertical: 12 }}>
          <Icon name="refresh-outline" color={c.accent} />
          <Txt size={15} style={{ flex: 1 }}>
            Đơn hàng đã đổi. Đây là kế hoạch bản {renewed}. Bàn đã cắt được giữ
            nguyên.
          </Txt>
          <Press label="Đã xem kế hoạch mới" onPress={seen}>
            <Icon name="close" size={18} />
          </Press>
        </Card>
      )}
      <Card style={{ paddingVertical: 6, gap: 8 }}>
        <Press
          label="Báo lỗi"
          style={{ ...apart, minHeight: 46 }}
          onPress={() => expand((v) => !v)}
        >
          <Icon name="flag-outline" color={s.issue ? c.red : c.accent} />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt size={17}>{s.issue ? "Lỗi đã báo" : "Báo lỗi"}</Txt>
            {!!s.issue && !show && (
              <Txt size={14} tone={c.muted} lines={2}>
                {s.issue}
              </Txt>
            )}
          </View>
          <Icon
            name={show ? "chevron-down" : "chevron-forward"}
            color={c.muted}
            size={16}
          />
        </Press>
        {!show && reported && s.issueAt !== null && s.issueAt !== undefined && (
          <Press
            label="Xem mảnh báo lỗi"
            style={apart}
            onPress={() => {
              locate(s.issueAt!);
              router.navigate("/board");
            }}
          >
            <Txt tone={c.accent} weight="500" style={{ flex: 1 }} lines={2}>
              Xem {reported.piece_id} · Bộ {reported.set_id} · Sơ đồ{" "}
              {reported.marker_id}
            </Txt>
            <Icon name="expand-outline" color={c.accent} size={17} />
          </Press>
        )}
        {show && (
          <View style={{ gap: 14, paddingBottom: 12 }}>
            {piece && (
              <View style={apart}>
                <Txt size={15} tone={c.muted} style={{ flex: 1 }} lines={2}>
                  {piece.piece_id} · cỡ {piece.size} · Bộ {piece.set_id} · Sơ đồ{" "}
                  {piece.marker_id}
                </Txt>
                <Press label="Bỏ vị trí mảnh" onPress={() => attach(null)}>
                  <Icon name="close" size={18} />
                </Press>
              </View>
            )}
            <TextInput
              multiline
              accessibilityLabel="Mô tả lỗi"
              maxLength={300}
              placeholder="Ví dụ, bàn 2 bị rách vải ở mép"
              placeholderTextColor={c.muted}
              textAlignVertical="top"
              value={note}
              onChangeText={edit}
              style={{
                fontSize: 17,
                color: c.ink,
                minHeight: 95,
                borderRadius: 15,
                padding: 14,
                backgroundColor: c.raised,
              }}
            />
            <Action
              title={
                unchanged && s.issue
                  ? "Đã ghi nhận"
                  : s.issue && !note.trim()
                    ? "Xóa báo lỗi"
                    : practice
                      ? "Lưu thử"
                      : "Gửi báo lỗi"
              }
              disabled={blocked || unchanged || (!s.issue && !note.trim())}
              onPress={async () => {
                if (await report(note, at)) expand(false);
              }}
            />
          </View>
        )}
      </Card>
      <Card style={{ paddingVertical: 6 }}>
        <Press
          label="Mở cắt bù"
          style={{ ...apart, minHeight: 46 }}
          onPress={() => router.navigate("/recut")}
        >
          <Icon
            name="bandage-outline"
            color={spoilt.length ? c.red : c.accent}
          />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt size={17}>Cắt bù</Txt>
            {spoilt.length > 0 && (
              <Txt size={14} tone={c.muted} lines={2}>
                {number(spoilt.length)} mảnh cần cắt lại
                {small && ` · Sơ đồ dài ${number(small.length, 3)} m`}
              </Txt>
            )}
          </View>
          <Icon name="chevron-forward" color={c.muted} size={16} />
        </Press>
      </Card>
      <Segments
        value={filter}
        change={(v) => {
          choose(v);
          move(0);
        }}
        items={["Tất cả", "Chưa cắt", "Đã cắt"]}
      />
      <Card style={{ paddingVertical: 0, paddingHorizontal: 12, gap: 0 }}>
        {targets.slice(current * 12, (current + 1) * 12).map((p, k) => {
          const state = stateOf(s, p.id),
            on = state === "done",
            doing = state === "doing",
            m = s.markers.find((q) => q.marker_id === p.marker_id)!;
          return (
            <View key={p.id} style={{ ...line, gap: 5 }}>
              <Press
                disabled={blocked}
                label={`Bàn ${p.id} · ${on ? "đã cắt" : "chưa cắt"}`}
                onPress={() => mark(p.id)}
              >
                {on ? (
                  <Icon name="checkmark-circle" size={31} color={c.accent} />
                ) : (
                  <View
                    style={{
                      borderWidth: 1.6,
                      width: 25,
                      height: 25,
                      borderColor: c.muted,
                      borderRadius: 15,
                    }}
                  />
                )}
              </Press>
              <View
                style={{
                  ...line,
                  gap: 0,
                  flex: 1,
                  borderTopWidth: k ? 0.6 : 0,
                  borderColor: c.line,
                }}
              >
                <Press
                  label={`Đánh dấu bàn ${p.id}`}
                  onPress={() => mark(p.id)}
                  disabled={blocked}
                  style={{
                    flex: 1,
                    alignItems: "flex-start",
                    gap: 6,
                    paddingVertical: 11,
                  }}
                >
                  <Txt size={17} weight="500" tone={on ? c.muted : c.ink}>
                    Bàn {p.id} · {number(p.layers)} lớp
                  </Txt>
                  <Kits ratio={m.ratio} />
                </Press>
                {!on && (
                  <Press
                    label={
                      doing ? `Bỏ bắt đầu bàn ${p.id}` : `Bắt đầu bàn ${p.id}`
                    }
                    onPress={() => begin(p.id)}
                    disabled={blocked}
                    style={{ minHeight: 44, paddingHorizontal: 8 }}
                  >
                    <Txt
                      size={15}
                      weight="600"
                      tone={doing ? c.green : c.accent}
                    >
                      {doing ? "Đang cắt" : "Bắt đầu"}
                    </Txt>
                  </Press>
                )}
                <Press
                  label={`Xem sơ đồ ${p.marker_id}`}
                  onPress={() => go(p.marker_id)}
                  style={{ ...line, gap: 5, paddingHorizontal: 5 }}
                >
                  <Txt tone={c.muted} size={15}>
                    Sơ đồ {p.marker_id}
                  </Txt>
                  <Icon name="chevron-forward" color={c.muted} size={15} />
                </Press>
              </View>
            </View>
          );
        })}
        {!targets.length && (
          <View style={{ padding: 26, alignItems: "center", gap: 12 }}>
            <Icon name="checkmark-circle-outline" size={32} color={c.muted} />
            <Txt tone={c.muted}>
              {filter === 1 ? "Đã cắt hết các bàn" : "Chưa cắt bàn nào"}
            </Txt>
          </View>
        )}
        {last > 0 && (
          <View style={{ ...apart, borderTopWidth: 0.5, borderColor: c.line }}>
            <Press
              label="Trang trước"
              onPress={() => move(current - 1)}
              disabled={!current}
            >
              <Icon name="chevron-back" color={c.accent} />
            </Press>
            <Txt tone={c.muted} size={15}>
              {current + 1} / {last + 1}
            </Txt>
            <Press
              label="Trang sau"
              onPress={() => move(current + 1)}
              disabled={current >= last}
            >
              <Icon name="chevron-forward" color={c.accent} />
            </Press>
          </View>
        )}
      </Card>
    </Page>
  );
}
