/**
 * Toàn bộ nội dung của bài trình bày nằm ở tệp này.
 * Số trang, menu, mục lục, địa chỉ và thanh tiến độ đều tính ra từ danh sách SLIDES.
 */
import apartRun from "./data/tach.json";
import clothRun from "./data/vai.json";
import { vn } from "./ui.ts";

/** Hai số này đọc từ lượt chạy đã ghi lại, nên tạo lại dữ liệu thì lời ghi chú vẫn khớp với hình. */
const EFF = [clothRun.frames[0], clothRun.frames[clothRun.frames.length - 1]].map((f) => vn(f.eff, 2));
const LONG = [apartRun.frames[0], apartRun.frames[apartRun.frames.length - 1]].map((f) => vn(f[0] as number, 0));

export type Step = { name: string; text?: string };
export type Kind = "cover" | "theory" | "road" | "score" | "apart" | "plan" | "cores" | "film" | "end";
export type Slide = {
  id: string;
  group: string;
  kind: Kind;
  /** Dòng nhỏ trên tiêu đề. */
  kicker?: string;
  /** Hai dòng, cách nhau bằng dấu xuống dòng. Dòng sau được tô màu nhấn. */
  title: string;
  say?: string;
  steps?: Step[];
  /** Tên video trong public/media và mốc thời gian trong src/data/clips. */
  clip?: string;
  device?: "laptop" | "phone";
  ground: "white" | "mist" | "night" | "denim";
  /** Thời lượng dự kiến, dùng cho đồng hồ ghi chú và khi tự chạy. */
  seconds: number;
  notes: string[];
  source: string;
};

export const DECK = {
  name: "SeamNest",
  short: "SeamNest",
  team: "Đội ShipCODE",
  event: "Vòng Chung kết IT Hackathon 2026",
  topic: "Giác sơ đồ và lập kế hoạch cắt",
};

export const SLIDES: Slide[] = [
  {
    id: "bia", group: "Mở đầu", kind: "cover", title: "Seam\nNest", say: "Giác sơ đồ và lập kế hoạch cắt.\nXếp khít hơn, tốn ít vải hơn.", ground: "white", seconds: 12,
    notes: ["Chào ban giám khảo, giới thiệu đội ShipCODE và SeamNest.", "Đề cho bộ rập, khổ vải và đơn hàng. Phần mềm phải xếp các chi tiết sao cho cả đơn tốn ít mét vải nhất, và không được sai một chi tiết nào.", "Máy tính bên phải đang chiếu web thật, điện thoại là app cho tổ cắt."],
    source: "README.md; đề thi ngày 26/12/2026",
  },
  {
    id: "co-so-ly-thuyet", group: "Cơ sở lý thuyết", kind: "theory", title: "Cơ sở lý thuyết", ground: "mist", seconds: 42,
    notes: ["Sơ đồ khối tự chạy. Khối nào sáng thì tấm vải bên phải làm đúng việc đó.", `Các sơ đồ trên tấm vải là bản có thật, ghi lại từ bộ giải C++ của nhóm chạy một nhân với tệp Z80252, 8 bộ: từ ${EFF[0]}% lên ${EFF[1]}%. Lúc rút ngắn và nhấc mảnh, chuyển động giữa hai bản được vẽ minh họa.`, "Ba ý chính: tra bảng vùng cấm để biết hai mảnh chồng nhau sâu bao nhiêu, cho chồng tạm rồi phạt nặng dần để tách, và quy hoạch nguyên để chia đơn hàng.", "Ý tưởng tìm kiếm có trọng số từng cặp là của Umetani và cộng sự, và Sparrow (arXiv 2509.13329). Nhóm tự viết mã."],
    source: "algorithms/tv3_nghia/README.md; vết của một lượt chạy thật trên tệp Z80252, 1 nhân, hạt giống 3",
  },
  {
    id: "hanh-trinh", group: "Kết quả", kind: "road", kicker: "Quá trình phát triển", title: "Từ 80,77%\nlên 89,50%", ground: "white", seconds: 12,
    notes: ["Đường chỉ khâu qua từng mốc nhóm đã đo. Sáu mốc đầu là một sơ đồ 8 bộ, một nhân, 20 giây. Mốc thứ bảy dùng bốn nhân, 60 giây.", "Từ chỗ đứt chỉ trở đi, cách đo đổi sang cả đơn hàng, chạy qua web trên Modal. Vì vậy hai đoạn không trừ thẳng cho nhau được, chỉ để thấy hướng đi.", "Đoạn đầu tăng nhờ thuật toán. Đoạn sau phần lớn nhờ nhiều nhân và nhiều thời gian hơn, cộng với cách chia đơn hàng mới."],
    source: "docs/DIEM.md; algorithms/tv3_nghia/README.md; số đo của từng bản mã trong tools/modal/ket-qua",
  },
  {
    id: "ba-con-so", group: "Kết quả", kind: "score", kicker: "Điểm hiện tại", title: "Ba con số", ground: "mist", seconds: 18,
    steps: [{ name: "Trung bình 11 tệp × 3 chế độ" }, { name: "Z80252, trung bình 3 chế độ" }, { name: "Cao nhất: dev3-105-pcs" }],
    notes: ["89,50% là trung bình cộng của 33 ô, để trống giới hạn, chạy web trên Modal, 570 giây mỗi chế độ. Cả 33 ô hợp lệ và đủ 3 phương án.", "92,46% là trung bình ba chế độ của Z80252, tệp cao nhất trong mười tệp có bốn cỡ.", "95,15% là tệp dev3-105-pcs, điểm cao nhất hiện tại. Đơn này chỉ có một cỡ, và cả ba chế độ đều ra 95,15%.", "Khó nhất là 9968 khi tất cả 1 chiều, 78,79%: ống quần một đầu to một đầu nhỏ, không được quay thì khó khít."],
    source: "docs/DIEM.md; tools/modal/ket-qua/diem-hien-tai.csv",
  },
  {
    id: "tach-chong", group: "Kỹ thuật", kind: "apart", kicker: "Kỹ thuật 1: giác một sơ đồ", title: "Cho chồng\nrồi tách", ground: "white", seconds: 23,
    steps: [{ name: "Bảng vùng cấm", text: "Tra một lần là biết chồng sâu bao nhiêu" }, { name: "Mảnh lớn trước, chồng tạm", text: "Thân áo quần chiếm 70 đến 86% diện tích" }, { name: "Phạt nặng dần, rút ngắn tiếp", text: "Cặp nào chồng mãi thì phải đổi chỗ" }],
    notes: ["Vùng cấm của hai mảnh, tiếng Anh là no-fit polygon: tâm mảnh B nằm trong vùng này thì B đè lên A. Tính sẵn cho mọi cặp, nên mỗi lần hỏi chỉ là một phép tra.", `Hình bên phải là chuyển động thật của 32 mảnh lớn trong tệp Z80252, ghi lại từ bộ giải. Tấm vải ngắn dần từ ${LONG[0]} xuống ${LONG[1]} mm, mỗi lần đều tách tới khi hết chồng.`, "Đo một nhân 20 giây: đặt từng mảnh 82,43%, ép liên tục 84,31%, xếp cột 85,16%, mảnh lớn trước 85,86%."],
    source: "engine/apart.hpp, engine/nfp.hpp trong algorithms/tv3_nghia; vết chạy thật; docs và ket-qua của các bản mã",
  },
  {
    id: "chia-don", group: "Kỹ thuật", kind: "plan", kicker: "Kỹ thuật 2: kế hoạch cắt", title: "Chia đơn hàng\ncho khít", ground: "mist", seconds: 22,
    steps: [{ name: "Thử nhiều tỷ lệ cỡ", text: "Mỗi chấm là một sơ đồ đã giác" }, { name: "Quy hoạch nguyên chọn", text: "Ít vải nhất, đúng bằng đơn hàng" }, { name: "Ghép đuôi", text: "Hai sơ đồ nối lại, bớt vải ở đầu và cuối" }],
    notes: ["Tệp 44720, chế độ tự do: 125 tỷ lệ cỡ, mỗi tỷ lệ giác thử 10 giây, tốt nhất của hai lượt. Có tỷ lệ chỉ được 64%, có tỷ lệ được 90,8%.", "HiGHS trong SciPy chọn 4 sơ đồ và số lớp của từng sơ đồ, cộng lại đúng 160, 160, 125, 85 sản phẩm, đạt 89,73% cho cả đơn.", "Khi chạy thật, mô hình LightGBM của nhóm đoán tỷ lệ nào nên giác trước. Mô hình giúp chọn thứ tự thử, chạy đủ giờ thì không làm điểm cao hơn.", "Ghép đuôi đo trên chín ô: từ 88,08% lên 88,28%, cả chín ô đều tăng."],
    source: "số đo 125 tỷ lệ trên Modal ngày 26/12; algorithms/tv3_nghia/plan.py và README.md",
  },
  {
    id: "nhieu-nhan", group: "Kỹ thuật", kind: "cores", kicker: "Kỹ thuật 3: chạy song song", title: "96 nhân\ncùng tìm", ground: "night", seconds: 12,
    steps: [{ name: "8 nhân, 190 giây" }, { name: "32 nhân, 570 giây", text: "Thêm sơ đồ nhỏ và ghép đuôi" }, { name: "96 nhân, 570 giây" }],
    notes: ["Mỗi cuộn chỉ là một nhân CPU. Mỗi nhân tìm theo một hạt giống riêng, bản ngắn nhất được giữ, nhân nào kém nhất thì làm tiếp từ bản tốt nhất.", "Một sơ đồ gần như không nhanh thêm khi quá 8 tiến trình, nên phần còn lại giác nhiều sơ đồ cạnh nhau.", "Nói thẳng: từ 32 lên 96 nhân chỉ thêm 0,18 điểm. Chế độ tất cả 1 chiều chỉ thêm 0,02 điểm nên vẫn dùng 32 nhân."],
    source: "docs/DIEM.md, mục Các mốc; tools/modal/README.md",
  },
  {
    id: "demo-thuat-toan", group: "Demo", kind: "film", kicker: "Demo 1: thuật toán", title: "Một lần bấm,\nba chế độ", clip: "thuat-toan", device: "laptop", ground: "white", seconds: 32,
    steps: [{ name: "Nhập tệp đề", text: "dev3-105-pcs, 105 sản phẩm" }, { name: "Sơ đồ ngắn dần", text: "Bản tốt hơn hiện ngay, tua nhanh 30 lần" }, { name: "Đủ ba phương án", text: "Mọi bản đều qua bộ kiểm tra" }],
    notes: ["Quay từ web thật chạy trên Modal, 190 giây cho cả ba chế độ, ra 95,15% ở cả ba. Đoạn máy đang giác được tua nhanh.", "Chọn Cả 3 chế độ thì ba lượt chạy cùng lúc. Mỗi khi có bản ngắn hơn, màn hình đổi ngay.", "Nút Xuất JSON chỉ mở khi sơ đồ hợp lệ."],
    source: "Video quay từ web SeamNest trên Modal, 60 hình mỗi giây, ngày 27/12/2026",
  },
  {
    id: "demo-3d", group: "Demo", kind: "film", kicker: "Demo 2: cắt 3D", title: "Xem trước\nbàn cắt", clip: "cat-3d", device: "laptop", ground: "night", seconds: 33,
    steps: [{ name: "Trải lớp" }, { name: "Cắt theo sơ đồ" }, { name: "Ghép thành sản phẩm" }],
    notes: ["Dựng từ đúng phương án đã giác của đơn 44720 (4 cỡ, 530 sản phẩm), không phải hoạt hình làm sẵn.", "Kéo nhẹ thì sản phẩm bung ra, mỗi chi tiết nối về đúng chỗ nó đã được cắt."],
    source: "Video quay từ trang Cắt 3D của web SeamNest, 60 hình mỗi giây, ngày 27/12/2026",
  },
  {
    id: "demo-chuc-nang", group: "Demo", kind: "film", kicker: "Demo 3: chức năng", title: "Người dùng\nlàm chủ", clip: "chuc-nang", device: "laptop", ground: "mist", seconds: 32,
    steps: [{ name: "Chỉnh tay", text: "Đè lên mảnh khác thì báo đỏ ngay" }, { name: "Đơn đổi giữa chừng", text: "Bàn đã cắt giữ nguyên" }, { name: "Tối ưu đường dao", text: "Quãng chạy rỗng giảm 25,3%" }, { name: "Báo cáo và xuất JSON" }],
    notes: ["Đơn 530 lên 590 sản phẩm: 200 sản phẩm đã cắt được giữ, phần mềm đưa ba cách làm tiếp để chọn.", "Đường dao: chạy rỗng từ 15,69 m còn 11,71 m trên sơ đồ 1 của đơn 44720.", "Khóa 25% số mảnh rồi giác lại 8 giây: sơ đồ chỉ lệch +0,02 điểm so với trước khi khóa. Bản cũ xếp lại từ đầu thì mất 8,88 điểm."],
    source: "Video quay từ web SeamNest, 60 hình mỗi giây; số đo khóa mảnh trong algorithms/tv3_nghia/README.md",
  },
  {
    id: "demo-app", group: "Demo", kind: "film", kicker: "Demo 4: app tổ cắt", title: "Phiếu cắt\ntrên điện thoại", clip: "app", device: "phone", ground: "denim", seconds: 27,
    steps: [{ name: "Nhận phiếu", text: "Quét mã QR là mở" }, { name: "Báo đã cắt", text: "Web thấy tiến độ ngay" }, { name: "Xem sơ đồ và cắt 3D" }, { name: "Cắt bù mảnh lỗi", text: "Chạm vào mảnh hỏng là có sơ đồ bù" }],
    notes: ["Kế hoạch đã duyệt gửi xuống xưởng bằng một mã QR.", "Tổ cắt báo từng bàn đã cắt, xem sơ đồ và số lớp. Gặp lỗi vải thì chạm vào mảnh hỏng, phần mềm lập ngay sơ đồ cắt bù."],
    source: "Quay màn hình iPhone thật chạy app SeamNest trong Expo Go, ngày 27/12/2026",
  },
  {
    id: "ket", group: "Kết", kind: "end", title: "Cảm ơn\nban giám khảo", say: "33 trên 33 ô hợp lệ, trung bình 89,50%.", ground: "denim", seconds: 10,
    notes: ["Nhắc lại ba con số: 89,50%, 92,46%, 95,15%. Rồi mời ban giám khảo đặt câu hỏi."],
    source: "docs/DIEM.md",
  },
];

export const GROUPS = [...new Set(SLIDES.map((s) => s.group))];
export const flat = (title: string) => title.replace("Seam\nNest", "SeamNest").replaceAll("\n", " ");
export const numberOf = (id: string) => SLIDES.findIndex((s) => s.id === id) + 1;
export const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Các mốc hiệu suất. Mốc nào đổi điều kiện đo thì bắt đầu một đoạn mới. */
export type Mark = { name: string; value: number; how: string };
export const ROAD: { how: string; marks: Mark[] }[] = [
  { how: "Một sơ đồ 8 bộ, 1 nhân, 20 giây", marks: [
    { name: "Bản đầu tiên", value: 80.77, how: "" }, { name: "Đặt từng mảnh", value: 82.43, how: "" }, { name: "Ép liên tục", value: 84.31, how: "" },
    { name: "Thân thành cột", value: 85.16, how: "" }, { name: "Mảnh lớn trước", value: 85.86, how: "" }, { name: "4 nhân, 60 giây", value: 87.03, how: "" },
  ] },
  { how: "Cả đơn hàng, web trên Modal", marks: [
    { name: "8 nhân, 190 giây", value: 88.34, how: "" }, { name: "32 nhân, ghép đuôi", value: 89.32, how: "" }, { name: "96 nhân", value: 89.5, how: "" },
  ] },
];

/** Bảng điểm của docs/DIEM.md: tất cả 1 chiều, mỗi bộ 1 chiều, tự do. */
export const SCORES: [string, number, number, number][] = [
  ["228", 82.16, 86.16, 87.96], ["232161", 87.44, 88.97, 89.98], ["282626", 89.69, 91.2, 91.71], ["44720", 90.44, 90.55, 91.73], ["54304", 89.01, 90.06, 90.87], ["9968", 78.79, 86.57, 86.59],
  ["IN51", 87.84, 91.29, 91.12], ["PPJ-QJM-002", 88.08, 89.98, 90.57], ["V3207-BLUE", 85.57, 87.77, 88.61], ["Z80252", 91.85, 92.67, 92.86], ["dev3-105-pcs", 95.15, 95.15, 95.15],
];
export const MODES = ["Tất cả 1 chiều", "Mỗi bộ 1 chiều", "Tự do"];
