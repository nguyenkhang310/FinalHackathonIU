"""The web in a real browser: open, nest, edit by hand, nest again, export.

    .venv/bin/python tests/browser.py              every part
    .venv/bin/python tests/browser.py odd phone    only these parts

Uses the installed Google Chrome, or the Chromium of Playwright when there is none.
"""

import json
import math
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import contextmanager, suppress
from pathlib import Path

from playwright.sync_api import Error, expect, sync_playwright

sys.path.insert(0, str(Path(__file__).parents[1]))
from core.check import validate  # noqa: E402
from core.data import load  # noqa: E402
from tests import cloth_scene as scene  # noqa: E402
from tests.test_api import DATA  # noqa: E402
from tests.test_replanning import DATA as ORDER  # noqa: E402

MODES = {
    "one_way": "Tất cả 1 chiều",
    "kit_one_way": "Mỗi bộ 1 chiều",
    "free": "Tự do",
}
SOLVE = 40_000
SOLID = ".cut[data-name=A]"  # its centre is always inside the piece
LIMITS, MARGIN = {"max_layers": 4}, {"gap": 3}
APART = "Khoảng cách giữa các mảnh"


@contextmanager
def server(folder):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = dict(
        os.environ, SHIPCODE_JOBS=folder + "/jobs", SHIPCODE_TICKETS=folder + "/tickets"
    )
    command = [sys.executable, "-m", "uvicorn", "core.api:app", "--port", str(port)]
    process = subprocess.Popen([*command, "--log-level", "warning"], env=env)
    url = f"http://127.0.0.1:{port}"
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(url + "/api/health").close()
                break
            except OSError:
                time.sleep(0.1)
        yield url
    finally:
        process.terminate()
        process.wait(10)


CHROME = True


def start(playwright):
    global CHROME
    try:
        return playwright.chromium.launch(channel="chrome")
    except Error:
        CHROME = False
        return playwright.chromium.launch()


@contextmanager
def visit(browser, url, **options):
    options = {"viewport": {"width": 1366, "height": 768}, **options}
    context = browser.new_context(**options)
    page = context.new_page()
    page.set_default_timeout(10_000)
    trouble = []
    page.on("pageerror", lambda e: trouble.append(str(e)))
    page.goto(url)
    expect(page.get_by_text("Kéo tệp JSON vào đây")).to_be_visible()
    page.on("dialog", lambda d: d.accept())
    yield page
    assert not trouble, trouble
    context.close()


def put(page, data, name="thu.json"):
    text = data if isinstance(data, str) else json.dumps(data)
    file = {"name": name, "mimeType": "application/json", "buffer": text.encode()}
    page.get_by_label("Nhập mẫu cắt").set_input_files(file)


def fits(page):
    wide, seen = page.evaluate("[document.documentElement.scrollWidth, innerWidth]")
    assert wide <= seen, f"Trang rộng {wide} px trên màn hình {seen} px"


def kind(page, name):
    page.get_by_label("Cần tính").select_option(label=name)


def menu(page, name):
    page.get_by_role("navigation").get_by_role("button", name=name, exact=True).click()


def rotation(page, mode):
    # The comparison of all three has the same names on its cards.
    strip = page.get_by_label("Thiết lập", exact=True)
    strip.get_by_role("radio", name=re.compile(MODES[mode])).click()


def rate(page):
    """The efficiency of the whole order at the top of the overview."""
    return page.locator(".stats dd").first.inner_text().split()[0]


def valid(page):
    expect(page.locator(".verdict")).to_be_visible(timeout=SOLVE)


def saved(page, data, mode, whole, limits=None, margin=None):
    with page.expect_download() as wait:
        page.get_by_role("button", name="Xuất JSON").click()
    text = Path(wait.value.path()).read_text()
    out = json.loads(text)
    assert set(out) == {"markers", "placements"}
    errors = validate(load(data), out, mode, limits=limits, margin=margin)
    if not whole:  # one marker does not have to cover the order
        errors = [e for e in errors if not e.startswith("Cỡ ")]
    assert not errors, errors[:3]
    return out


def flow(browser, url, mode):
    """The whole path in one direction rule, first a plan and then one marker."""
    with visit(browser, url) as page:
        put(page, DATA)
        rotation(page, mode)
        page.get_by_label(APART).fill("3")
        page.get_by_label("Số lớp tối đa").fill("4")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        expect(page.get_by_role("button", name="Dừng xếp")).to_be_visible()
        expect(
            page.get_by_role("radio", name=re.compile("Phương án"))
        ).not_to_have_count(0, timeout=SOLVE)
        valid(page)
        plans = page.get_by_role("radio", name=re.compile("Phương án"))
        note = page.get_by_text(re.compile("phương án"))
        assert plans.count() >= 3 or note.count(), "Dưới 3 phương án mà không nói lý do"
        expect(plans.first).to_be_checked()
        # Each plan is checked again before its number shows.
        expect(plans.filter(has_text="…")).to_have_count(0)
        rates = [
            float(re.search(r"(\d+,\d+)\s*%", s).group(1).replace(",", "."))
            for s in plans.all_inner_texts()
        ]
        assert rates[0] == max(rates)
        expect(page.get_by_text("Đúng đơn")).to_be_visible()
        saved(page, DATA, mode, True, LIMITS, MARGIN)

        # Take a piece away: the message names the kit and the piece at once.
        page.get_by_label("Chỉnh sửa sơ đồ 1").click()
        expect(page.locator("main > header h1")).to_have_text("Sơ đồ cắt")
        piece = page.locator(SOLID).first
        name, kit = piece.get_attribute("data-name"), piece.get_attribute("data-set")
        piece.click()
        page.get_by_role("button", name="Bỏ mảnh").click()
        alert = page.locator(".issues")
        expect(alert).to_contain_text(re.compile(rf"bộ {kit}\b.*{name}"))
        expect(page.get_by_role("button", name="Xuất JSON")).to_be_disabled()
        # It stays on top when a wider gap makes many other pieces wrong.
        menu(page, "Tổng quan")
        page.get_by_label(APART).fill("40")
        warning = page.locator(".layouts .hint.alert")
        expect(warning).to_contain_text(re.compile(r"Còn \d+ lỗi khác"))
        expect(warning).to_contain_text(f"thiếu 1 chi tiết {name}")
        warning.get_by_role("button", name="Mở để sửa").click()
        expect(alert.locator("button").nth(1)).to_be_visible()
        expect(alert.locator("button").first).to_contain_text(
            f"thiếu 1 chi tiết {name}"
        )
        menu(page, "Tổng quan")
        page.get_by_label(APART).fill("3")
        menu(page, "Sơ đồ cắt")
        page.get_by_role("button", name="Hoàn tác").click()
        valid(page)

        # Drop a piece on another one: red while it moves.
        page.locator(SOLID).first.scroll_into_view_if_needed()
        area = page.locator(SOLID).first.bounding_box()
        x, y = area["x"] + area["width"] / 2, area["y"] + area["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        other = page.locator(SOLID).nth(1).bounding_box()
        page.mouse.move(
            other["x"] + other["width"] / 2, other["y"] + other["height"] / 2, steps=6
        )
        expect(page.locator(".cut.bad").first).to_be_visible()
        page.mouse.up()
        page.get_by_role("button", name="Hoàn tác").click()
        valid(page)

        turn = page.get_by_role("button", name=re.compile("Xoay"))
        page.locator(SOLID).first.click()
        if not turn.count():  # the click took the choice away
            page.locator(SOLID).first.click()
        assert turn.is_disabled() == (mode == "one_way")

        # A locked piece stays where it is when the rest is nested again.
        page.get_by_role("button", name="Khóa mảnh").click()
        held = page.locator(".cut.locked")
        expect(held).to_have_count(1)
        before = held.locator("polygon").get_attribute("points")
        page.get_by_role("button", name="Giác lại phần còn lại").click()
        expect(page.locator(".progress")).to_be_visible()
        expect(page.locator(".progress")).to_have_count(0, timeout=SOLVE)
        valid(page)
        assert held.locator("polygon").get_attribute("points") == before
        expect(page.get_by_role("alert")).to_have_count(0)
        out = saved(page, DATA, mode, True, LIMITS, MARGIN)

        # The file goes back in through the file check.
        menu(page, "Kiểm tra")
        expect(page.get_by_text("Sơ đồ đang chọn hợp lệ")).to_be_visible()
        file = {"name": "kq.json", "mimeType": "application/json"}
        page.get_by_label("Tệp kết quả").set_input_files(
            {**file, "buffer": json.dumps(out).encode()}
        )
        expect(page.get_by_text("kq.json hợp lệ")).to_be_visible()
        out["placements"].pop()
        page.get_by_label("Tệp kết quả").set_input_files(
            {**file, "buffer": json.dumps(out).encode()}
        )
        expect(page.get_by_text(re.compile(r"kq.json có \d+ lỗi"))).to_be_visible()

        menu(page, "Báo cáo")
        drawing = page.locator(".sheet-drawing").first
        expect(drawing).to_be_visible()
        assert drawing.bounding_box()["width"] > 500
        expect(page.locator(".report .indicators tbody tr")).to_have_count(8)
        assert len(page.pdf(prefer_css_page_size=True)) > 10_000


def single(browser, url):
    """One marker: kit boxes, suggestion, keyboard, stop, automatic nesting."""
    with visit(browser, url) as page:
        put(page, DATA)
        kind(page, "Một sơ đồ")
        page.get_by_role("button", name="Gợi ý số bộ").click()
        expect(page.locator(".kits input.chosen").first).to_be_visible()
        # A suggestion that arrives late must not replace what the user typed.
        page.evaluate(
            """() => { const f = window.fetch; window.fetch = async (...a) => {
            const r = await f(...a);
            if (String(a[0]).includes("suggest")) await new Promise((k) => setTimeout(k, 900));
            return r; }; }"""
        )
        page.get_by_role("button", name="Gợi ý số bộ").click()
        page.get_by_label("Số bộ cỡ S").fill("2")
        page.get_by_label("Số bộ cỡ M").fill("1")
        page.wait_for_timeout(1500)
        expect(page.get_by_label("Số bộ cỡ S")).to_have_value("2")
        expect(page.get_by_label("Số bộ cỡ M")).to_have_value("1")
        expect(page.get_by_label("Số bộ cỡ XL")).to_be_disabled()
        page.get_by_label("Thời gian", exact=True).select_option("60")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        expect(page.locator(".cut").first).to_be_visible(timeout=SOLVE)
        page.get_by_role("button", name="Dừng xếp").click()
        expect(page.get_by_text("Đã dừng.")).to_be_visible(timeout=SOLVE)
        valid(page)
        out = saved(page, DATA, "free", False)
        assert len(out["placements"]) == 9

        menu(page, "Sơ đồ cắt")
        board = page.get_by_role("application")
        board.focus()
        page.keyboard.press("]")
        expect(page.locator(".cut.active")).to_have_count(1)
        page.keyboard.press("k")
        expect(page.locator(".cut.locked")).to_have_count(1)
        page.keyboard.press("k")
        page.keyboard.press("Delete")
        expect(page.locator(".cut")).to_have_count(8)
        page.get_by_role("button", name=re.compile("Thêm lại")).click()
        expect(page.locator(".cut")).to_have_count(9)
        board.focus()
        page.keyboard.press("Control+z")
        page.keyboard.press("Control+z")
        valid(page)

        menu(page, "Tổng quan")
        page.get_by_label("Thời gian", exact=True).select_option("5")
        page.get_by_role("switch", name="Tự giác lại").click()
        page.get_by_label("Số bộ cỡ S").fill("3")
        expect(page.locator(".progress")).to_be_visible()
        expect(page.locator(".progress")).to_have_count(0, timeout=SOLVE)
        expect(page.locator(".cut")).to_have_count(12)
        valid(page)

        menu(page, "Lịch sử")
        expect(page.locator("tbody tr")).to_have_count(2)
        page.reload()  # the last job comes back by itself
        expect(page.locator(".cut")).to_have_count(12)


def sizes(browser, url):
    """Eight sizes instead of four: all of them are planned, drawn and saved."""
    names = ["3XL", "S", "XS", "M", "XXL", "L", "XL", "4XL"]
    kit = [p for p in DATA["pieces"] if p["size"] == "M"]
    grow = lambda p, k: [[round(x * k, 3), round(y * k, 3)] for x, y in p["vertices"]]
    data = dict(
        W=900,
        order={s: 5 * (3 + 2 * i % 7) for i, s in enumerate(names)},
        pieces=[
            {**p, "size": s, "vertices": grow(p, 0.9 + 0.03 * i)}
            for i, s in enumerate(sorted(names))
            for p in kit
        ],
    )
    rise = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL"]
    with visit(browser, url) as page:
        put(page, data, "tam-co.json")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        shot(page, "co-1")
        menu(page, "Báo cáo")
        head = page.locator(".plan-table thead").first.locator(".size-tag")
        assert head.all_inner_texts() == rise, head.all_inner_texts()
        shot(page, "co-5")
        menu(page, "Tổng quan")
        saved(page, data, "free", True, {}, {"top": 0, "bottom": 0})
        menu(page, "Sơ đồ cắt")
        shot(page, "co-2")
        menu(page, "Cắt 3D")
        expect(page.locator(".player-label")).to_contain_text("Lớp")
        page.locator(".player-steps button").last.click()
        page.wait_for_timeout(5000)
        shot(page, "co-4")
        menu(page, "Tổng quan")
        page.get_by_label("Cần tính").select_option("marker")
        for s in rise:
            page.get_by_label("Số bộ cỡ " + s, exact=True).fill("1")
        shot(page, "co-3")
        fits(page)


def odd(browser, url):
    """Files and limits that do not work, and unusual files that do."""
    only = [p for p in DATA["pieces"] if p["size"] == "M"]
    with visit(browser, url) as page:
        alert = page.get_by_role("alert").first
        for text, words in [
            ("{ hỏng", "JSON"),
            ("[]", "đối tượng JSON"),
            ({**DATA, "W": -5}, "W"),
            ({**DATA, "order": {"XL": 5}}, "XL"),
            ({"markers": [], "placements": []}, "tệp kết quả"),
        ]:
            put(page, text, "sai.json")
            expect(alert).to_contain_text("sai.json")
            expect(alert).to_contain_text(words)
            alert.get_by_label("Đóng").click()

        put(page, dict(W=733.5, order={"M": 7}, pieces=only), "mot-co.json")
        expect(page.get_by_label("Khổ vải")).to_have_value("733,5")
        page.get_by_label("Số bộ tối đa").fill("abc")
        expect(
            page.get_by_text("Nhập số nguyên").or_(page.get_by_text("Nhập một con số"))
        ).to_be_visible()
        expect(page.get_by_role("button", name="Tối ưu", exact=True)).to_be_disabled()
        page.get_by_label("Số bộ tối đa").fill("2")

        page.get_by_label("Chiều dài bàn cắt").fill("100")  # too tight for any piece
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        expect(alert).to_contain_text(re.compile("bàn|dài"), timeout=SOLVE)
        page.get_by_label("Chiều dài bàn cắt").fill("")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        if page.get_by_role("radio", name=re.compile("Phương án")).count() < 3:
            expect(page.locator(".hint", has_text="Chỉ có")).to_be_visible()
        fits(page)


def big(browser, url):
    """400 pieces: moving the view and a piece keeps a steady frame rate."""
    pieces = [{**p, "quantity": p["quantity"] * 2} for p in DATA["pieces"]]
    data = {"W": 1500, "order": {"S": 200}, "pieces": pieces}
    with visit(browser, url) as page:
        put(page, data)
        kind(page, "Một sơ đồ")
        kits = page.get_by_label("Số bộ cỡ S")
        expect(kits).not_to_have_value(re.compile("^0?$"))  # the proposal is in
        kits.fill("70")
        page.get_by_label("Thời gian", exact=True).select_option("5")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        expect(page.locator(".cut")).to_have_count(420)
        menu(page, "Sơ đồ cắt")
        page.evaluate(
            """() => { window.gaps = []; let last = performance.now();
            const tick = (t) => { gaps.push(t - last); last = t; requestAnimationFrame(tick); };
            requestAnimationFrame(tick); }"""
        )
        page.locator(".fabric").scroll_into_view_if_needed()
        area = page.locator(".fabric").bounding_box()
        y = area["y"] + 30
        for _ in range(3):
            page.get_by_role("button", name="Phóng to").click()
        page.evaluate("gaps.length = 0")
        page.mouse.move(area["x"] + 300, y)
        page.mouse.down()
        for i in range(60):
            page.mouse.move(area["x"] + 300 + 4 * i, y + i)
        page.mouse.up()
        gaps = sorted(page.evaluate("gaps"))
        middle, slow = gaps[len(gaps) // 2], gaps[int(len(gaps) * 0.95)]
        print(f"  420 mảnh: khung hình giữa {middle:.0f} ms, 95% dưới {slow:.0f} ms")
        assert middle < 40 and slow < 90


def phone(browser, url):
    options = {"viewport": {"width": 390, "height": 844}}
    with visit(browser, url, is_mobile=True, has_touch=True, **options) as page:
        fits(page)
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        fits(page)
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        fits(page)
        page.get_by_label("Chỉnh sửa sơ đồ 1").click()
        fits(page)
        # A long marker goes on beyond the edge of a phone. Take a piece that is seen.
        boxes = [piece.bounding_box() for piece in page.locator(SOLID).all()]
        seen = [b["x"] > 30 and b["x"] + b["width"] < 360 for b in boxes]
        page.locator(SOLID).nth(seen.index(True)).tap()
        expect(page.get_by_role("button", name="Bỏ mảnh")).to_be_visible()
        fits(page)
        for name in [
            "Sơ đồ cắt",
            "Căn vải",
            "Thư viện mẫu",
            "So sánh",
            "Kiểm tra",
            "Báo cáo",
            "Lịch sử",
        ]:
            page.get_by_label("Menu", exact=True).click()
            page.get_by_role("navigation").get_by_role(
                "button", name=name, exact=True
            ).click()
            expect(page.locator("main > header h1")).to_have_text(name)
            fits(page)


def ticket(browser, url):
    """The plan goes to the phone app with a code, and the progress comes back."""
    if not (Path(__file__).parents[1] / "mobile/dist/index.html").exists():
        print("  bỏ qua: chưa đóng gói app, chạy npm run app trước")
        return
    options = {"viewport": {"width": 390, "height": 844}}
    with visit(browser, url) as page:
        put(page, DATA, "ao.json")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        page.get_by_role("button", name="Giao việc").click()
        page.get_by_role("button", name="Tạo mã QR").click()
        link = page.get_by_role("link", name="Mở phiếu").get_attribute("href")
        assert not page.get_by_text("Kế hoạch đã đổi").count()
        context = browser.new_context(is_mobile=True, has_touch=True, **options)
        phone = context.new_page()
        phone.set_default_timeout(15_000)
        phone.goto(link)
        expect(phone.get_by_text("ao", exact=True)).to_be_visible(timeout=15_000)
        fits(phone)
        phone.get_by_label("Đã cắt bàn 1").first.click()
        expect(phone.get_by_text(re.compile("Đã cắt 1 / "))).to_be_visible()
        expect(page.get_by_text(re.compile(r"^1 / \d+ bàn trải$"))).to_be_visible()

        phone.get_by_role("tab", name="Tiến độ").click()
        phone.get_by_label("Báo lỗi").click()
        phone.get_by_label("Mô tả lỗi").fill("Rách vải ở mép")
        phone.get_by_label("Gửi báo lỗi").click()
        expect(page.get_by_text("Rách vải ở mép")).to_be_visible()

        # The same plan in 3D, with the outlines the ticket carries.
        phone.get_by_role("tab", name="Sơ đồ").click()
        phone.get_by_label("Xem cắt 3D").click()
        film = phone.frame_locator("iframe")
        expect(film.locator(".player-label")).to_contain_text("Lớp")
        film.locator(".player-steps button").nth(5).click()
        expect(film.locator(".player-label")).to_contain_text("chi tiết")
        fits(phone)
        shot(phone, "app-3d")
        phone.get_by_label("Về sơ đồ").click()

        # The table photographs the cloth and tells the web how wide it still is.
        phone.get_by_label("Căn lên vải").click()
        photo(phone, table(2400, 900))
        expect(phone.get_by_text("Chiều dài vải")).to_be_visible()
        shot(phone, "app-1")
        phone.get_by_label("Chụp lại khi vải dời").click()
        photo(phone, table(2400, 850, (40, -25), 1, seed=1))
        expect(phone.get_by_text("Góc xoay")).to_be_visible()
        wide = float(phone.get_by_label("Khổ vải đo được").input_value())
        assert 815 <= wide <= 850, wide
        fits(phone)
        shot(phone, "app-2")
        phone.get_by_label("Gửi khổ vải về web").click()
        expect(phone.get_by_label("Đã gửi về web")).to_be_visible()
        again = page.get_by_role("button", name=re.compile("Giác lại trên khổ"))
        expect(again).to_be_visible()
        shot(page, "phieu")
        again.click()
        expect(page.get_by_text(re.compile("Đang giác")).first).to_be_visible()
        expect(page.get_by_text(re.compile("Đang giác"))).to_have_count(
            0, timeout=2 * SOLVE
        )
        valid(page)
        page.get_by_role("button", name="Theo dõi phiếu").click()
        expect(page.get_by_text("Kế hoạch đã đổi")).to_be_visible()
        page.get_by_role("button", name="Thu hồi phiếu").click()
        phone.reload()
        expect(phone.get_by_text(re.compile("thu hồi|hết hạn")).first).to_be_visible()
        context.close()


def table(length, width, shift=(0, 0), angle=0.0, seed=0):
    """A picture of the cloth of DATA on the table, as the bytes of a JPEG file."""
    m = scene.camera((1200, -1500, 2000), (1200, 480, 0))
    corners = scene.cloth(length, width, shift, angle)
    return scene.cv2.imencode(".jpg", scene.picture(m, corners, seed=seed))[1].tobytes()


def photo(page, blob):
    file = {"name": "ban.jpg", "mimeType": "image/jpeg", "buffer": blob}
    page.get_by_label("Chọn ảnh bàn cắt").set_input_files(file)


def cloth(browser, url):
    """The cloth moves and gets narrower. The marker follows and is nested again."""
    flat, moved = table(2400, 900), table(2400, 850, (40, -25), 1, seed=1)
    with visit(browser, url) as page:
        put(page, DATA, "vai.json")
        page.get_by_label("Chiều dài bàn cắt").fill("1500")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        menu(page, "Căn vải")
        photo(page, flat)
        # The AI model reads the picture too, which takes seconds on a busy machine.
        expect(page.get_by_text("Sơ đồ nằm trọn trên vải.")).to_be_visible(
            timeout=SOLVE
        )
        # One for each size on the marker, one for wrong pieces, one for spoilt pieces
        # and one for the frame.
        assert page.locator(".laid path").count() in (4, 5)
        shot(page, "vai-1")
        # A tap on a flaw marks every piece that it touches.
        page.get_by_role("button", name="Đánh dấu lỗi vải").click()
        laid = page.get_by_label("Sơ đồ đặt lên ảnh")
        area = laid.bounding_box()
        listed = page.get_by_role("button", name=re.compile("mảnh cần cắt bù"))
        for x in (0.25, 0.3, 0.35, 0.4):
            laid.click(position={"x": x * area["width"], "y": 0.5 * area["height"]})
            page.wait_for_timeout(200)
            busy = page.get_by_text("AI đang khoanh vết lỗi")
            expect(busy).to_have_count(0, timeout=SOLVE)
        expect(listed).to_be_visible()
        shot(page, "vai-loi")
        listed.click()
        expect(
            page.get_by_label("Mảnh cần cắt lại").locator("li").first
        ).to_be_visible()
        menu(page, "Căn vải")
        photo(page, flat)
        # The AI model reads the picture too, which takes seconds on a busy machine.
        expect(page.get_by_text("Sơ đồ nằm trọn trên vải.")).to_be_visible(
            timeout=SOLVE
        )
        photo(page, moved)
        expect(page.get_by_text("Góc xoay")).to_be_visible(timeout=SOLVE)
        again = page.get_by_role("button", name=re.compile("Giác lại trên khổ"))
        wide = int(re.search(r"khổ (\d+)", again.inner_text()).group(1))
        assert 815 <= wide <= 850, wide
        shot(page, "vai-2")
        # A corner pulled away is measured again without the picture.
        corner = page.get_by_label("Góc cuối trên")
        corner.focus()
        page.keyboard.press("Shift+ArrowUp")
        page.keyboard.press("Shift+ArrowDown")
        again.click()
        expect(page.get_by_text(re.compile("Đang giác"))).to_be_visible()
        expect(page.get_by_text(re.compile("Đang giác"))).to_have_count(
            0, timeout=2 * SOLVE
        )
        expect(page.get_by_text("Sơ đồ nằm trọn trên vải.")).to_be_visible()
        shot(page, "vai-3")
        # Too narrow for these kits on this table: the whole order is planned again.
        page.get_by_label("Khổ vải đo được").fill("520")
        # The markers are nested one after another. The button waits for the last one.
        expect(again).to_be_enabled(timeout=2 * SOLVE)
        again.click()
        expect(page.get_by_text("Đang lập lại kế hoạch")).to_be_visible(timeout=SOLVE)
        expect(page.get_by_text("Sơ đồ nằm trọn trên vải.")).to_be_visible(
            timeout=SOLVE
        )
        menu(page, "Tổng quan")
        valid(page)
        # The strip that this cloth lacks stays empty.
        saved(page, DATA, "free", True, {"max_length": 1500}, {"top": 380})
        fits(page)

    # The same page with a camera that Chrome plays from a file.
    with tempfile.NamedTemporaryFile(suffix=".mjpeg") as film:
        film.write(flat * 30)
        film.flush()
        flags = [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--use-file-for-fake-video-capture=" + film.name,
        ]
        other = browser.browser_type.launch(
            channel="chrome" if CHROME else None, args=flags
        )
        with visit(other, url) as page:
            put(page, DATA, "vai.json")
            page.get_by_label("Thời gian", exact=True).select_option("10")
            page.get_by_role("button", name="Tối ưu", exact=True).click()
            valid(page)
            menu(page, "Căn vải")
            page.get_by_role("button", name="Mở camera").click()
            page.get_by_role("button", name="Chụp bàn cắt").click()
            expect(page.get_by_text("Chiều dài vải", exact=True)).to_be_visible()
            page.get_by_role("button", name="Theo dõi vải").click()
            expect(page.get_by_text("Góc xoay")).to_be_visible()
            page.wait_for_timeout(2500)
            shot(page, "vai-4")
            assert not page.get_by_role("button", name=re.compile("Giác lại")).count()
            page.get_by_role("button", name="Dừng theo dõi").click()
            expect(page.get_by_label("Góc đầu dưới")).to_be_visible()
        other.close()


def steady(browser, url):
    """A click on the cloth never moves the view, and a shaky click no piece."""
    view = """() => [scrollY, document.querySelector('.fabric svg>g')
        .getAttribute('transform')].join()"""
    points = "p => p.querySelector('polygon').getAttribute('points')"
    with visit(browser, url) as page:
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        menu(page, "Sơ đồ cắt")
        page.wait_for_timeout(400)
        for zoom in (0, 3):
            for _ in range(zoom):
                page.get_by_label("Phóng to").click()
            page.wait_for_timeout(300)
            area = page.locator(".fabric").bounding_box()
            hits = 0
            spots = [(x, y) for x in (0.04, 0.3, 0.6, 0.96) for y in (0.3, 0.5, 0.8)]
            for x, y in spots:
                at = area["x"] + area["width"] * x, area["y"] + area["height"] * y
                key = page.evaluate(
                    """([x, y]) => document.elementFromPoint(x, y)
                    ?.closest('[data-piece]')?.dataset.piece""",
                    at,
                )
                if not key:
                    continue
                hits += 1
                piece = page.locator(f"[data-piece='{key}']")
                before, place = page.evaluate(view), piece.evaluate(points)
                page.mouse.move(*at)
                page.mouse.down()
                page.mouse.move(at[0] + 6, at[1] + 2, steps=3)
                page.mouse.up()
                page.wait_for_timeout(400)
                assert page.evaluate(view) == before, (zoom, x, y)
                assert piece.evaluate(points) == place, (zoom, x, y)
                page.keyboard.press("Escape")
            assert hits, zoom


def film(browser, url):
    """The 3D view tells the whole cut, on the web and in the app."""
    with visit(browser, url) as page:
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        page.get_by_role("button", name="Xem cắt 3D").click()
        label = page.locator(".player-label")
        expect(label).to_contain_text("Lớp")
        scenes = page.locator(".player-steps button")
        for i, text in enumerate(
            ["Lớp", "chi tiết", "Chi tiết", "sản phẩm", "Bộ", "chi tiết", "sản phẩm"]
        ):
            scenes.nth(i).click()
            expect(label).to_contain_text(text)
            page.get_by_role("button", name="Dừng", exact=True).click()
            shot(page, f"3d-{i}")
        # A click takes the kit under it and leaves the camera alone.
        scenes.nth(1).click()
        page.get_by_role("button", name="Dừng", exact=True).click()
        top = page.get_by_role("button", name="Từ trên")
        top.click()
        page.wait_for_timeout(2500)
        page.locator(".player-view canvas").click()
        expect(top).to_have_attribute("aria-pressed", "true")
        page.get_by_label("Tách lớp").fill("1")
        shot(page, "3d-lop")
        fits(page)
        # Taken apart, every part names its piece and its kit under the pointer.
        page.get_by_role("button", name="Tự động").click()
        scenes.nth(6).click()
        page.get_by_label("Bung chi tiết").fill("1")
        expect(page.get_by_role("button", name="Phát", exact=True)).to_be_visible()
        page.wait_for_timeout(2500)
        shot(page, "3d-bung")
        view = page.locator(".player-view").bounding_box()
        kit = page.locator(".player-bar").get_by_label("Bộ", exact=True).input_value()
        named = set()
        for i in range(3, 18):
            for j in range(4, 17):
                x, y = view["width"] * i / 20, view["height"] * j / 20
                page.mouse.move(view["x"] + x, view["y"] + y)
                page.wait_for_timeout(15)
                if page.locator(".player-hit").count():
                    named.add(page.locator(".player-hit").inner_text())
        assert named and all(n.endswith(f"bộ {kit}") for n in named), named
        page.mouse.move(view["x"] + 5, view["y"] + 5)
        page.get_by_label("Bung chi tiết").fill("0")
        scenes.nth(1).click()
        page.get_by_label("Tách lớp").fill("0")

        # The table holds the marker of the flat drawing, for every plan and marker.
        plans = page.get_by_label("Phương án đang xem")
        for i in range(plans.locator("option").count()):
            menu(page, "Cắt 3D")
            plans.select_option(str(i))
            markers = page.locator(".player-bar").get_by_label("Sơ đồ", exact=True)
            for at in range(max(1, markers.locator("option").count())):
                menu(page, "Cắt 3D")
                if markers.count():
                    markers.select_option(str(at))
                scenes.nth(1).click()
                expect(label).to_contain_text("chi tiết")
                count, long = re.search(
                    r"(\d+) chi tiết · ([\d,]+) m", label.inner_text()
                ).groups()
                menu(page, "Sơ đồ cắt")
                expect(plans).to_have_value(str(i))
                tab = page.get_by_role("tab", selected=True)
                expect(tab).to_have_text(f"Sơ đồ {at + 1}")
                expect(page.locator(".cut")).to_have_count(int(count))
                foot = page.locator(".board-foot").inner_text()
                flat = re.search(r"dài\s+([\d,]+)\s*m", foot)[1]
                gap = float(flat.replace(",", ".")) - float(long.replace(",", "."))
                assert abs(gap) < 0.006, (flat, long)
        # A piece moved by hand is on the table too: the marker gets longer.
        menu(page, "Cắt 3D")
        before = label.inner_text()
        menu(page, "Sơ đồ cắt")
        page.locator(SOLID).last.click()
        page.get_by_role("button", name="Bỏ mảnh").click()
        menu(page, "Cắt 3D")
        scenes.nth(1).click()
        expect(label).to_contain_text(f"{int(count) - 1} chi tiết")
        assert before != label.inner_text()

        # Another theme goes on with the film.
        menu(page, "Cắt 3D")
        expect(page.get_by_role("button", name="Dừng", exact=True)).to_be_visible()
        page.get_by_role("button", name="Chế độ tối").click()
        page.wait_for_timeout(600)
        expect(page.get_by_role("button", name="Dừng", exact=True)).to_be_visible()

        # Names stay off the pieces until the user asks for them.
        menu(page, "Sơ đồ cắt")
        expect(page.locator(".cut text")).to_have_count(0)
        page.get_by_role("button", name="Tên mảnh").click()
        expect(page.locator(".cut text").first).to_be_visible()


def overview(browser, url):
    """The drawings of the overview: one size stands out, pieces can be dragged."""
    with visit(browser, url) as page:
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        # The links under the drawing stay one line high.
        for name in ("Xem cắt 3D", "Giao việc"):
            box = page.get_by_role("button", name=name, exact=True).first.bounding_box()
            assert box and box["height"] < 60, (name, box)
        sheet = page.locator(".sheet-drawing").first
        size = page.get_by_label("Làm nổi cỡ").first
        size.click()
        expect(size).to_have_attribute("aria-pressed", "true")
        expect(sheet.locator(".raised .cut").first).to_be_visible()
        raised = sheet.locator(".raised .cut").count()
        assert 0 < raised <= sheet.locator(".cut").count()
        size.click()
        expect(sheet.locator(".raised")).to_have_count(0)
        piece = sheet.locator(SOLID).first
        # Names do not say which one it was, so look at all outlines.
        read = """() => [...document.querySelector('.sheet-drawing')
            .querySelectorAll('.cut polygon')].map((e) => e.getAttribute('points')).sort().join()"""
        before = page.evaluate(read)
        piece.scroll_into_view_if_needed()
        b = piece.bounding_box()
        x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 50, y + 8, steps=6)
        page.mouse.up()
        undo = page.locator(".layouts").get_by_role("button", name="Hoàn tác")
        expect(undo).to_be_visible()
        page.wait_for_timeout(800)
        assert page.evaluate(read) != before
        undo.click()
        page.wait_for_timeout(800)
        assert page.evaluate(read) == before


def modes(browser, url):
    """Every rotation mode keeps its own number, and all three run in one go."""
    with visit(browser, url) as page:
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        rotation(page, "one_way")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        first = rate(page)
        # Another mode shows nothing of the old one until it has run.
        rotation(page, "free")
        expect(page.locator(".stats")).to_have_count(0)
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        second = rate(page)
        rotation(page, "one_way")
        valid(page)
        assert rate(page) == first

        # The comparison page holds the indicators of the three modes, side by side.
        table = page.get_by_label("So sánh chế độ quay")
        order = list(MODES)

        def cell(mode, name="Toàn đơn hàng"):
            row = table.locator("tbody tr", has_text=name)
            return row.locator("td").nth(1 + order.index(mode))

        def card(mode):
            return table.get_by_role("radio", name=re.compile(MODES[mode]))

        menu(page, "So sánh")
        expect(cell("one_way")).to_contain_text(first)
        expect(cell("free")).to_contain_text(second)
        expect(cell("kit_one_way")).to_have_text("—")
        expect(card("kit_one_way")).to_contain_text("Chưa tính")
        # Another setting makes the kept numbers old, and says so.
        menu(page, "Tổng quan")
        page.get_by_label(APART).fill("5")
        menu(page, "So sánh")
        expect(card("free")).to_contain_text("trước khi đổi thiết lập")
        menu(page, "Tổng quan")
        page.get_by_label(APART).fill("0")
        menu(page, "So sánh")
        expect(card("free")).not_to_contain_text("trước khi đổi thiết lập")
        # A mode without a result keeps the table on the page.
        card("kit_one_way").click()
        expect(cell("free")).to_contain_text(second)

        # All three from here, and again with one choice next to the modes.
        everything(page, lambda: table.get_by_role("button").first.click())
        menu(page, "So sánh")
        # Looking at another plan stays on this page.
        page.get_by_role("radio", name="Phương án 2").click()
        expect(page.locator("main > header h1")).to_have_text("So sánh")


def everything(page, go):
    """Runs the three modes. The one with the least cloth is on the overview then."""
    go()
    expect(page.get_by_role("button", name="Dừng xếp")).to_be_visible()
    table = page.get_by_label("So sánh chế độ quay")
    expect(table.get_by_text("Trung bình")).to_be_visible(timeout=3 * SOLVE)
    # The overview has the cards on top and the numbers at the end, once.
    lines = page.locator(".trio tbody tr")
    row = lines.filter(has_text="Toàn đơn hàng")
    expect(row).to_have_count(1)
    told = [
        re.search(
            r"Toàn đơn hàng\s*([\d,]+)", row.locator("td").nth(1 + i).inner_text()
        )
        for i in range(len(MODES))
    ]
    rates = [float(m[1].replace(",", ".")) for m in told]
    mean = float(
        re.search(r"[\d,]+", table.get_by_text("Trung bình").inner_text())[0].replace(
            ",", "."
        )
    )
    assert abs(mean - sum(rates) / 3) < 0.02, (mean, rates)
    # What a rule costs is measured against the mode with the least cloth.
    more = lines.filter(has_text="Tốn thêm").locator("td")
    assert "0,00" in [more.nth(1 + i).inner_text() for i in range(3)]
    menu(page, "Tổng quan")
    valid(page)
    assert float(rate(page).replace(",", ".")) == max(rates), rates
    # A plan of a strict rule is one of the freer rules too.
    assert rates == sorted(rates), rates
    return rates


def advice(browser, url):
    """The empty limits are proposed before the first run, and every change of a setting
    works all of them out again. After a run they are those of the plan."""
    names = ["Số lớp tối đa", "Số bộ tối đa", "Chiều dài bàn cắt"]
    with visit(browser, url) as page:
        put(page, {**DATA, "order": {"S": 200, "M": 160, "L": 100}})

        def told(name):
            text = page.get_by_label(name).get_attribute("placeholder")
            found = re.fullmatch(r"Đề xuất ([\d.]+)", text)
            return int(found[1].replace(".", "")) if found else 0

        def now():
            return [told(name) for name in names]

        def settle(ready):
            """The numbers once they are as `ready` wants them."""
            for _ in range(60):
                if all(got := now()) and ready(got):
                    return got
                page.wait_for_timeout(100)
            raise AssertionError(f"Đề xuất không đổi: {now()}")

        layers, kits, table = first = settle(lambda _: True)
        assert layers <= 80 and kits > 1 and table > 1000, first
        # A short table: fewer kits, so other layers.
        page.get_by_label(names[2]).fill(str(table // 3))
        short = settle(lambda n: n[1] < kits)
        assert short[0] != layers, (first, short)
        page.get_by_label(names[2]).fill("")
        assert settle(lambda n: n[1] == kits) == first
        # Few kits: a shorter table.
        page.get_by_label(names[1]).fill("3")
        settle(lambda n: n[2] < table)
        page.get_by_label(names[1]).fill("")
        settle(lambda n: n == first)
        # A gap and a stricter mode lengthen the same kits.
        page.get_by_label(APART).fill("40")
        settle(lambda n: n[2] > table)
        page.get_by_label(APART).fill("")
        settle(lambda n: n == first)
        page.get_by_role("radio", name="Tất cả 1 chiều").click()
        settle(lambda n: n[2] > table)
        shot(page, "de-xuat")

        # After a run they are the numbers of the plan, until something changes again.
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        panel = page.locator(".proposed")
        expect(panel).to_be_visible(timeout=SOLVE)
        valid(page)

        def same(got):
            return all(f"{n:,}".replace(",", ".") in panel.inner_text() for n in got)

        plan = settle(same)
        page.get_by_label(names[1]).fill("2")
        settle(lambda n: n[2] < plan[2])
        page.get_by_label(names[1]).fill("")
        settle(lambda n: n == plan)
        fits(page)

        # A single marker: the kits follow the table until they are typed.
        kind(page, "Một sơ đồ")
        box = page.get_by_label("Số bộ cỡ S")
        expect(box).not_to_have_value(re.compile("^0?$"))
        most = int(box.input_value())
        page.get_by_label(names[2]).fill("1500")
        expect(box).not_to_have_value(str(most))
        page.get_by_label(names[2]).fill("")
        expect(box).to_have_value(str(most))
        long = told(names[2])
        box.fill(str(most * 2))
        for _ in range(60):
            if told(names[2]) > long:
                break
            page.wait_for_timeout(100)
        assert told(names[2]) > long > 0
        expect(box).to_have_value(str(most * 2))


def trio(browser, url):
    """The three modes in one go, from the setup strip, and back after a reload."""
    with visit(browser, url) as page:
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("radio", name="Cả 3 chế độ").click()
        expect(page.get_by_role("radio", name="Cả 3 chế độ")).to_be_checked()
        # Nothing has run, so there is nothing to compare, and one button to start.
        expect(page.locator(".trio")).to_have_count(0)
        run = page.get_by_role("button", name="Tối ưu", exact=True)
        rates = everything(page, run.click)
        fits(page)
        shot(page, "ba-che-do")
        # Stopped soon after the start, another run leaves the better plans alone.
        kept = page.get_by_label("Phương án đang xem").inner_text()
        run.click()
        page.wait_for_timeout(1500)
        page.get_by_role("button", name="Dừng xếp").click()
        expect(run).to_be_visible(timeout=SOLVE)
        valid(page)
        assert float(rate(page).replace(",", ".")) >= max(rates), kept
        assert page.get_by_label("Phương án đang xem").locator("option").count() == 3
        # The history holds the three runs. All of them come back together.
        page.reload()
        valid(page)
        assert float(rate(page).replace(",", ".")) == max(rates)
        menu(page, "So sánh")
        expect(page.get_by_text("Trung bình")).to_be_visible()
        page.set_viewport_size({"width": 390, "height": 844})
        fits(page)


def queue(browser, url):
    """Up to five files at once: they are calculated one after another by themselves."""
    other = json.loads(json.dumps(DATA))
    other["order"] = {s: n + 1 for s, n in DATA["order"].items()}

    def feed(page, *files):
        page.get_by_label("Nhập mẫu cắt").set_input_files(
            [
                {
                    "name": name,
                    "mimeType": "application/json",
                    "buffer": (d if isinstance(d, str) else json.dumps(d)).encode(),
                }
                for name, d in files
            ]
        )

    with visit(browser, url) as page:
        box = page.get_by_label("Hàng đợi", exact=True)
        rows = box.locator("tbody tr")
        line = lambda name: rows.filter(has_text=name)  # noqa: E731
        run = page.get_by_role("button", name="Tối ưu", exact=True)
        halt = page.get_by_role("button", name="Dừng xếp")
        opener = page.locator("main > header").get_by_role("button", name="Nhập JSON")

        # One file is only opened, as before.
        put(page, DATA, "mot.json")
        expect(run).to_be_enabled()
        expect(box).to_have_count(0)

        # The settings are chosen first. Files that are no order do not hold up the rest.
        page.get_by_label("Thời gian", exact=True).select_option("10")
        rotation(page, "free")
        feed(
            page,
            ("mot.json", DATA),
            ("hong.json", "{"),
            ("ket-qua.json", '{"markers": [], "placements": []}'),
            ("hai.json", other),
        )
        expect(line("hong.json")).to_contain_text("Có lỗi")
        expect(line("ket-qua.json")).to_contain_text("Đây là tệp kết quả")
        expect(line("mot.json")).to_contain_text("Đang tính")
        expect(line("hai.json")).to_contain_text("Đang chờ")
        expect(halt).to_be_visible()
        expect(opener).to_be_disabled()
        expect(box.get_by_role("button", name="mot.json")).to_have_count(0)
        expect(line("mot.json")).to_contain_text("Xong", timeout=SOLVE)
        expect(line("hai.json")).to_contain_text("Đang tính", timeout=SOLVE)
        # What is done can be opened later and fetched at once.
        expect(line("mot.json").locator(".link")).to_be_disabled()
        with page.expect_download() as wait:
            page.get_by_label("Tải kết quả mot").click()
        out = json.loads(Path(wait.value.path()).read_text())
        assert wait.value.suggested_filename == "mot-ket-qua.json"
        assert set(out) == {"markers", "placements"}
        assert not validate(load(DATA), out, "free")
        expect(line("hai.json")).to_contain_text("Xong", timeout=SOLVE)
        expect(page.get_by_text("Hàng đợi đã chạy xong 2 tệp")).to_be_visible()
        expect(run).to_be_enabled()
        valid(page)
        expect(page.get_by_label("Mẫu cắt", exact=True)).to_have_value("hai")
        assert rate(page) in line("hai.json").inner_text()
        expect(box.get_by_role("status")).to_have_text("Xong 2/4 tệp")
        assert not validate(load(other), saved(page, other, "free", True), "free")
        fits(page)
        shot(page, "hang-doi")

        # An earlier file comes back with its own result.
        told = line("mot.json").inner_text()
        box.get_by_role("button", name="mot.json").click()
        expect(page.get_by_label("Mẫu cắt", exact=True)).to_have_value("mot")
        valid(page)
        assert rate(page) in told, (rate(page), told)

        # More than ten: the rest is named. Stopping stops the file and the queue.
        feed(page, *[(f"tep-{i}.json", DATA) for i in range(1, 13)])
        expect(rows).to_have_count(10)
        expect(page.locator("main > .hint.alert")).to_contain_text(
            "Chưa nhận: tep-11.json, tep-12.json"
        )
        fits(page)
        for i in range(6, 11):
            page.get_by_label(f"Bỏ tep-{i}", exact=True).click()
        expect(line("tep-1.json")).to_contain_text("Đang tính")
        expect(page.locator(".progress")).to_be_visible()
        page.wait_for_timeout(1500)
        halt.click()
        expect(line("tep-1.json")).to_contain_text("Đã dừng", timeout=SOLVE)
        expect(line("tep-2.json")).to_contain_text("Đang chờ")
        expect(run).to_be_enabled()
        page.wait_for_timeout(2500)  # nothing starts by itself any more
        expect(run).to_be_enabled()
        for i in (4, 5):
            page.get_by_label(f"Bỏ tep-{i}").click()
        # Without a connection the next file waits. It is not lost.
        page.route("**/api/inspect", lambda r: r.abort())
        box.get_by_role("button", name="Chạy tiếp 2 tệp").click()
        expect(line("tep-2.json")).to_contain_text("Chưa kết nối được máy chủ")
        expect(line("tep-2.json")).to_contain_text("Đang tính")
        page.unroute("**/api/inspect")
        expect(page.locator(".progress")).to_be_visible()
        expect(line("tep-2.json")).not_to_contain_text("Chưa kết nối")
        halt.click()
        expect(line("tep-2.json")).to_contain_text("Đã dừng", timeout=SOLVE)
        expect(run).to_be_enabled()
        page.get_by_label("Bỏ tep-3").click()
        expect(rows).to_have_count(2)

        # The stopped one again, and all three modes. A reload does not lose the queue.
        page.get_by_role("radio", name="Cả 3 chế độ").click()
        page.get_by_label("Tính lại tep-1").click()
        expect(line("tep-1.json")).to_contain_text("Đang tính")
        page.get_by_label("Tính lại tep-2").click()
        page.wait_for_timeout(4000)
        page.reload()
        expect(line("tep-1.json")).to_contain_text("Đang tính")
        expect(line("tep-2.json")).to_contain_text("Đang chờ")
        expect(halt).to_be_visible()
        expect(page.get_by_role("radio", name="Cả 3 chế độ")).to_be_checked()
        expect(page.get_by_label("Thời gian", exact=True)).to_have_value("10")
        for name in ("tep-1.json", "tep-2.json"):
            expect(line(name)).to_contain_text("Xong", timeout=4 * SOLVE)
        expect(run).to_be_enabled()
        valid(page)
        shares = [float(t[:-1].replace(",", ".")) for t in line("tep-2.json")
                  .locator("td").all_inner_texts()[1:5]]  # fmt: skip
        assert abs(sum(shares[:3]) / 3 - shares[3]) < 0.011, shares
        assert shares[:3] == sorted(shares[:3]), shares
        assert float(rate(page).replace(",", ".")) == max(shares[:3])
        expect(box.locator("tfoot")).to_contain_text("Trung bình 2 tệp")
        shot(page, "hang-doi-ba-che-do")
        page.set_viewport_size({"width": 390, "height": 844})
        fits(page)
        shot(page, "hang-doi-dien-thoai")
        page.get_by_label("Đóng hàng đợi").click()
        expect(box).to_have_count(0)
        page.reload()
        valid(page)
        expect(box).to_have_count(0)


def gone(route):
    """What Modal answers for a web that is no longer there."""
    text = "modal-http: invalid function call"
    route.fulfill(status=404, content_type="text/plain", body=text)


def spare(count):
    """The answer with the best whole plans of a job that still runs."""

    def check(r):
        return r.url.endswith("/kept") and r.ok and len(r.json()["plans"]) >= count

    return check


def lost(browser, url):
    """The machines go away in the middle, as they do when the credit of the cloud is used
    up. The best plans so far are the result, without a word of an error."""
    with visit(browser, url) as page:
        run = page.get_by_role("button", name="Tối ưu", exact=True)
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("30")
        rotation(page, "free")
        with page.expect_response(spare(3), timeout=SOLVE):
            run.click()
        page.wait_for_timeout(500)
        page.route("**/api/**", gone)
        expect(run).to_be_visible(timeout=20_000)
        valid(page)
        expect(page.get_by_text("Đang hiện kết quả tốt nhất")).to_be_visible()
        expect(page.get_by_role("alert")).to_have_count(0)
        expect(page.locator(".toast")).to_have_count(0)
        assert float(rate(page).replace(",", ".")) > 50
        assert page.get_by_label("Phương án đang xem").locator("option").count() == 3
        shot(page, "mat-may-chu")
        assert saved(page, DATA, "free", True)["placements"]
        for name in "Sơ đồ cắt", "So sánh", "Kiểm tra", "Báo cáo", "Tổng quan":
            menu(page, name)
            page.wait_for_timeout(300)
            assert page.locator(".hint.alert").all_inner_texts() == [], name
        page.unroute("**/api/**")

        # No network here, and nobody wants to wait for it.
        with page.expect_response(spare(1), timeout=SOLVE):
            run.click()
        page.wait_for_timeout(500)
        page.route("**/api/**", lambda r: r.abort())
        page.get_by_role("button", name="Dừng xếp").click()
        expect(run).to_be_visible(timeout=10_000)
        valid(page)
        expect(page.locator(".hint.alert")).to_have_count(0)


def lost_queue(browser, url):
    """A queue whose server goes away: the file at work keeps its result, the next one
    keeps its place, and both can be used."""
    files = [
        dict(name=n, mimeType="application/json", buffer=json.dumps(DATA).encode())
        for n in ("mot.json", "hai.json")
    ]
    with visit(browser, url) as page:
        box = page.get_by_label("Hàng đợi", exact=True)
        line = lambda name: box.locator("tbody tr").filter(has_text=name)  # noqa: E731
        page.get_by_label("Thời gian", exact=True).select_option("30")
        rotation(page, "free")
        with page.expect_response(spare(1), timeout=SOLVE):
            page.get_by_label("Nhập mẫu cắt").set_input_files(files)
        page.wait_for_timeout(500)
        page.route("**/api/**", gone)
        expect(line("mot.json")).to_contain_text("Xong", timeout=20_000)
        expect(line("mot.json").locator("small")).to_contain_text("Dừng sớm")
        again = box.get_by_role("button", name="Chạy tiếp 1 tệp")
        expect(again).to_be_visible(timeout=100_000)
        expect(line("hai.json")).to_contain_text("Đang chờ")
        expect(box.locator(".danger")).to_have_count(0)
        expect(page.locator(".hint.alert")).to_have_count(0)
        shot(page, "mat-may-chu-hang-doi")
        with page.expect_download() as wait:
            page.get_by_label("Tải kết quả mot").click()
        out = json.loads(Path(wait.value.path()).read_text())
        assert not validate(load(DATA), out, "free")
        box.get_by_role("button", name="mot.json").click()
        valid(page)
        assert rate(page) in line("mot.json").inner_text()
        saved(page, DATA, "free", True)
        page.unroute("**/api/**")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        again.click()
        expect(line("hai.json")).to_contain_text("Xong", timeout=2 * SOLVE)
        valid(page)


def recut(browser, url):
    """Pieces on a flaw of the cloth are cut again from a small marker of their own."""
    with visit(browser, url) as page:
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)

        def spoil(at):
            page.locator(".recut-page .cut").nth(at).locator("polygon").click(
                force=True
            )

        rows = page.get_by_label("Mảnh cần cắt lại").locator("li")
        make = page.get_by_role("button", name=re.compile("sơ đồ cắt bù$"))
        # Without a ticket the list lives on this page.
        menu(page, "Cắt bù")
        spoil(0)
        expect(rows).to_have_count(1)
        spoil(0)
        expect(rows).to_have_count(0)
        spoil(0)
        spoil(2)
        expect(rows).to_have_count(2)
        make.click()
        small = page.get_by_label("Sơ đồ cắt bù 1", exact=True)
        # Two pieces of one kind are one piece on two layers.
        expect(small.locator(".cut").first).to_be_visible(timeout=SOLVE)
        assert small.locator(".cut").count() in (1, 2)
        with page.expect_download() as wait:
            small.get_by_role("button", name="SVG").click()
        assert Path(wait.value.path()).read_text().startswith("<")
        # A change of the list makes the small marker old.
        rows.first.get_by_role("button").click()
        expect(small.get_by_text("Danh sách lỗi đã đổi")).to_be_visible()
        expect(small.get_by_role("button", name="Đã cắt bù")).to_be_disabled()
        make.click()
        expect(small.locator(".cut")).to_have_count(1, timeout=SOLVE)
        small.get_by_role("button", name="Đã cắt bù").click()
        expect(rows).to_have_count(0)
        small.get_by_role("button", name="Hoàn tác").click()
        expect(rows).to_have_count(1)
        fits(page)
        shot(page, "cat-bu")

        # With a ticket the table and the web work on one list.
        if not (Path(__file__).parents[1] / "mobile/dist/index.html").exists():
            print("  bỏ qua điện thoại: chưa đóng gói app, chạy npm run app trước")
            return
        menu(page, "Tổng quan")
        page.get_by_role("button", name="Giao việc").click()
        page.get_by_role("button", name="Tạo mã QR").click()
        link = page.get_by_role("link", name="Mở phiếu").get_attribute("href")
        context = browser.new_context(
            is_mobile=True, has_touch=True, viewport={"width": 390, "height": 844}
        )
        phone = context.new_page()
        phone.set_default_timeout(15_000)
        phone.goto(link)
        expect(phone.get_by_text("Định mức bình quân")).to_be_visible()
        phone.get_by_role("tab", name="Sơ đồ").click()
        cloth = phone.get_by_label("Vùng vải")
        phone.wait_for_timeout(600)
        area = cloth.bounding_box()
        found = phone.get_by_label("Mảnh này bị lỗi vải, cần cắt bù")
        for x, y in ((0.5, 0.5), (0.3, 0.4), (0.6, 0.3), (0.4, 0.62)):
            phone.touchscreen.tap(
                area["x"] + x * area["width"], area["y"] + y * area["height"]
            )
            phone.wait_for_timeout(250)
            if found.count():
                break
        found.click()
        phone.get_by_label("Cần cắt bù mảnh này").click()
        expect(phone.get_by_label("Lập sơ đồ cắt bù")).to_be_visible()
        # The web hears of it at once.
        spoilt = page.get_by_role("button", name=re.compile("1 mảnh bị lỗi vải"))
        expect(spoilt).to_be_visible(timeout=15_000)
        spoilt.click()
        expect(rows).to_have_count(1)
        make.click()
        expect(small.locator(".cut")).to_have_count(1, timeout=SOLVE)
        # And the phone hears what the web did.
        cut = phone.get_by_label("Đã cắt bù", exact=True)
        expect(cut).to_be_visible(timeout=15_000)
        fits(phone)
        shot(phone, "app-cat-bu")
        cut.click()
        expect(phone.get_by_label("Hoàn tác", exact=True)).to_be_visible()
        expect(rows).to_have_count(0, timeout=15_000)
        expect(small.get_by_text("Đã cắt bù")).to_be_visible()
        context.close()


# Buttons that leave the page, start a long run or print are pressed in the other parts.
SKIP = "Nhập JSON|Mở kết quả|Mở camera|Chọn ảnh|In hoặc lưu|Mở phiếu|Xóa"


def press(browser, url):
    """Press every control of every page once. Each must react without an error."""
    pages = ["Tổng quan", "Sơ đồ cắt", "Cắt 3D", "Căn vải", "Thư viện mẫu"]
    pages += ["Cắt bù", "So sánh", "Kiểm tra", "Báo cáo", "Lịch sử"]
    find = """() => [...document.querySelectorAll('main button, main select')]
        .filter((e) => e.checkVisibility() && !e.disabled)
        .map((e) => e.getAttribute('aria-label') || e.innerText.trim() || e.title)"""
    silent, missed, count = [], [], 0
    with visit(browser, url) as page:
        page.add_init_script("window.print = () => {}")
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        state = """() => [document.querySelector('.shell').innerHTML,
            document.querySelector('dialog')?.innerHTML,
            window.saves ?? 0].join()"""
        page.on(
            "download",
            lambda _: page.evaluate("window.saves = (window.saves ?? 0) + 1"),
        )
        for name in pages:
            menu(page, name)
            page.wait_for_timeout(900)
            for i, label in enumerate(page.evaluate(find)):
                if re.search(SKIP, label):
                    continue
                menu(page, name)
                page.wait_for_timeout(60)
                same = page.evaluate(find)
                if label not in same and name == "Tổng quan":
                    # Back to the scope and the mode that have a result.
                    kind(page, "Cả đơn hàng")
                    rotation(page, "free")
                    page.wait_for_timeout(250)
                    same = page.evaluate(find)
                if label not in same and name == "Sơ đồ cắt":
                    # Another plan or marker may not have every size.
                    page.get_by_label("Phương án đang xem").select_option("0")
                    for tab in page.get_by_role("tab").all():
                        tab.click()
                        page.wait_for_timeout(250)
                        same = page.evaluate(find)
                        if label in same:
                            break
                if label not in same and "Làm nổi cỡ" in label:
                    # A new run may give this marker other sizes.
                    label = next((t for t in same if "Làm nổi cỡ" in t), label)
                if i >= len(same) or same[i] != label:
                    # The zoom button carries the present zoom as its name.
                    form = r"\d+%" if re.fullmatch(r"\d+%", label) else re.escape(label)
                    if "\n" in label:  # a card with numbers of the last run
                        form = re.escape(label.split("\n")[0]) + r"\n[\s\S]*"
                    i = next(
                        (n for n, t in enumerate(same) if re.fullmatch(form, t)), -1
                    )
                if i < 0:
                    missed.append(f"{name}: {label}")
                    continue
                item = page.locator(
                    "main button:visible:enabled, main select:visible:enabled"
                ).nth(i)
                before = page.evaluate(state)
                if item.evaluate("e => e.tagName") == "SELECT":
                    now = item.input_value()
                    other = item.evaluate(
                        "e => [...e.options].find((o) => o.value !== e.value && !o.disabled)?.value"
                    )
                    if other is None:
                        continue
                    if label in ("Mẫu cắt",):
                        continue
                    item.select_option(other)
                    page.wait_for_timeout(250)
                    if page.evaluate(state) == before and item.input_value() == now:
                        silent.append(f"{name}: {label}")
                else:
                    item.click()
                    page.wait_for_timeout(250)
                    chosen = (
                        item.get_attribute("aria-checked") if item.count() else None
                    )
                    # Resetting a view that is already at 100% changes nothing.
                    rest = chosen == "true" or label == "100%"
                    if page.evaluate(state) == before and not rest:
                        silent.append(f"{name}: {label}")
                count += 1
                stop = page.get_by_role("button", name="Dừng xếp")
                if stop.count():
                    # A short run may end between the look and the press.
                    with suppress(Error):
                        stop.first.click(timeout=2000)
                    expect(page.locator(".progress")).to_have_count(0, timeout=SOLVE)
                for close in ("Hủy", "Đóng phiếu", "Thoát toàn màn hình"):
                    button = page.get_by_role("button", name=close, exact=True)
                    if button.count():
                        button.first.click()
        print(f"  đã bấm {count} nút và ô chọn")
        assert not silent and not missed, (silent, missed)


def shot(page, name):
    """Pictures for a person to look at, only when a folder is given."""
    if folder := os.environ.get("SHOTS"):
        page.wait_for_timeout(300)
        page.screenshot(path=f"{folder}/{name}.png", full_page=True)


def width(browser, url):
    """The cloth may be narrower than the file says, never wider."""
    with visit(browser, url) as page:
        put(page, DATA)
        field = page.get_by_label("Khổ vải", exact=True)
        expect(field).to_have_value(str(DATA["W"]))
        # The exam fixes the width, so it takes one more press to change it.
        expect(field).to_have_attribute("readonly", "")
        page.get_by_role("button", name="Mở khóa khổ vải").click()
        # A width that no piece fits on is refused and nothing changes.
        field.fill("50")
        field.press("Enter")
        expect(page.get_by_role("alert").first).to_contain_text("rộng hơn khổ")
        expect(field).to_have_value(str(DATA["W"]))
        # A wider cloth is refused before anything is sent.
        run = page.get_by_role("button", name="Tối ưu", exact=True)
        field.fill(str(DATA["W"] + 1))
        expect(page.get_by_text("Lớn nhất")).to_be_visible()
        expect(run).to_be_disabled()
        less = DATA["W"] - 50.5
        field.fill(str(less).replace(".", ","))
        expect(run).to_be_enabled()
        field.press("Enter")
        expect(field).to_have_value(str(less).replace(".", ","))
        expect(page.get_by_label("Mẫu cắt", exact=True)).to_contain_text("khổ 849,5")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        run.click()
        valid(page)
        saved(page, {**DATA, "W": less}, "free", True)
        # Tối ưu right after typing waits for the new width, one press is enough.
        field.fill(str(DATA["W"] - 20))
        run.click()
        expect(page.get_by_role("button", name="Dừng xếp")).to_be_visible()
        valid(page)
        saved(page, {**DATA, "W": DATA["W"] - 20}, "free", True)
        fits(page)
        shot(page, "kho")
        # An empty field goes back to the file.
        field.fill("")
        field.press("Enter")
        expect(field).to_have_value(str(DATA["W"]))
        expect(page.get_by_label("Mẫu cắt", exact=True)).not_to_contain_text(" khổ ")


def number(text):
    """The first number of a Vietnamese text."""
    text = re.search(r"[−+-]?[\d.]+(,\d+)?", text)[0].replace("−", "-")
    return float(text.replace(".", "").replace(",", "."))


def knife(browser, url):
    """The way of the knife: numbers from the outlines, two films on one clock, 3D."""
    with visit(browser, url) as page:
        menu(page, "Tối ưu đường cắt")
        expect(page.get_by_text("Chưa có mẫu cắt")).to_be_visible()
        put(page, DATA)
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        menu(page, "Tối ưu đường cắt")
        sides = page.locator(".way-side")
        expect(sides).to_have_count(2, timeout=20_000)
        with page.expect_download() as wait:
            page.get_by_role("button", name="Xuất JSON").click()
        out = json.loads(Path(wait.value.path()).read_text())

        # The numbers on the screen, measured again here from the exported file.
        first = out["markers"][0]["marker_id"]
        shapes = [p["vertices"] for p in out["placements"] if p["marker_id"] == first]
        cut = sum(
            math.dist(a, b)
            for v in shapes
            for a, b in zip(v, v[1:] + v[:1], strict=True)
        )
        stats = page.locator(".way-stats dd")
        shown = [number(stats.nth(i).inner_text()) for i in range(4)]
        assert abs(shown[0] - cut / 1000) < 0.006, (shown, cut)
        assert shown[2] <= shown[1], shown
        assert abs(shown[3] - 100 * (1 - shown[2] / shown[1])) < 0.6, shown
        for side in sides.all():
            assert side.locator(".cut-now").count() == len(shapes)
            assert side.locator("svg.way-field").bounding_box()["width"] > 400
        moves = page.evaluate(
            """() => [...document.querySelectorAll('.way-moves')].map((g) =>
                [...g.querySelectorAll('line')].reduce((n, l) => n + Math.hypot(
                    l.x2.baseVal.value - l.x1.baseVal.value,
                    l.y2.baseVal.value - l.y1.baseVal.value) / 1000, 0))"""
        )
        assert abs(moves[0] - shown[1]) < 0.006 and abs(moves[1] - shown[2]) < 0.006

        # Every cut and move appears in turn, and both sides end complete.
        clock = page.get_by_label("Thời điểm mô phỏng")
        done = ".cut-now[data-done='1']"
        assert page.locator(done).count() == 0
        play = page.get_by_role("button", name="Phát", exact=True)
        play.click()
        page.wait_for_timeout(1200)
        page.get_by_role("button", name="Tạm dừng").click()
        middle = float(clock.input_value())
        assert middle > 0 and page.locator(done).count() > 0
        page.wait_for_timeout(200)
        assert float(clock.input_value()) == middle
        # The green line is really drawn as far as the knife has come.
        drawn = page.locator(done).first.evaluate(
            "e => [getComputedStyle(e).strokeDasharray, getComputedStyle(e).visibility]"
        )
        assert float(drawn[0].split("px")[0]) > 0 and drawn[1] == "visible", drawn
        shot(page, "duong-cat")
        clock.fill(clock.get_attribute("max"))
        expect(page.locator(done)).to_have_count(2 * len(shapes))
        clock.fill("0")
        expect(page.locator(done)).to_have_count(0)
        page.get_by_role("button", name="Chạy lại").click()
        page.get_by_label("Tốc độ phát").select_option("3")
        page.get_by_role("button", name="Tạm dừng").click()

        # Layers, other algorithms, a slower machine and the way home.
        page.get_by_label("Số thứ tự").check()
        expect(page.locator(".way-order text")).to_have_count(2 * len(shapes))
        page.get_by_label("Đường cắt", exact=True).uncheck()
        expect(page.locator(".way-cuts").first).to_be_hidden()
        page.get_by_label("Đường cắt", exact=True).check()
        page.get_by_label("Thuật toán sau").select_option("nearest")
        expect(sides.nth(1).locator("svg")).to_have_attribute(
            "aria-label", re.compile("Mảnh gần nhất: cắt")
        )
        slow = float(clock.get_attribute("max"))
        page.get_by_label("Tốc độ cắt").fill("100")
        assert float(clock.get_attribute("max")) > slow
        before = number(stats.nth(1).inner_text())
        page.get_by_label("Về gốc khi xong").check()
        expect(sides).to_have_count(2, timeout=20_000)
        assert number(stats.nth(1).inner_text()) > before
        shot(page, "duong-cat-2")
        fits(page)

        # The film follows the same order and can go back to the zigzag.
        page.get_by_label("Thuật toán sau").select_option("two_opt")
        page.get_by_role("button", name="Xem trong Cắt 3D").click()
        way = page.get_by_label("Đường dao")
        expect(way).to_have_value("after", timeout=20_000)
        canvas = page.locator(".player-view canvas")
        page.locator(".player-steps button").nth(2).click()
        expect(canvas).to_have_attribute("data-order", re.compile(r"\d"))
        best = canvas.get_attribute("data-order")
        assert sorted(map(int, best.split())) == list(range(len(shapes)))
        shot(page, "duong-cat-3d")
        way.select_option("before")
        if shown[2] < shown[1]:
            expect(canvas).not_to_have_attribute("data-order", best)
        way.select_option("after")
        expect(canvas).to_have_attribute("data-order", best)

        # The report carries the table of the whole plan.
        menu(page, "Báo cáo")
        table = page.locator(".report .way-table tfoot")
        expect(table).to_be_visible(timeout=SOLVE)
        shot(page, "duong-cat-bao-cao")
        for size in (820, 1180), (390, 844):
            page.set_viewport_size({"width": size[0], "height": size[1]})
            if size[0] < 1010:
                page.get_by_role("button", name="Menu", exact=True).click()
            menu(page, "Tối ưu đường cắt")
            expect(sides).to_have_count(2, timeout=20_000)
            page.wait_for_timeout(400)
            fits(page)
            shot(page, f"duong-cat-{size[0]}")


def replan(browser, url):
    """925 products are ordered, some are cut, then 50 more of XL are wanted."""
    with visit(browser, url) as page:
        menu(page, "Điều chỉnh kế hoạch")
        expect(page.get_by_text("Chưa có mẫu cắt")).to_be_visible()
        put(page, ORDER, "don-925.json")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_label("Số bộ tối đa").fill("4")
        page.get_by_role("button", name="Tối ưu", exact=True).click()
        valid(page)
        menu(page, "Điều chỉnh kế hoạch")
        page.get_by_role("button", name="Tạo phiếu cắt").click()
        facts = page.locator(".stats.six dd")
        expect(facts.first).to_contain_text("925", timeout=15_000)

        def read():
            return [int(number(t)) for t in facts.all_inner_texts()]

        def state(i, name):
            page.get_by_label(f"Trạng thái bàn {i}", exact=True).select_option(
                label=name
            )

        assert read() == [925, 925, 0, 0, 925, 0]
        state(1, "Đã cắt")
        expect(facts.nth(2)).not_to_have_text("0")
        app = (Path(__file__).parents[1] / "mobile/dist/index.html").exists()
        if app:
            # The table starts the second spread on the phone.
            page.get_by_role("button", name="Phát hành phiếu cắt").click()
            expect(page.locator("dialog .qr")).to_be_visible()
            page.get_by_role("button", name="Đóng", exact=True).click()
            token = page.evaluate("localStorage.getItem('sn-ticket')")
            context = browser.new_context(
                is_mobile=True, has_touch=True, viewport={"width": 390, "height": 844}
            )
            phone = context.new_page()
            phone.set_default_timeout(15_000)
            phone.goto(f"{url}/mobile/#ticket={token}")
            phone.get_by_role("tab", name="Tiến độ").click()
            phone.get_by_label("Bắt đầu bàn 2").first.click()
            expect(phone.get_by_label("Bỏ bắt đầu bàn 2").first).to_be_visible()
        else:
            print("  bỏ qua điện thoại: chưa đóng gói app, chạy npm run app trước")
            state(2, "Đang cắt")
        expect(facts.nth(3)).not_to_have_text("0")
        _, _, done, doing, need, _ = read()
        assert need == 925 - done - doing
        expect(page.locator("[data-decision=locked]")).to_have_count(2)

        # Every number follows the typing. A wrong one stops the buttons.
        field = page.get_by_label("Đơn mới cỡ XL")
        run = page.get_by_role("button", name="Tự động lập lại kế hoạch")
        field.fill("nhiều")
        expect(run).to_be_disabled()
        field.fill("250")
        assert read() == [925, 975, done, doing, 975 - done - doing, 0]
        for cells in page.locator(".amounts tbody tr").all():
            cell = [int(number(t)) for t in cells.locator("td.num").all_inner_texts()]
            order = int(cells.locator("input").input_value())
            first, cut, under, by, left, over = cell
            assert (by, left) == (order - first, max(0, order - cut - under))
            assert over == max(0, cut + under - order)
        expect(page.locator(".flow-bar .extra")).to_have_count(1)
        page.get_by_role("button", name="Xem trước thay đổi").click()
        pending = page.locator("[data-decision=stays], [data-decision=goes]")
        expect(pending.first).to_be_visible()
        fits(page)
        shot(page, "dieu-chinh-1")

        page.get_by_label("Thời gian lập lại").select_option("30")
        run.click()
        expect(page.get_by_role("button", name="Dừng tối ưu")).to_be_visible()
        cards = page.locator(".option")
        expect(cards.first).to_be_visible(timeout=2 * SOLVE)
        assert cards.count() >= 2, cards.all_inner_texts()
        expect(page.get_by_text("Khuyến nghị", exact=True)).to_be_visible()
        shot(page, "dieu-chinh-2")
        page.get_by_role("button", name="Xem chi tiết phương án").click()
        expect(page.locator("dialog .sheet-drawing").first).to_be_visible()
        shot(page, "dieu-chinh-chi-tiet")
        page.get_by_role("button", name="Đóng", exact=True).click()

        # The table goes on meanwhile: the old answer may not be used any more.
        token = page.evaluate("localStorage.getItem('sn-ticket')")
        state(2, "Đã cắt")
        expect(page.get_by_text("Số liệu đã đổi")).to_be_visible()
        apply = page.get_by_role("button", name="Áp dụng kế hoạch mới")
        expect(apply).to_be_disabled()
        run.click()
        expect(apply).to_be_enabled(timeout=2 * SOLVE)
        goes = page.locator("[data-decision=goes]").count()
        fresh = page.locator("[data-decision=new]").count()
        kept = page.locator("[data-decision=stays]").count()

        # Nothing changes before the user agrees.
        apply.click()
        page.get_by_role("button", name="Hủy").click()
        expect(page.get_by_text("Bản 1", exact=True)).to_be_visible()
        apply.click()
        shot(page, "dieu-chinh-hoi")
        page.get_by_role("button", name="Áp dụng", exact=True).click()
        slip = page.get_by_role("dialog", name="Phiếu cắt")
        expect(slip).to_contain_text("bản 2", timeout=20_000)
        shot(page, "dieu-chinh-phieu")
        page.get_by_role("button", name="Đóng", exact=True).click()
        assert page.locator("[data-decision]").count() == 2 + kept + fresh, goes
        assert read() == [925, 975, done + doing, 0, 975 - done - doing, 0]
        assert page.evaluate("localStorage.getItem('sn-ticket')") == token

        if app:
            # The phone finds the new plan by itself, under the same code.
            note = phone.get_by_text(re.compile("kế hoạch bản 2")).first
            expect(note).to_be_visible(timeout=45_000)
            fits(phone)
            shot(phone, "app-ban-2")
            context.close()

        page.get_by_role("button", name="Xem lịch sử thay đổi").click()
        expect(page.locator(".versions li")).to_have_count(2)
        page.get_by_role("button", name="Xem sơ đồ").last.click()
        expect(page.locator(".versions .sheet-drawing").first).to_be_visible()
        shot(page, "dieu-chinh-lich-su")
        page.get_by_role("button", name="Đóng", exact=True).click()

        # The knife over the plan of the ticket, then in 3D.
        page.get_by_role("button", name="Xem đường cắt").click()
        expect(page.get_by_label("Kế hoạch đang xem")).to_have_value("slip")
        expect(page.locator(".way-side")).to_have_count(2, timeout=20_000)
        page.get_by_role("button", name="Xem trong Cắt 3D").click()
        expect(page.locator(".player-label")).to_contain_text("Lớp")
        menu(page, "Điều chỉnh kế hoạch")

        # Less than what was cut: the rest is surplus and nothing more is cut.
        kept = 0
        for cells in page.locator(".amounts tbody tr").all():
            cut = int(number(cells.locator("td.num").nth(1).inner_text()))
            kept += min(cut, 10)
            cells.locator("input").fill(str(min(cut, 10)))
        expect(page.locator(".amounts .hint.alert")).to_contain_text("hàng dư")
        assert read()[4:] == [0, done + doing - kept], read()
        run.click()
        expect(page.locator(".option")).to_have_count(1, timeout=SOLVE)
        expect(page.locator(".option")).to_contain_text("Không cắt thêm")
        shot(page, "dieu-chinh-du")
        page.get_by_role("button", name="Về đơn đang chạy").click()
        expect(page.locator(".option")).to_have_count(0)
        assert read()[1] == 975

        # The ticket is still there after the page was opened again.
        page.reload()
        menu(page, "Điều chỉnh kế hoạch")
        expect(page.get_by_text("Bản 2", exact=True)).to_be_visible(timeout=15_000)
        for size in (1024, 768), (820, 1180), (390, 844):
            page.set_viewport_size({"width": size[0], "height": size[1]})
            page.wait_for_timeout(400)
            fits(page)
            shot(page, f"dieu-chinh-{size[0]}")
        page.set_viewport_size({"width": 1366, "height": 768})
        page.get_by_role("button", name="Chế độ tối").click()
        page.wait_for_timeout(400)
        shot(page, "dieu-chinh-toi")


PARTS = {
    **{m: lambda b, u, m=m: flow(b, u, m) for m in MODES},
    "single": single,
    "odd": odd,
    "sizes": sizes,
    "big": big,
    "phone": phone,
    "ticket": ticket,
    "cloth": cloth,
    "steady": steady,
    "film": film,
    "modes": modes,
    "trio": trio,
    "queue": queue,
    "lost": lost,
    "lost_queue": lost_queue,
    "advice": advice,
    "recut": recut,
    "overview": overview,
    "press": press,
    "width": width,
    "knife": knife,
    "replan": replan,
}

if __name__ == "__main__":
    names = sys.argv[1:] or list(PARTS)
    with tempfile.TemporaryDirectory() as folder, server(folder) as url:
        with sync_playwright() as playwright:
            browser = start(playwright)
            for name in names:
                began = time.time()
                PARTS[name](browser, url)
                print(f"{name}: đạt ({time.time() - began:.0f} giây)", flush=True)
            browser.close()
