"""Kiểm tra bộ slide bằng trình duyệt thật.

python tools/check.py                  chạy mọi phần cùng lúc, mỗi phần dưới một phút
python tools/check.py dieu-huong hinh  chạy vài phần
Biến SLIDES là địa chỉ đang mở (mặc định http://localhost:5180, bản build: http://localhost:4180).
"""

import asyncio
import io
import json
import os
import re
import sys
import time
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
URL = os.environ.get("SLIDES", "http://localhost:5180")
IDS = re.findall(r'^    id: "([^"]+)", group', (HERE / "src/content.ts").read_text("utf-8"), re.M)
N = len(IDS)
AT = {x: i + 1 for i, x in enumerate(IDS)}
CLIP = {i: c.group(1) for i, part in zip(IDS, re.split(r'^    id: "', (HERE / "src/content.ts").read_text("utf-8"), flags=re.M)[1:]) if (c := re.search(r'clip: "([^"]+)"', part))}
PLAN = json.loads((HERE / "src/data/tyle.json").read_text("utf-8"))
NO_GL = "const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...r) { return /webgl/.test(k) ? null : g.call(this, k, ...r) }"
bad: list[str] = []
count = 0


def ok(name, cond, extra=""):
    global count
    count += 1
    if not cond:
        bad.append(f"{name} {extra}")
        print("  HỎNG", name, extra, flush=True)


class Tab:
    """Một cửa sổ riêng, gom lỗi JavaScript và mọi lời gọi ra ngoài máy."""

    def __init__(self, browser, **kw):
        self.browser, self.kw = browser, {"viewport": {"width": 1366, "height": 768}, "locale": "vi-VN", **kw}

    async def __aenter__(self):
        self.ctx = await self.browser.new_context(**self.kw)
        self.p = await self.ctx.new_page()
        self.p.set_default_timeout(8000)
        self.errors, self.away, self.lost = [], [], []
        self.p.on("pageerror", lambda e: self.errors.append(str(e)[:300]))
        self.p.on("console", lambda m: m.type == "error" and self.errors.append(m.text[:300]))
        self.p.on("request", lambda r: r.url.startswith(("http", "ws")) and URL.split("//")[1] not in r.url and self.away.append(r.url[:120]))
        self.p.on("response", lambda r: r.status >= 400 and self.lost.append(f"{r.status} {r.url[-60:]}"))
        return self

    async def __aexit__(self, *_):
        await self.ctx.close()

    async def open(self, n=1, wait=700, auto=False):
        """Mặc định mở ở chế độ tự tay (?tay) để bài không tự sang trang giữa lúc kiểm tra."""
        at = f"{URL}/{'' if auto else '?tay'}"
        await self.p.goto(f"{at}#slides/{n}" if n else at)
        await self.p.wait_for_selector(".slide.on, .rd")
        await self.p.wait_for_timeout(wait)

    async def now(self):
        return await self.p.evaluate("Number(document.querySelector('.slide.on')?.dataset.n)")

    async def reach(self, n):
        """Chờ tới trang n tối đa 2 giây, để máy đang bận không làm hỏng kết quả."""
        try:
            await self.p.wait_for_function("n => document.querySelector('.slide.on')?.dataset.n == n && document.title.startsWith(n + '. ')", arg=n, timeout=2000)
        except Exception:
            pass
        return await self.now() == n

    async def key(self, k, wait=320):
        await self.p.keyboard.press(k)
        await self.p.wait_for_timeout(wait)

    async def slide(self, value):
        """Kéo thanh của trang tới một giá trị."""
        await self.p.locator(".slide.on input[type=range]").evaluate("(i, v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })) }", value)

    def text(self, sel):
        return self.p.inner_text(f".slide.on {sel}")


async def dieu_huong(b):
    async with Tab(b) as t:
        p = t.p
        await t.open(0)
        ok("mở không có địa chỉ thì về trang 1", p.url.endswith("#slides/1") and await t.reach(1), p.url)
        for n in range(1, N + 1):
            ok(f"trang {n} đúng địa chỉ, tên thẻ, số trang", await t.reach(n) and p.url.endswith(f"#slides/{n}") and (await p.title()).startswith(f"{n}. ") and (await p.inner_text(".count")).startswith(f"{n:02d}"), p.url)
            live = await p.evaluate("[...document.querySelectorAll('.slide')].filter(s => !s.inert).length")
            ok(f"trang {n}: chỉ trang hiện tại nhận Tab", live == 1, str(live))
            ok(f"trang {n}: một nhóm đang chọn", await p.evaluate("document.querySelectorAll('.top nav [aria-current]').length") == 1)
            await t.key("ArrowRight", 60)
        ok("dừng ở trang cuối", await t.reach(N))
        await t.key("Home")
        ok("Home", await t.reach(1))
        await t.key("ArrowLeft")
        ok("dừng ở trang đầu", await t.reach(1))
        await t.key("End")
        ok("End", await t.reach(N))
        await p.go_back()
        ok("nút Back", await t.reach(1))
        await p.go_forward()
        ok("nút Forward", await t.reach(N))
        for h, want in (("#slides/99", N), ("#slides/-3", 1), ("#slides/abc", 1), ("#linh-tinh", 1), ("#slides/7", 7)):
            await p.evaluate("h => { location.hash = h }", h)
            await p.wait_for_timeout(300)
            ok(f"địa chỉ {h}", await t.reach(want), str(await t.now()))
        await p.reload()
        await p.wait_for_selector(".slide.on")
        ok("tải lại giữa bài", await t.reach(7))
        for k, want in (("PageDown", 8), ("PageUp", 7), ("Space", 8), ("Control+ArrowRight", 8)):
            await t.key(k)
            ok(f"phím {k}", await t.reach(want), str(await t.now()))
        links = p.locator(".top nav a")
        for i in range(await links.count()):
            await links.nth(i).click()
            await p.wait_for_timeout(330)
            ok(f"bấm nhóm {i + 1}", await p.evaluate("i => document.querySelectorAll('.top nav a')[i].getAttribute('aria-current') === 'true'", i))
        for _ in range(9):
            await p.keyboard.press("ArrowLeft")
            await p.wait_for_timeout(45)
        await p.wait_for_timeout(700)
        shown = await p.evaluate("[...document.querySelectorAll('.slide')].filter(s => s.style.visibility !== 'hidden').length")
        ok("bấm rất nhanh vẫn chỉ một trang hiện", shown == 1, str(shown))
        ok("không lỗi JavaScript khi chuyển trang", not t.errors, str(t.errors[:3]))
        ok("không gọi ra ngoài máy", not t.away, str(t.away[:3]))
        ok("không thiếu tệp nào", not t.lost, str(t.lost[:3]))


async def lop_phu(b):
    async with Tab(b) as t:
        p = t.p
        opened = lambda sel: p.locator(sel).evaluate("d => d.open")
        await t.open(5)
        await t.key("o")
        ok("O mở tổng quan", await opened(".overview"))
        ok("tổng quan đủ trang", await p.locator(".overview li").count() == N)
        await p.wait_for_timeout(500)
        ok("tổng quan đủ ảnh nhỏ", await p.evaluate("[...document.querySelectorAll('.overview img')].every(i => i.complete && i.naturalWidth > 0)"))
        ok("tổng quan đánh dấu trang hiện tại", await p.locator(".overview [aria-current=page]").get_attribute("href") == "#slides/5")
        ok("tiêu điểm nằm ở trang hiện tại", await p.evaluate("document.activeElement.getAttribute('href')") == "#slides/5")
        await t.key("ArrowRight", 80)
        await t.key("Enter", 500)
        ok("chọn trang trong tổng quan", await t.reach(6) and not await opened(".overview"), p.url)
        await t.key("o")
        await t.key("Escape")
        ok("Esc đóng tổng quan", not await opened(".overview"))
        ok("tiêu điểm về lại bài", await p.evaluate("document.activeElement.classList.contains('slides')"))
        await t.key("b")
        ok("B màn đen", await p.locator(".black").is_visible())
        await t.key("ArrowRight")
        ok("màn đen không chuyển trang", await t.reach(6))
        await t.key("Escape")
        ok("Esc tắt màn đen", not await p.locator(".black").is_visible())
        await t.key("?")
        ok("bảng phím tắt", await opened(".help"))
        await t.key("Escape")
        await p.mouse.move(600, 500)
        await p.wait_for_timeout(250)
        for name, want in (("Trang sau", 7), ("Trang trước", 6)):
            await p.get_by_role("button", name=name).click()
            ok(f"nút {name}", await t.reach(want))
        await p.locator("[data-do=overview]").click()
        ok("nút Tổng quan", await opened(".overview"))
        await t.key("Escape")
        await p.locator("[data-do=full]").click()
        await p.wait_for_timeout(500)
        ok("nút Toàn màn hình", await p.evaluate("!!document.fullscreenElement"))
        await t.key("f", 500)
        ok("F thoát toàn màn hình", not await p.evaluate("!!document.fullscreenElement"))
        small = await p.evaluate("[...document.querySelectorAll('.dock button')].filter(b => b.getBoundingClientRect().width < 44).length")
        ok("nút điều khiển đủ to", small == 0)
        async with p.expect_popup() as w:
            await p.keyboard.press("n")
        q = await w.value
        await q.wait_for_selector("h1")
        await q.wait_for_timeout(300)
        ok("cửa sổ ghi chú đúng trang", "Trang 6 /" in await q.inner_text(".n"))
        await q.locator(".next").click()
        ok("ghi chú điều khiển màn chiếu", await t.reach(7))
        ok("không lỗi JavaScript ở lớp phủ", not t.errors, str(t.errors[:3]))


async def hinh(b):
    """Hình của các trang lý thuyết và kỹ thuật phải chạy đúng bước, và số trên trang phải tính ra đúng từ dữ liệu."""
    async with Tab(b) as t:
        p = t.p
        await t.open(AT["co-so-ly-thuyet"], 2500)
        ok("lý thuyết: có đủ hai khung 3D", await p.locator(".slide.on canvas").count() == 2)
        steps = set()
        for _ in range(9):
            steps.add(await t.text(".th-no"))
            await p.wait_for_timeout(1000)
        ok("lý thuyết: sơ đồ tự chạy qua nhiều khối", len(steps) >= 3, str(steps))
        await t.key("k", 300)
        was = await t.text(".th-no")
        await p.wait_for_timeout(4200)
        ok("lý thuyết: phím K dừng sơ đồ", await t.text(".th-no") == was)
        await t.key("k", 300)
        await p.wait_for_timeout(4200)
        ok("lý thuyết: phím K chạy tiếp", await t.text(".th-no") != was)

        await t.open(AT["ba-con-so"], 1200)
        vi = lambda v: f"{v:.2f}".replace(".", ",")
        cells = [[float(x.replace(",", ".")) for x in await row.locator(".patch").all_text_contents()] for row in await p.locator(".slide.on .sc-row[data-r]").all()]
        ok("ba con số: đủ 11 tệp, 3 chế độ", len(cells) == 11 and all(len(c) == 3 for c in cells), str(cells)[:120])
        flat, rows = [v for c in cells for v in c], [sum(c) / 3 for c in cells]
        want = [sum(flat) / 33, sorted(rows)[-2], max(flat)]
        for i, v in enumerate(want):
            await t.key(str(i + 1), 2000)
            got = (await t.text(".steps .on b")).replace("%", "").strip()
            ok(f"ba con số: số {i + 1} tính ra đúng từ 33 ô", got == vi(v), f"{got} {v:.3f}")
        ems = await p.locator(".slide.on .sc-row[data-r] em").all_text_contents()
        ok("ba con số: cột trung bình đúng", ems == [vi(v) for v in rows], str(ems))
        ok("ba con số: không lỗi JavaScript", not t.errors, str(t.errors[:3]))


async def hinh_2(b):
    async with Tab(b) as t:
        p = t.p
        shot = lambda: p.locator(".slide.on canvas").first.screenshot()
        await t.open(AT["tach-chong"], 1500)
        was = b""
        for i in range(3):
            await t.key(str(i + 1), 1800)
            now = await shot()
            ok(f"tách chồng: bước {i + 1} đổi hình", now != was)
            was = now
        total = lambda: p.evaluate("Number(document.querySelector('.slide.on .ap-read .sum').textContent.replace(/[^0-9]/g, ''))")
        try:
            await p.wait_for_function("document.querySelector('.slide.on .ap-read .sum').textContent.replace(/[^0-9]/g, '') === '0'", timeout=14000)
        except Exception:
            pass
        ok("tách chồng: có lúc hết chồng hẳn", await total() == 0, str(await total()))

        await t.open(AT["chia-don"], 1200)
        ok("chia đơn: đủ 125 tỷ lệ", await p.locator(".slide.on .dot").count() == len(PLAN["rows"]) == 125)
        await t.key("2", 6200)
        done = [sum(r[i] * n for r, n in PLAN["use"]) for i in range(4)]
        ok("chia đơn: số lớp nhân tỷ lệ đúng bằng đơn hàng", done == PLAN["order"] and await p.locator(".slide.on .pl-order b").all_text_contents() == [str(v) for v in done], str(done))
        off = await p.evaluate("""() => { const s = document.querySelector('.slide.on .pl-dots').getBoundingClientRect(); return [...document.querySelectorAll('.slide.on .dot')].filter(d => { const r = d.getBoundingClientRect(); return r.left < s.left || r.right > s.right || r.top < s.top - 4 || r.bottom > s.bottom }).length }""")
        ok("chia đơn: mọi chấm nằm trong biểu đồ", off == 0, str(off))
        full = await p.evaluate("[...document.querySelectorAll('.slide.on .lane')].map(l => { const w = l.getBoundingClientRect().width; return [...l.children].reduce((a, c) => a + c.getBoundingClientRect().width, 0) / w })")
        ok("chia đơn: bốn thanh đầy vừa khít", all(abs(v - 1) < 0.01 for v in full), str(full))
        await t.key("3", 5200)
        ok("chia đơn: bước ghép đuôi không còn phần cũ đè lên", await p.evaluate("getComputedStyle(document.querySelector('.slide.on .pl-list')).opacity") == "0")

        await t.open(AT["nhieu-nhan"], 1200)
        for i, v in enumerate(("88,34%", "89,32%", "89,50%")):
            await t.key(str(i + 1), 2000)
            ok(f"nhiều nhân: bước {i + 1}", await t.text(".co-num b") == v, await t.text(".co-num b"))
        await t.key("p", 900)
        ok("P chạy lại hình, vẫn ở trang đó", await t.now() == AT["nhieu-nhan"])

        await t.open(AT["hanh-trinh"], 1000)
        await p.wait_for_timeout(18500)
        ok("hành trình: hiện đủ chín mốc", await p.evaluate("[...document.querySelectorAll('.slide.on .stop')].filter(s => getComputedStyle(s).opacity > .95).length") == 9)
        clash = await p.evaluate("""() => { const r = [...document.querySelectorAll('.slide.on .rd-map text')].map(e => [e.textContent, e.getBoundingClientRect()]); const k = document.querySelector('.stage').getBoundingClientRect().width / 1920; return r.flatMap(([a, p], i) => r.slice(i + 1).filter(([, q]) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 4 * k && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 16 * k).map(([b]) => a + ' đè ' + b)) }""")
        ok("hành trình: chữ không đè nhau", not clash, str(clash[:4]))
        ok("hình 2: không lỗi JavaScript", not t.errors, str(t.errors[:3]))


FILMS = list(CLIP)
clip_of = lambda x: json.loads((HERE / f"src/data/clips/{CLIP[x]}.json").read_text("utf-8"))

async def phim(b, names):
    """Video quay từ web thật: tự chạy, bước chạy theo video, tua, dừng, phóng to, tắt khi rời trang."""
    async with Tab(b) as t:
        p = t.p
        for x in names:
            clip = clip_of(x)
            await t.open(AT[x], 600)
            state = lambda: p.evaluate("(v => ({ t: v.currentTime, stop: v.paused, ready: v.readyState, mute: v.muted, long: v.duration }))(document.querySelector('.slide.on video'))")
            try:
                await p.wait_for_function("document.querySelector('.slide.on video').currentTime > 0.4", timeout=8000)
            except Exception:
                pass
            v = await state()
            ok(f"phim {x}: tự chạy, không tiếng", v["t"] > 0.4 and not v["stop"] and v["mute"], str(v))
            ok(f"phim {x}: đúng độ dài đã ghi", abs(v["long"] - clip["duration"]) < 0.3, f"{v['long']} {clip['duration']}")
            for i, m in enumerate(clip["marks"]):
                await t.key(str(i + 1), 500)
                v = await state()
                on = await p.evaluate("[...document.querySelectorAll('.slide.on .steps li')].findIndex(e => e.classList.contains('on'))")
                ok(f"phim {x}: phím {i + 1} tới đúng đoạn", on == i and m["at"] - 0.1 <= v["t"] < m["at"] + 2.5, f"{on} {v['t']} {m['at']}")
            ok(f"phim {x}: số bước khớp số đoạn", await p.locator(".slide.on .steps li").count() == len(clip["marks"]))
            await t.key("k", 200)
            ok(f"phim {x}: K dừng video", (await state())["stop"])
            await t.key("z", 1300)
            wide = await p.locator(".stage.wide").count()
            await t.key("Escape", 300)
            ok(f"phim {x}: Z phóng to, Esc thu lại, không rời trang", wide == 1 and await p.locator(".stage.wide").count() == 0 and await t.now() == AT[x])
            if clip["sound"]:
                await t.key("m", 150)
                ok(f"phim {x}: M bật tiếng", not (await state())["mute"])
            await p.evaluate("document.querySelector('.slide.on video').play()")
            await t.key("ArrowLeft", 500)
            ok(f"phim {x}: rời trang thì dừng và tắt tiếng", await p.evaluate("n => (v => v.paused && v.muted)(document.querySelector(`#trang-${n} video`))", AT[x]))
        ok("phim: không lỗi JavaScript", not t.errors, str(t.errors[:3]))
        ok("phim: không thiếu tệp", not t.lost, str(t.lost[:3]))

DIM = """[...document.querySelectorAll('.slide.on :is(.title, .title .ln > span, .kicker, .say, .credit, .sl, .steps, .ctl, .patch-logo, .th-now, .th-num, .th-cap, .sc, .sc-cap, .ap-gain, .co-num, .stop)')]
  .filter(e => e.getClientRects().length && (+getComputedStyle(e).opacity < 0.95 || /matrix\\(1, 0, 0, 1, 0, -?[1-9]/.test(getComputedStyle(e).transform))).map(e => e.className || e.tagName)"""


async def giam(b):
    async with Tab(b, reduced_motion="reduce") as t:
        await t.open(1, 900)
        for n in range(1, N + 1):
            await t.reach(n)
            await t.p.wait_for_timeout(700)
            dim = await t.p.evaluate(DIM)
            ok(f"giảm chuyển động: trang {n} hiện đủ", not dim, str(dim[:4]))
            await t.key("ArrowRight", 60)
        ok("giảm chuyển động: không lỗi JavaScript", not t.errors, str(t.errors[:3]))


async def khong_webgl(b):
    async with Tab(b) as t:
        await t.ctx.add_init_script(NO_GL)
        await t.open(1, 1500)
        ok("không WebGL: trang bìa vẫn có logo", await t.p.evaluate("[...document.querySelectorAll('.slide.on img, .top img')].some(i => i.naturalWidth > 0)"))
        for n in range(2, N + 1):
            await t.key("ArrowRight", 250)
        ok("không WebGL: vẫn đi hết bài", await t.reach(N))
        await t.open(AT["demo-thuat-toan"], 2500)
        box = await t.p.locator(".slide.on video").bounding_box()
        ok("không WebGL: video vẫn chạy trong khung phẳng", box["width"] > 500 and await t.p.evaluate("document.querySelector('.slide.on video').currentTime > 0.3"), str(box))
        ok("không WebGL: không lỗi JavaScript", not t.errors, str(t.errors[:3]))


FLOW = """() => {
  const k = document.querySelector('.stage').getBoundingClientRect().width / 1920, S = document.querySelector('.stage').getBoundingClientRect(), out = [];
  const box = e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { l: (r.left - S.left) / k, t: (r.top - S.top) / k, r: (r.right - S.left) / k, b: (r.bottom - S.top) / k } };
  const C = box(document.querySelector('.count')), M = box(document.querySelector('.top nav')), slide = document.querySelector('.slide.on'), seen = [];
  for (const e of slide.querySelectorAll('*')) {
    if (e.closest('svg, .sr, [hidden], canvas, .loop, .flat, .off, .pl-join, .pl-list, .pl-order, .pl-cap') || !e.getClientRects().length) continue;
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = box(e), what = e.textContent.trim().slice(0, 40);
    if (r.l < 0 || r.t < 0 || r.r > 1921 || r.b > 1081) out.push('ra ngoài khung: ' + what);
    const hit = q => r.l < q.r && r.r > q.l && r.t < q.b && r.b > q.t;
    if (hit(C)) out.push('đè số trang: ' + what);
    if (hit(M)) out.push('đè menu: ' + what);
    if (parseFloat(getComputedStyle(e).fontSize) < 17.5) out.push('chữ nhỏ: ' + what);
  }
  for (const e of slide.querySelectorAll('.kicker, .title, .say, .steps, .ctl, .credit, .th-now, .th-num, .th-cap, .th-play, .sc, .sc-cap, .ap-gain, .co-num')) {
    const g = document.createRange(); g.selectNodeContents(e.querySelector(':scope > [aria-hidden]') ?? e); const a = g.getBoundingClientRect(), c = e.getBoundingClientRect(), r = { left: Math.max(a.left, c.left), right: Math.min(a.right, c.right), top: Math.max(a.top, c.top), bottom: Math.min(a.bottom, c.bottom) }; for (const [q, name] of seen) if (r.left < q.right - 2 && r.right > q.left + 2 && r.top < q.bottom - 2 && r.bottom > q.top + 2) out.push(`${e.className} đè ${name}`);
    seen.push([r, e.className]);
  }
  return out;
}"""


async def bo_cuc(b, pages, w, h):
    async with Tab(b, viewport={"width": w, "height": h}) as t:
        for n in pages:
            await t.open(n, 3000)
            out = await t.p.evaluate(FLOW)
            if out:  # máy bận thì chữ có thể còn đang trượt vào, chờ thêm rồi đo lại
                await t.p.wait_for_timeout(1800)
                out = await t.p.evaluate(FLOW)
            ok(f"bố cục trang {n} cỡ {w}×{h}", not out, "; ".join(out[:5]))
            if n == 1:  # chữ menu trắng phải nằm trọn trên vải denim
                box = await t.p.locator(".top nav a").first.bounding_box()
                r, g, _ = Image.open(io.BytesIO(await t.p.screenshot())).convert("RGB").getpixel((int(box["x"]) - 6, int(box["y"] + box["height"] / 2)))
                ok(f"trang 1 cỡ {w}×{h}: menu nằm trọn trên vải denim", r < 150 and g < 170, f"{r} {g}")
            # Vùng hình bên phải phải có nét thật, không chỉ là nền trơn.
            im = Image.open(io.BytesIO(await t.p.screenshot(clip={"x": w * 0.45, "y": h * 0.15, "width": w * 0.5, "height": h * 0.6}))).convert("L")
            dark, light = im.getextrema()
            share = sum(im.point(lambda v: 255 * (abs(v - im.getpixel((0, im.height - 1))) > 60)).histogram()[255:]) / (im.width * im.height)
            ok(f"trang {n} cỡ {w}×{h} có hình", light - dark > 90 and share > 0.004, f"{dark} {light} {share:.4f}")
        ok(f"không thiếu tệp nào ở trang {pages[0]} tới {pages[-1]} cỡ {w}", not t.lost, str(t.lost[:3]))


async def doc_doc(b):
    async with Tab(b, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2) as t:
        p = t.p
        await t.open(9, 1000)
        ok("màn dọc: vào chế độ đọc", await p.locator(".mode-read").count() == 1)
        ok("màn dọc: đủ trang", await p.locator("section.rd").count() == N)
        top = await p.evaluate("document.querySelector('#doc-9').getBoundingClientRect().top")
        ok("màn dọc: mở đúng trang 9", -5 < top < 140, str(top))
        wide = await p.evaluate("document.documentElement.scrollWidth")
        ok("màn dọc: không cuộn ngang", wide <= 390, str(wide))
        out = await p.evaluate("[...document.querySelectorAll('.rd h2, .rd p, .rd li')].filter(e => e.getClientRects().length && (e.getBoundingClientRect().right > 391 || e.getBoundingClientRect().left < 0)).map(e => e.textContent.slice(0, 40))")
        ok("màn dọc: chữ nằm trong khung", not out, str(out[:3]))
        ok("màn dọc: đủ video, có nút điều khiển", await p.locator(".rd video[controls]").count() == len(FILMS))
        tiny = await p.evaluate("[...document.querySelectorAll('button, .rd-top a, #rd-menu a, summary, .rd-steps a')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43).map(e => e.textContent.trim().slice(0, 30))")
        ok("màn dọc: chỗ bấm đủ to", not tiny, str(tiny[:4]))
        await p.locator(".rd-toc").click()
        await p.locator("#rd-menu a").nth(3).click()
        await p.wait_for_timeout(2200)
        ok("màn dọc: mục lục tới trang 4", p.url.endswith("#slides/4"), p.url)
        top = await p.evaluate("document.querySelector('#doc-4').getBoundingClientRect().top")
        ok("màn dọc: trang 4 nằm ngay dưới đầu trang", 40 < top < 80, str(top))
        ok("màn dọc: cùng con số với sân khấu", "89,50" in await p.inner_text("#doc-4"))
        await p.evaluate("document.querySelector('#doc-7').scrollIntoView()")
        await p.wait_for_timeout(1300)
        ok("màn dọc: cuộn thì địa chỉ đổi theo", p.url.endswith("#slides/7"), p.url)
        await p.locator(".rd-top .rd-stage").click()
        await p.wait_for_timeout(900)
        ok("màn dọc: mở sân khấu đúng trang", await t.reach(7))
        c = await t.ctx.new_cdp_session(p)
        for kind, x in (("touchStart", 300), ("touchMove", 200), ("touchMove", 90)):
            await c.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": 420}]})
        await c.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        ok("vuốt sang trái thì sang trang sau", await t.reach(8), str(await t.now()))
        ok("màn dọc: không lỗi JavaScript", not t.errors, str(t.errors[:3]))


# Vật 3D của từng trang. Trang không có tên ở đây thì khung 3D phải trống.
ORDER = ("spools", "laptop", "phone")
USES = {"bia": "laptop phone", "nhieu-nhan": "spools", "demo-app": "phone", **{x: "laptop" for x in FILMS if x != "demo-app"}}
WATCH = """() => { const c = document.querySelector('canvas.world'); window.__seen = [c.dataset.on ?? '']; new MutationObserver(() => window.__seen.push(c.dataset.on)).observe(c, { attributes: true, attributeFilter: ['data-on'] }) }"""

async def chong_lop(b, moves, name):
    """Đi tới, đi lùi, nhảy cóc: vật của trang trước phải rời hẳn, và không bao giờ đứng chung với vật của trang sau."""
    async with Tab(b) as t:
        p = t.p
        await t.open(moves[0], 2600)
        await p.evaluate(WATCH)
        was = set(USES.get(IDS[moves[0] - 1], "").split())
        for n in moves[1:]:
            await p.evaluate("n => { window.__seen.length = 0; location.hash = 'slides/' + n }", n)
            want = set(USES.get(IDS[n - 1], "").split())
            try:
                await p.wait_for_function("w => (document.querySelector('canvas.world').dataset.on ?? '') === w", arg=" ".join(x for x in ORDER if x in want), timeout=6000)
            except Exception:
                pass
            await p.wait_for_timeout(350)
            got = set((await p.evaluate("document.querySelector('canvas.world').dataset.on ?? ''")).split())
            ok(f"{name}: tới trang {n} chỉ còn vật của trang đó", got == want, f"còn {got}, cần {want}")
            mixed = [x for x in await p.evaluate("window.__seen") if not (set(x.split()) <= was or set(x.split()) <= want)]
            ok(f"{name}: sang trang {n} vật cũ và vật mới không đứng chung", not mixed, str(mixed[:3]))
            was = want
        # Bấm thật nhanh rồi dừng: vẫn phải sạch.
        for _ in range(4):
            await p.keyboard.press("ArrowLeft")
            await p.wait_for_timeout(120)
        await p.wait_for_timeout(2600)
        n = await t.now()
        got = set((await p.evaluate("document.querySelector('canvas.world').dataset.on ?? ''")).split())
        ok(f"{name}: bấm nhanh rồi dừng ở trang {n} vẫn sạch", got == set(USES.get(IDS[n - 1], "").split()), str(got))
        ok(f"{name}: không lỗi JavaScript", not t.errors, str(t.errors[:3]))

async def tu_chay(b, pages):
    """Mỗi trang phải tự sang trang sau khi hình đã chạy hết một lượt."""
    async with Tab(b) as t:
        for n in pages:
            await t.p.goto("about:blank")
            await t.open(n, 300, auto=True)
            least = clip_of(IDS[n - 1])["duration"] / 1.25 - 2 if IDS[n - 1] in FILMS else 6
            t0 = time.time()
            try:
                await t.p.wait_for_function("n => document.querySelector('.slide.on').dataset.n == n + 1", arg=n, timeout=75000)
            except Exception:
                pass
            took = time.time() - t0
            print(f"  trang {n}: {took:.1f} giây", flush=True)
            ok(f"tự chạy: trang {n} sang trang sau, sau khi hình đã xong", await t.now() == n + 1 and took > least, f"{await t.now()} sau {took:.0f} giây")
        ok(f"tự chạy {list(pages)}: không lỗi JavaScript", not t.errors, str(t.errors[:3]))

async def tu_chay_nut(b):
    async with Tab(b) as t:
        p = t.p
        on = lambda: p.evaluate("[...document.querySelectorAll('.auto')].map(b => b.getAttribute('aria-pressed')).join()")
        await t.open(N, 300, auto=True)
        ok("tự chạy: mở ra là đang bật", await on() == "true,true", await on())
        await p.wait_for_timeout(1500)
        ok("tự chạy: trang cuối thì dừng lại ở đó", await t.now() == N)
        await t.open(AT["ba-con-so"], 300, auto=True)
        await t.key("a")
        ok("tự chạy: phím A tắt", await on() == "false,false")
        await p.wait_for_timeout(18500)
        ok("tự chạy: đã tắt thì không tự sang trang", await t.now() == AT["ba-con-so"])
        await p.reload()
        await p.wait_for_selector(".slide.on")
        await p.wait_for_timeout(500)
        ok("tự chạy: tải lại vẫn nhớ là đang tắt", await on() == "false,false")
        await p.mouse.move(600, 500)
        await p.locator(".foot .auto").click()
        ok("tự chạy: nút ở chân trang bật lại", await on() == "true,true")
        await t.key("o")
        await p.wait_for_timeout(18500)
        ok("tự chạy: đang mở tổng quan thì đứng yên", await t.now() == AT["ba-con-so"])
        await t.key("Escape")
        ok("tự chạy: đóng tổng quan thì đi tiếp", await p.wait_for_function("n => document.querySelector('.slide.on').dataset.n == n", arg=AT["ba-con-so"] + 1, timeout=24000) is not None)

half = (N + 1) // 2
PARTS = {
    "dieu-huong": [dieu_huong],
    "lop-phu": [lop_phu],
    "hinh": [hinh, hinh_2],
    "phim": [lambda b: phim(b, FILMS[::2]), lambda b: phim(b, FILMS[1::2])],
    "giam": [giam, khong_webgl],
    "doc": [doc_doc],
    "chong-lop": [lambda b: chong_lop(b, list(range(1, N + 1)), "đi tới"), lambda b: chong_lop(b, list(range(N, 0, -1)) + [N], "đi lùi"), lambda b: chong_lop(b, [1, 7, 1, 12, 2, 11, 7, 8, 11, 8, 3, 1, 4, 11, 1, 10, 7, 5, 9, 7], "nhảy cóc")],
    "tu-chay": [tu_chay_nut, *[(lambda pages: lambda b: tu_chay(b, pages))(x) for x in [*([AT[i] for i in g] for g in (["bia", "tach-chong"], ["co-so-ly-thuyet"], ["hanh-trinh", "ba-con-so"], ["chia-don", "nhieu-nhan"])), *([AT[f]] for f in FILMS)]]],
    "bo-cuc": [lambda b: bo_cuc(b, range(1, half + 1), 1366, 768), lambda b: bo_cuc(b, range(half + 1, N + 1), 1366, 768), lambda b: bo_cuc(b, range(1, half + 1), 1920, 1080), lambda b: bo_cuc(b, range(half + 1, N + 1), 1920, 1080)],
}


async def main():
    start = time.time()
    jobs = [f for k in (sys.argv[1:] or PARTS) for f in PARTS[k]]
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--enable-gpu", f"--use-angle={'metal' if sys.platform == 'darwin' else 'd3d11'}", "--ignore-gpu-blocklist"])
        gate = asyncio.Semaphore(int(os.environ.get("CUNG_LUC", "3")))  # mở nhiều cửa sổ 3D cùng lúc thì hình chạy chậm, kết quả sai

        async def run(f):
            async with gate:
                try:
                    await f(b)
                except Exception as e:
                    ok("chạy hết phần kiểm tra", False, repr(e)[:400])

        await asyncio.gather(*(run(f) for f in jobs))
        await b.close()
    print(f"{count - len(bad)}/{count} mục đạt, {time.time() - start:.0f} giây")
    sys.exit(bool(bad))


asyncio.run(main())
