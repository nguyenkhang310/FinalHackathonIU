/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  answers,
  contains,
  figuresOf,
  gap,
  greeting,
  heart,
  hit,
  keepSnapshot,
  kitsOf,
  layersOf,
  layOn,
  likelySpread,
  merged,
  nextProgress,
  nextStart,
  openFlaws,
  products,
  readWidth,
  recutView,
  redrawn,
  spot,
  stateOf,
  tokenOf,
  under,
  viewOf,
  whole,
  type Flaw,
  type Look,
  type Recut,
  type Sheet,
  type XY,
} from "../src/lib/model";

const square = (x: number, y: number): XY[] => [
  [x, y],
  [x + 20, y],
  [x + 20, y + 20],
  [x, y + 20],
];
const bent: XY[] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [5, 10],
  [5, 5],
  [0, 5],
];
const fixture: Sheet = {
  name: "thu.json",
  W: 200,
  order: { S: 50, M: 30 },
  mode: "free",
  margin: { bottom: 0, top: 0 },
  efficiency: 80,
  fabric: 12,
  created: 1,
  expires: 2,
  markers: [
    { marker_id: 1, ratio: { S: 1, M: 1 }, length: 0.4, efficiency: 80 },
    { marker_id: 2, ratio: { S: 2 }, length: 0.3, efficiency: 81 },
  ],
  spreads: [
    { id: 1, marker_id: 1, layers: 20 },
    { id: 2, marker_id: 1, layers: 10 },
    { id: 3, marker_id: 2, layers: 10 },
  ],
  placements: [
    { marker_id: 1, set_id: 1, size: "S", piece_id: "A", vertices: bent },
    { marker_id: 2, set_id: 1, size: "S", piece_id: "A", vertices: bent },
    {
      marker_id: 1,
      set_id: 2,
      size: "M",
      piece_id: "A",
      vertices: square(100, 40),
    },
  ],
  revision: 1,
  completed: [],
  issue: "",
  issueAt: null,
};

test("QR accepts only a field token. Scanned hosts never select the API server", () => {
  const t = "abcd".repeat(12);
  assert.equal(tokenOf("https://app.example/mobile/#ticket=" + t), t);
  for (const invalid of [
    "https://app.example/mobile/?ticket=" + t,
    "javascript:" + t,
    t + "0",
    "invalid",
  ])
    assert.equal(tokenOf(invalid), "");
});
test("progress counts spreads, allows undo and rejects unknown ones", () => {
  const next = { ...fixture, ...nextProgress(fixture, 2) };
  assert.deepEqual(next.completed, [2]);
  assert.deepEqual(nextProgress(next, 1).completed, [1, 2]);
  assert.deepEqual(nextProgress(next, 2).completed, []);
  assert.throws(() => nextProgress(next, 4));
});
test("a spread goes on the table first and leaves it when it is cut", () => {
  assert.equal(stateOf(fixture, 2), "pending");
  const busy = { ...fixture, ...nextStart(fixture, 2) };
  assert.equal(stateOf(busy, 2), "doing");
  assert.deepEqual(nextStart(busy, 2).started, []);
  const cut = { ...busy, ...nextProgress(busy, 2) };
  assert.equal(stateOf(cut, 2), "done");
  assert.deepEqual(cut.started, []);
  assert.throws(() => nextStart(cut, 2));
  assert.throws(() => nextStart(fixture, 99));
});
test("products and layers follow the spreads that were cut", () => {
  assert.equal(layersOf(fixture, false), 40);
  const some = { ...fixture, completed: [1] };
  assert.deepEqual(products(some), [
    { size: "S", want: 50, done: 20 },
    { size: "M", want: 30, done: 20 },
  ]);
  const all = { ...fixture, completed: [1, 2, 3] };
  assert.ok(products(all).every((p) => p.done === p.want));
  assert.equal(layersOf(all, true), 40);
});
test("a view holds one marker and keeps the positions in the whole plan", () => {
  const one = viewOf(fixture, 1);
  assert.equal(one.L, 400);
  assert.deepEqual(
    one.items.map((i) => i.index),
    [0, 2],
  );
  assert.deepEqual(kitsOf(one), [1, 2]);
  assert.equal(viewOf(fixture, 99).marker.marker_id, 1);
});
test("a tap finds the piece in both orientations, also in concave outlines", () => {
  const one = viewOf(fixture, 1);
  assert.equal(hit(one, 110 / 400, 1 - 50 / 200, false)?.index, 2);
  assert.equal(hit(one, 50 / 200, 110 / 400, true)?.index, 2);
  assert.equal(hit(one, 0.6, 0.6, true), undefined);
  assert(contains(bent, 7, 7));
  assert(!contains(bent, 2, 7));
  for (const vertical of [true, false]) {
    const at = spot(one, 2, vertical)!;
    assert.equal(hit(one, at.x, at.y, vertical)?.index, 2);
  }
  assert.equal(spot(one, 1, false), null); // it lies on the other marker
});
test("a label sits inside its piece", () => {
  for (const v of [bent, square(3, 4)]) {
    const at = heart(v);
    assert(contains(v, at.x, at.y) && at.w > 0 && at.h > 0);
  }
});
test("the bundled practice sheet is complete", () => {
  const url = new URL("../assets/practice.json", import.meta.url);
  const sample: Sheet = JSON.parse(readFileSync(url, "utf8"));
  assert.ok(whole(sample));
  assert.ok(!whole({ ...sample, placements: [] }));
  const all = { ...sample, completed: sample.spreads.map((p) => p.id) };
  assert.ok(products(all).every((p) => p.done === p.want));
  assert.equal(sample.created, 0);
});

test("welcome follows the device clock at each boundary", () => {
  assert.deepEqual(
    [0, 4, 5, 10, 11, 13, 14, 17, 18, 23].map(greeting),
    [
      "tối",
      "tối",
      "sáng",
      "sáng",
      "trưa",
      "trưa",
      "chiều",
      "chiều",
      "tối",
      "tối",
    ].map((period) => "Chào buổi " + period),
  );
});

test("marking and undoing a spread preserves a linked report at index zero", () => {
  const sheet = { ...fixture, issue: "Rách", issueAt: 0 };
  const first = nextProgress(sheet, 1);
  const undone = nextProgress({ ...sheet, ...first }, 1);
  assert.equal(first.issueAt, 0);
  assert.equal(undone.issueAt, 0);
  assert.equal(undone.issue, sheet.issue);
});

test("only a pristine practice sheet follows an updated sample", () => {
  const sample = {
    sheet: { ...fixture, created: 0 },
    ticket: "",
    pending: false,
  };
  assert.equal(keepSnapshot(null), false);
  assert.equal(keepSnapshot(sample), false);
  // A sheet saved by the earlier version of the app has no spreads.
  const old = { ...sample, ticket: "abcd".repeat(12), sheet: { n: 3 } };
  assert.equal(keepSnapshot(old as never), false);
  assert.ok(keepSnapshot({ ...sample, ticket: "abcd".repeat(12) }));
  assert.ok(keepSnapshot({ ...sample, pending: true }));
  for (const patch of [
    { completed: [1] },
    { issue: "Lỗi vải" },
    { issueAt: 0 },
    { created: 123456789 },
  ]) {
    assert.ok(
      keepSnapshot({ ...sample, sheet: { ...sample.sheet, ...patch } }),
    );
  }
});

test("the marker lands on the picture and pieces off the cloth are found", () => {
  const view = viewOf(fixture, fixture.markers[0].marker_id);
  // One millimetre is one thousandth of a picture of 1000 × 500, y pointing up.
  const look: Look = {
    size: [1000, 500],
    corners: [],
    sure: 1,
    matrix: [0.001, 0, 0, 0, -0.002, 1, 0, 0, 1],
    length: view.L,
    lost: 0,
    angle: 0,
    shift: [0, 0],
    blur: 0,
    out: false,
  };
  const all = layOn(view, look, view.W, 0);
  assert.deepEqual(all.off, []);
  assert.ok(all.frame.startsWith("M0.0 500.0L"));
  const top = Math.max(
    ...view.items.flatMap((i) => i.piece.vertices.map(([, y]) => y)),
  );
  const off = layOn(view, look, top - 1, 0).off;
  assert.ok(off.length > 0 && off.length <= view.items.length);
  assert.deepEqual(layOn(view, look, top, 1).off, off);
  assert.equal(
    layOn(view, { ...look, length: 1 }, view.W, 0).off.length,
    view.items.length,
  );
});

test("a typed width is read the Vietnamese way", () => {
  assert.equal(readWidth("1.470"), 1470);
  assert.equal(readWidth("1470,5"), 1470.5);
  assert.ok(Number.isNaN(readWidth(" ")));
  assert.ok(Number.isNaN(readWidth("abc")));
});

const flaw = (id: number, at: number | null = 0): Flaw => ({
  ...{ id, at, marker_id: 1, set_id: 1, piece_id: "A", size: "S" },
  ...{ spread: 1, layers: 1, x: null, y: null },
});
const small = (id: number, flaws: number[], done = false): Recut => ({
  ...{ id, time: 5, flaws, done, layers: 2, length: 0.2, fabric: 0.4 },
  efficiency: 50,
  pieces: [{ piece_id: "A", size: "S", count: 2 }],
  items: [{ set_id: 1, size: "S", piece_id: "A", vertices: bent }],
});
test("spoilt pieces wait until their small marker was cut", () => {
  const s: Sheet = {
    ...fixture,
    flaws: [flaw(1), flaw(2, 2), flaw(3, null)],
    recuts: [small(1, [1], true), small(2, [2])],
  };
  const open = openFlaws(s);
  assert.deepEqual(
    open.map((f) => f.id),
    [2, 3],
  );
  assert.ok(answers(s.recuts![0], open)); // it was cut
  assert.ok(!answers(s.recuts![1], open)); // flaw 3 came later
  assert.ok(answers(small(2, [2, 3]), open));
  assert.deepEqual(openFlaws(fixture), []);
  const view = recutView(s, s.recuts![1]);
  assert.equal(view.L, 200);
  assert.equal(hit(view, 7 / 200, 1 - 7 / 200, false)?.piece.piece_id, "A");
});
test("the spread on the table is the likely place of a flaw", () => {
  assert.equal(likelySpread(fixture, 1).id, 1);
  assert.equal(likelySpread({ ...fixture, completed: [1, 2] }, 1).id, 2);
  const busy = { ...fixture, completed: [1], started: [2] };
  assert.equal(likelySpread(busy, 1).id, 2);
  assert.equal(likelySpread(fixture, 2).id, 3);
});
test("news without drawings keeps the drawings on the phone", () => {
  const s: Sheet = { ...fixture, version: 1, recuts: [small(1, [1])] };
  const bare = { ...small(1, [1]), items: undefined };
  const news = { stamp: 9, version: 1, completed: [1], recuts: [bare] };
  const next = merged(s, news);
  assert.deepEqual(next.completed, [1]);
  assert.equal(next.placements, s.placements);
  assert.equal(next.recuts![0].items, s.recuts![0].items);
  assert.ok(!redrawn(s, news));
  // Laid again a moment later, or another plan: the drawings must be fetched.
  assert.ok(redrawn(s, { ...news, recuts: [{ ...bare, time: 6 }] }));
  assert.ok(redrawn(s, { ...news, version: 2 }));
  assert.ok(!redrawn(fixture, {}));
});
test("a tap on the picture finds every piece the flaw may touch", () => {
  const view = viewOf(fixture, 1);
  const look: Look = {
    ...{ size: [1000, 500], corners: [], sure: 1, length: view.L, lost: 0 },
    matrix: [0.001, 0, 0, 0, -0.002, 1, 0, 0, 1],
    ...{ angle: 0, shift: [0, 0], blur: 5, out: false },
  };
  const tap = (x: number, y: number) =>
    under(view, look, [x / 1000, 1 - y / 500]);
  assert.deepEqual(tap(110, 50).hit, [2]);
  assert.ok(Math.abs(tap(110, 50).at[0] - 110) < 1e-6);
  assert.deepEqual(tap(124, 50).hit, [2]); // 4 mm beside it, within the blur
  assert.deepEqual(tap(200, 150).hit, []);
  // With the outline of the flaw, also the pieces that it only reaches into.
  const hole = [[100, 40], [205, 40], [205, 160], [100, 160]].map(
    ([x, y]): XY => [x / 1000, 1 - y / 500],
  );
  const wide = under(view, look, [0.2, 0.7], hole);
  assert.ok(wide.hit.includes(2));
  assert.ok(Math.abs(wide.at[0] - 200) < 1e-6);
  assert.equal(gap(bent, [7, 7]), 0);
  assert.ok(Math.abs(gap(bent, [13, 14]) - 5) < 1e-9);
});
test("the indicators follow the drawings when the ticket has none", () => {
  const url = new URL("../assets/practice.json", import.meta.url);
  const sample: Sheet = JSON.parse(readFileSync(url, "utf8"));
  const { figures: _, ...old } = sample,
    f = figuresOf(old);
  const total = Object.values(sample.order).reduce((a, b) => a! + b!, 0)!;
  assert.ok(Math.abs(f.consumption * total - sample.fabric) < 1e-6);
  const share = 100 * (1 - f.waste / sample.fabric);
  assert.ok(Math.abs(share - sample.efficiency) < 0.01);
  const again = Object.entries(f.consumption_by_size).reduce(
    (sum, [k, n]) => sum + n! * sample.order[k]!,
    0,
  );
  assert.ok(Math.abs(again - sample.fabric) < 1e-6);
  const told = { consumption: 1, consumption_by_size: {}, waste: 2 };
  assert.equal(figuresOf({ ...sample, figures: told }), told);
});
