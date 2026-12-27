import "@fontsource-variable/archivo/wdth-italic.css";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "./styles/base.css";
import "./styles/stage.css";
import "./styles/slides.css";
import "./styles/read.css";
import { createNotes } from "./notes.ts";
import { createRead } from "./read.ts";
import { createStage } from "./stage.ts";
import { closeBoot } from "./ui.ts";

const app = document.getElementById("app")!;
const narrow = matchMedia("(max-width: 820px) and (orientation: portrait)");
let view: { dispose: () => void } | null = null, mode = "", forced = "";

/** Màn hình dọc thì đọc dạng cuộn, còn lại là sân khấu. Người xem đổi tay thì giữ lựa chọn đó. */
function open() {
  const want = forced || (narrow.matches ? "read" : "stage");
  if (want === mode) return;
  view?.dispose(); mode = want; if (want === "read") closeBoot();
  view = want === "read" ? createRead(app, () => { forced = "stage"; open(); }) : createStage(app, () => { forced = "read"; open(); });
}

if (new URLSearchParams(location.search).has("ghi-chu")) { closeBoot(); createNotes(app); }
else {
  // Chờ phông tối đa 2 giây để tiêu đề không đổi dáng giữa lúc đang trồi lên.
  const said = "SeamNest. Sơ đồ này tốn bao nhiêu vải ệ";
  const fonts = Promise.all([document.fonts.load('italic 800 40px "Archivo Variable"', said), ...[400, 500, 600, 700].map((w) => document.fonts.load(`${w} 40px "Be Vietnam Pro"`, said))]);
  Promise.race([fonts, new Promise((r) => setTimeout(r, 2000))]).catch(() => {}).then(() => { open(); narrow.addEventListener("change", () => { forced = ""; open(); }); });
}
