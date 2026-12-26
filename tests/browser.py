"""The web in a real browser: open, nest, edit by hand, nest again, export.

    .venv/bin/python tests/browser.py              every part
    .venv/bin/python tests/browser.py odd phone    only these parts

Uses the installed Google Chrome, or the Chromium of Playwright when there is none.
"""

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import Error, expect, sync_playwright

sys.path.insert(0, str(Path(__file__).parents[1]))
from core.check import validate  # noqa: E402
from core.data import load  # noqa: E402
from tests.test_api import DATA  # noqa: E402

MODES = {
    "one_way": "Tất cả 1 chiều",
    "kit_one_way": "Mỗi bộ 1 chiều",
    "free": "Tự do",
}
SOLVE = 40_000
SOLID = ".cut[data-name=A]"  # its centre is always inside the piece
LIMITS, MARGIN = {"max_layers": 4}, {"top": 12, "bottom": 0}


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


def start(playwright):
    try:
        return playwright.chromium.launch(channel="chrome")
    except Error:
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


def valid(page):
    expect(page.locator(".mainboard .chip.mint")).to_be_visible(timeout=SOLVE)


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
        page.get_by_label("Chế độ quay").select_option(label=MODES[mode])
        page.get_by_label("Biên trên").fill("12")
        page.get_by_label("Số lớp tối đa").fill("4")
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu").click()
        expect(page.get_by_role("button", name="Dừng xếp")).to_be_visible()
        expect(
            page.get_by_role("radio", name=re.compile("Phương án"))
        ).not_to_have_count(0, timeout=SOLVE)
        valid(page)
        plans = page.get_by_role("radio", name=re.compile("Phương án"))
        note = page.get_by_text(re.compile("phương án"))
        assert plans.count() >= 3 or note.count(), "Dưới 3 phương án mà không nói lý do"
        expect(plans.first).to_be_checked()
        rates = [
            float(re.search(r"(\d+,\d+)\s*%", s).group(1).replace(",", "."))
            for s in plans.all_inner_texts()
        ]
        assert rates[0] == max(rates)
        expect(page.get_by_text("Đúng đơn")).to_be_visible()
        saved(page, DATA, mode, True, LIMITS, MARGIN)

        # Take a piece away: the message names the kit and the piece at once.
        piece = page.locator(SOLID).first
        name, kit = piece.get_attribute("data-name"), piece.get_attribute("data-set")
        piece.click()
        page.get_by_role("button", name="Bỏ mảnh").click()
        alert = page.locator(".issues")
        expect(alert).to_contain_text(re.compile(rf"bộ {kit}\b.*{name}"))
        expect(page.get_by_role("button", name="Xuất JSON")).to_be_disabled()
        # It stays on top when a new margin makes many other pieces wrong.
        page.get_by_label("Biên dưới").fill("60")
        expect(alert.locator("button").nth(1)).to_be_visible()
        expect(alert.locator("button").first).to_contain_text(
            f"thiếu 1 chi tiết {name}"
        )
        page.get_by_label("Biên dưới").fill("0")
        page.get_by_role("button", name="Hoàn tác").click()
        valid(page)

        # Drop a piece on another one, or outside the cloth: red while it moves.
        page.locator(SOLID).first.scroll_into_view_if_needed()
        area = page.locator(SOLID).first.bounding_box()
        x, y = area["x"] + area["width"] / 2, area["y"] + area["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 30, y, steps=4)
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
        expect(page.locator(".kits").get_by_text("Phần mềm đề xuất")).to_be_visible()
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
        page.get_by_role("button", name="Tối ưu").click()
        expect(page.locator(".cut").first).to_be_visible(timeout=SOLVE)
        page.get_by_role("button", name="Dừng xếp").click()
        expect(page.get_by_text("Đã dừng.")).to_be_visible(timeout=SOLVE)
        valid(page)
        out = saved(page, DATA, "free", False)
        assert len(out["placements"]) == 9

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
        expect(page.get_by_role("button", name="Tối ưu")).to_be_disabled()
        page.get_by_label("Số bộ tối đa").fill("2")

        page.get_by_label("Chiều dài bàn cắt").fill("100")  # too tight for any piece
        page.get_by_label("Thời gian", exact=True).select_option("10")
        page.get_by_role("button", name="Tối ưu").click()
        expect(alert).to_contain_text(re.compile("bàn|dài"), timeout=SOLVE)
        page.get_by_label("Chiều dài bàn cắt").fill("")
        page.get_by_role("button", name="Tối ưu").click()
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
        page.get_by_label("Số bộ cỡ S").fill("70")
        page.get_by_label("Thời gian", exact=True).select_option("5")
        page.get_by_role("button", name="Tối ưu").click()
        valid(page)
        expect(page.locator(".cut")).to_have_count(420)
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
        page.get_by_role("button", name="Tối ưu").click()
        valid(page)
        fits(page)
        page.locator(SOLID).first.tap()
        expect(page.get_by_role("button", name="Bỏ mảnh")).to_be_visible()
        fits(page)
        for name in [
            "Sơ đồ cắt",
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
        page.get_by_role("button", name="Tối ưu").click()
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
        page.get_by_role("button", name="Thu hồi phiếu").click()
        phone.reload()
        expect(phone.get_by_text(re.compile("thu hồi|hết hạn")).first).to_be_visible()
        context.close()


PARTS = {
    **{m: lambda b, u, m=m: flow(b, u, m) for m in MODES},
    "single": single,
    "odd": odd,
    "big": big,
    "phone": phone,
    "ticket": ticket,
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
