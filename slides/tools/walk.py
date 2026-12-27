"""Đi lần lượt qua các trang trong cùng một cửa sổ như người xem thật, chụp cả lúc đang chuyển trang.

Mở riêng từng trang thì không thấy được vật của trang trước còn sót lại, nên có thêm công cụ này.
python tools/walk.py [thư mục ra] [--tu 1] [--den 12] [--luc 0.3,0.7,1.2,5] [--co 1920x1080] [--lui]
Ghi ra mỗi trang một dải ảnh nhỏ, xếp theo thời gian từ trái sang phải.
"""

import argparse
import asyncio
import io
import os
import sys
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
URL = os.environ.get("SLIDES", "http://localhost:5180")
GPU = ["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--enable-gpu", f"--use-angle={'metal' if sys.platform == 'darwin' else 'd3d11'}", "--ignore-gpu-blocklist"]

async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", nargs="?", default=str(HERE / ".check/di"))
    ap.add_argument("--tu", type=int, default=1)
    ap.add_argument("--den", type=int, default=12)
    ap.add_argument("--luc", default="0.3,0.7,1.2,5")
    ap.add_argument("--co", default="1920x1080")
    ap.add_argument("--rong", type=int, default=900, help="bề rộng mỗi ảnh trong dải")
    ap.add_argument("--lui", action="store_true", help="đi lùi bằng phím mũi tên trái")
    a = ap.parse_args()
    w, h = map(int, a.co.split("x"))
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    times = [float(x) for x in a.luc.split(",")]
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(channel="chrome", args=GPU)
        page = await browser.new_page(viewport={"width": w, "height": h})
        page.on("pageerror", lambda e: print("LỖI", str(e)[:400]))
        start, stop, step = (a.den, a.tu, -1) if a.lui else (a.tu, a.den, 1)
        await page.goto(f"{URL}/?tay#slides/{start}")
        await page.wait_for_timeout(3500)
        for n in range(start + step, stop + step, step):
            await page.keyboard.press("ArrowLeft" if a.lui else "ArrowRight")
            shots, t0 = [], asyncio.get_event_loop().time()
            for t in times:
                await asyncio.sleep(max(0, t - (asyncio.get_event_loop().time() - t0)))
                shots.append(Image.open(io.BytesIO(await page.screenshot(type="jpeg", quality=80))))
            th = round(a.rong * h / w)
            strip = Image.new("RGB", (a.rong * 2 + 8, (th + 8) * ((len(shots) + 1) // 2)), "#888")
            for i, s in enumerate(shots):
                strip.paste(s.resize((a.rong, th), Image.LANCZOS), ((i % 2) * (a.rong + 8), (i // 2) * (th + 8)))
            strip.save(out / f"{'lui' if a.lui else 'toi'}-{n:02d}.jpg", quality=85)
        await browser.close()

asyncio.run(main())
