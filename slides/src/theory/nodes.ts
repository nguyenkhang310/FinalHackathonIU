/** Các khối của thuật toán đang chạy trong sản phẩm (algorithms/tv3_nghia), đường nối và lộ trình tự chạy. */
export type Pt = [number, number];
export type Shape = "block" | "data" | "gate";
export type Node = { id: string; kind: Shape; x: number; z: number; name: string; hint: string; key?: boolean };
export type Edge = { from: string; to: string; pts: Pt[]; label?: { text: string; at: Pt } };

export const HALF_W = 1.3, HALF_D = 0.56, GATE_D = 0.86, ROW = 1.86;
const COLS = [-5.1, -1.7, 1.7, 5.1];
const n = (id: string, col: number, row: number, name: string, hint: string, kind: Shape = "block", key = false): Node => ({ id, kind, x: COLS[col], z: row * ROW, name, hint, key });

export const NODES: Node[] = [
  n("data", 1, 0, "Đọc tệp đề", "Khổ vải, đơn hàng và bộ rập từng cỡ.", "data"),
  n("ratio", 1, 1, "Liệt kê tỷ lệ cỡ", "Mỗi sơ đồ xếp mấy bộ S, M, L, XL?"),
  n("open", 1, 2, "Bản đầu", "Đặt từng mảnh vào chỗ sát đầu cuộn, thử hàng nghìn thứ tự."),
  n("nfp", 0, 3, "Bảng vùng cấm", "Tính sẵn mọi vị trí làm hai mảnh chồng nhau.", "block", true),
  n("big", 1, 3, "Khung mảnh lớn", "Bỏ mảnh nhỏ ra, xếp thân áo quần trước.", "block", true),
  n("small", 1, 4, "Nhét mảnh nhỏ", "Mảnh nhỏ chui vào khe giữa các mảnh lớn."),
  n("valid", 2, 4, "Hợp lệ?", "Đủ bộ, đúng chiều, không chồng quá 0,01 mm.", "gate"),
  n("keep", 2, 3, "Giữ bản ngắn nhất", "Ngắn hơn bản cũ thì thay."),
  n("time", 2, 2, "Còn giờ?", "Còn giờ thì tìm tiếp.", "gate"),
  n("fork", 3, 2, "Chia cho mọi nhân", "Mỗi nhân CPU đi một hướng ngẫu nhiên riêng."),
  n("shrink", 3, 3, "Đặt đích ngắn hơn", "Rút tấm vải lại một chút, chấp nhận chồng tạm."),
  n("lift", 3, 4, "Nhấc mảnh chồng", "Lấy vài mảnh còn chồng ra rồi xếp lại."),
  n("weigh", 3, 5, "Phạt nặng dần", "Cặp nào chồng mãi thì trọng số tăng, buộc đổi chỗ.", "block", true),
  n("ilp", 2, 1, "Quy hoạch nguyên", "Chọn sơ đồ và số lớp, đúng bằng đơn hàng.", "block", true),
  n("tail", 3, 1, "Ghép đuôi", "Nối hai sơ đồ thành một, bớt vải ở hai đầu."),
  n("plans", 3, 0, "Ba phương án", "Xếp theo tổng mét vải, ít nhất đứng đầu."),
  n("out", 2, 0, "Xuất JSON", "Kiểm tra lại từ đầu rồi mới cho tải.", "data"),
];
const at = (id: string) => NODES.find((x) => x.id === id)!;
const deep = (id: string) => (at(id).kind === "gate" ? GATE_D : HALF_D);
const wide = (id: string) => HALF_W - (at(id).kind === "gate" ? 0.06 : 0);
const top = (id: string): Pt => [at(id).x, at(id).z - deep(id)], bottom = (id: string): Pt => [at(id).x, at(id).z + deep(id)];
const left = (id: string): Pt => [at(id).x - wide(id), at(id).z], right = (id: string): Pt => [at(id).x + wide(id), at(id).z];
const down = (a: string, b: string): Edge => ({ from: a, to: b, pts: at(b).z > at(a).z ? [bottom(a), top(b)] : [top(a), bottom(b)] });

export const EDGES: Edge[] = [
  down("data", "ratio"), down("ratio", "open"), down("open", "big"), down("big", "small"),
  { from: "data", to: "nfp", pts: [left("data"), [COLS[0], at("data").z], top("nfp")] }, { from: "nfp", to: "big", pts: [right("nfp"), left("big")] },
  { from: "small", to: "valid", pts: [right("small"), left("valid")] },
  { ...down("valid", "keep"), label: { text: "Có", at: [COLS[2] + 0.42, at("valid").z - 1.08] } }, down("keep", "time"),
  { from: "time", to: "fork", pts: [right("time"), left("fork")], label: { text: "Còn", at: [(COLS[2] + COLS[3]) / 2, at("time").z - 0.3] } },
  down("fork", "shrink"), down("shrink", "lift"), down("lift", "weigh"),
  { from: "weigh", to: "valid", pts: [left("weigh"), [COLS[2], at("weigh").z], bottom("valid")] },
  { ...down("time", "ilp"), label: { text: "Hết", at: [COLS[2] + 0.48, at("time").z - 1.08] } },
  { from: "ilp", to: "tail", pts: [right("ilp"), left("tail")] }, down("tail", "plans"), { from: "plans", to: "out", pts: [left("plans"), right("out")] },
];
/** Khối nào sáng, giữ bao nhiêu giây. Số sau cùng là bản sơ đồ trên tấm vải khi khối xong việc. */
export const TOUR: [id: string, hold: number][] = [
  ["data", 1.3], ["ratio", 1.8], ["open", 4.6], ["big", 3.4], ["small", 2.6], ["valid", 1.6], ["keep", 1.5], ["time", 0.9], ["fork", 1.8], ["shrink", 1.9], ["lift", 2], ["weigh", 2.2],
  ["valid", 1.3], ["keep", 1.7], ["time", 0.9], ["ilp", 2.4], ["tail", 1.9], ["plans", 1.8], ["out", 2.8],
];
TOUR.slice(1).forEach(([b], i) => { if (!EDGES.some((e) => e.from === TOUR[i][0] && e.to === b)) throw Error(`Thiếu đường nối ${TOUR[i][0]} > ${b}`); });
/** Khối phụ sáng cùng khối chính. */
export const MATE: Record<string, string> = { big: "nfp" };
