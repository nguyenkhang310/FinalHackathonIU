"""Chụp các trang để xem lại bằng mắt.

python tools/shots.py [thư mục ra] [--trang 1,4,7] [--co 1920x1080] [--cho 6] [--giam] [--khong-webgl] [--thumbs]
--thumbs: ghi ảnh cho mục lục và chế độ đọc vào public/thumbs, chạy lại sau khi sửa hình một trang.
"""

import argparse
import asyncio
import os
import re
import sys
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
URL = os.environ.get("SLIDES", "http://localhost:5180")
IDS = re.findall(r'^    id: "([^"]+)", group', (HERE / "src/content.ts").read_text("utf-8"), re.M)
GPU = ["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--enable-gpu", f"--use-angle={'metal' if sys.platform == 'darwin' else 'd3d11'}", "--ignore-gpu-blocklist"]
# Lúc hình của trang trông đầy đủ nhất, tính bằng giây sau khi mở.
MOMENT = {"bia": 7, "co-so-ly-thuyet": 14, "hanh-trinh": 19, "ba-con-so": 7, "tach-chong": 12, "chia-don": 10, "nhieu-nhan": 9, "demo-thuat-toan": 9, "demo-3d": 14, "demo-chuc-nang": 9, "demo-app": 11, "ket": 6}


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", nargs="?", default=str(HERE / ".check"))
    ap.add_argument("--trang", default="")
    ap.add_argument("--co", default="1920x1080")
    ap.add_argument("--cho", type=float, default=0, help="chờ bao nhiêu giây, mặc định theo từng trang")
    ap.add_argument("--thumbs", action="store_true")
    ap.add_argument("--giam", action="store_true", help="bật giảm chuyển động")
    ap.add_argument("--khong-webgl", action="store_true", help="giả làm máy không có WebGL 2")
    a = ap.parse_args()
    w, h = map(int, a.co.split("x"))
    out = HERE / "public/thumbs" if a.thumbs else Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    pages = [int(x) for x in a.trang.split(",")] if a.trang else range(1, len(IDS) + 1)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(channel="chrome", args=GPU)
        gate = asyncio.Semaphore(2)  # dựng nhiều trang 3D cùng lúc thì hình chạy chậm, ảnh chụp ra dở dang

        async def shoot(n):
            async with gate:
                ctx = await browser.new_context(viewport={"width": w, "height": h}, locale="vi-VN", reduced_motion="reduce" if a.giam else "no-preference")
                if a.khong_webgl:
                    await ctx.add_init_script("const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...r) { return /webgl/.test(k) ? null : g.call(this, k, ...r) }")
                page = await ctx.new_page()
                page.on("console", lambda m: m.type in ("error", "warning") and print(n, m.type, m.text[:300]))
                page.on("pageerror", lambda e: print(n, "LỖI", str(e)[:600]))
                await page.goto(f"{URL}/?tay#slides/{n}")
                name = IDS[n - 1]
                await page.wait_for_timeout(int((a.cho or MOMENT.get(name, 4.5)) * 1000))
                png = out / f"{n:02d}-{name}.png"
                await page.screenshot(path=str(png))
                await ctx.close()
                if a.thumbs:
                    Image.open(png).convert("RGB").resize((960, 540), Image.LANCZOS).save(out / f"{name}.webp", quality=82)
                    png.unlink()

        await asyncio.gather(*(shoot(n) for n in pages))
        await browser.close()


asyncio.run(main())
