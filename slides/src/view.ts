import type { Slide } from "./content.ts";
import type { PropName } from "./studio/index.ts";

/** done: gọi khi hình của trang đã chạy hết một lượt, để bài tự sang trang sau. */
export type How = { first: boolean; back: boolean; done: () => void };

/** Một trang đã dựng. Khung bài gọi enter khi tới và leave khi rời đi. */
export type View = {
  el: HTMLElement;
  /** Những vật 3D trang này dùng. Vật nào không có tên ở đây thì khung bài cất đi trước khi vào trang. */
  uses?: PropName[];
  /** Thêm chuyển động vào dòng thời gian, khung bài sẽ hủy nó nếu người xem bỏ đi giữa chừng. */
  enter: (tl: gsap.core.Timeline, how: How) => void;
  leave?: () => void;
  /** Vẽ thử các lớp 3D của trang lúc mở bài, để lần đầu vào trang không bị khựng. */
  warm?: () => Promise<void>;
  /** Trang kế tiếp tải trước video của mình, để sang trang là chạy ngay. */
  prime?: () => void;
  /** Phím riêng của trang. Trả về true khi đã dùng phím đó. */
  key?: (key: string) => boolean;
  /** Người xem đang giữ trang này lại, ví dụ đã dừng video. Khi đó bài không tự sang trang. */
  held?: () => boolean;
};
export type Build = (slide: Slide) => View;
