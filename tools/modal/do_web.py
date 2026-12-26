"""Đo điểm cả đơn hàng ngay trên trang web đang chạy, đúng những gì người dùng bấm.

  python tools/modal/do_web.py https://<địa chỉ web>

Mỗi ô là một (tệp, chế độ): đọc tệp, gửi lượt tính 190 giây, chờ xong, xuất JSON rồi kiểm tra lại
bản xuất bằng core/check.py trên máy này. Điểm là trung bình cộng mọi ô, ô hỏng tính 0. CSV cùng
cột với do_modal.py nên tb.py đọc được. Cần numpy, shapely (có sẵn trong .venv)."""

import argparse
import csv
import http.cookiejar
import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import mean

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO))

from core.check import validate  # noqa: E402
from core.data import MODES, load  # noqa: E402
from core.metrics import metrics  # noqa: E402

WAIT = 1800  # giây chờ máy chủ bận hoặc mạng rớt


class Browser:
    """Một trình duyệt: có cookie riêng, vì mỗi trình duyệt chỉ tính một lượt một lúc."""

    def __init__(self, url):
        self.url = url.rstrip("/")
        jar = urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        self.open = urllib.request.build_opener(jar).open
        self.info = self.ask("info")

    def ask(self, path, body=None, text=False):
        data = None if body is None else json.dumps(body).encode()
        head = {"Content-Type": "application/json"}
        until = time.monotonic() + WAIT
        while time.monotonic() < until:
            try:
                req = urllib.request.Request(f"{self.url}/api/{path}", data, head)
                with self.open(req, timeout=60) as r:
                    out = r.read().decode()
                return out if text else json.loads(out)
            except urllib.error.HTTPError as e:
                if e.code != 429:  # 429: máy đang bận, chờ rồi gửi lại
                    raise RuntimeError(f"{e.code} {e.read().decode()[:300]}") from e
            except OSError as e:  # mạng ở nhà rớt: lượt tính trên máy chủ vẫn chạy
                print("mất mạng, thử lại:", repr(e)[:90], file=sys.stderr)
            time.sleep(5)
        raise RuntimeError("máy chủ bận hoặc mất mạng quá lâu")


def cell(url, name, text, mode, seconds, limits):
    row = dict(who=f"web {seconds:g}s", file=name, mode=mode, rep=0, kits="", ok=False)
    row |= dict(note="", seconds=0, area=0, cloth=0, efficiency=0)
    try:
        web = Browser(url)
        data = web.ask("inspect", {"text": text})["data"]
        settings = dict(mode=mode, limits=limits)
        body = dict(kind="plan", name=name, data=data, settings=settings, seconds=seconds)
        begin = time.monotonic()
        job = web.ask("jobs", body)["id"]
        while True:
            time.sleep(2)
            now = web.ask(f"jobs/{job}?rev=0")
            if now["status"] not in ("queued", "running"):
                break
        row["seconds"] = time.monotonic() - begin
        now = web.ask(f"jobs/{job}")
        if now["status"] != "done":
            raise RuntimeError(now["error"])
        plans, good = now["result"]["plans"], load(json.loads(text))
        ask = dict(data=data, settings=settings)
        files = [web.ask("export", {**ask, "result": p["result"]}, True) for p in plans]
        errors = [e for f in files for e in validate(good, json.loads(f), mode, None, limits, None)]
        best = metrics(good, json.loads(files[0]), 0)
        row["efficiency"], row["cloth"] = best["efficiency"], best["fabric"] * 1000 * good["W"]
        row["area"] = row["efficiency"] * row["cloth"] / 100
        row["ok"], row["note"] = not errors, "; ".join(errors[:1])
        row["kits"] = f"{len(set(files))} phương án"
    except Exception as e:  # noqa: BLE001 - một ô hỏng không dừng cả lượt đo
        row["note"] = str(e)[:300]
    print(f"{name[:24]:24} {mode:12} {row['efficiency']:6.2f} {row['seconds']:6.1f} giây {row['kits']} {row['note']}", flush=True)
    return row


def main():
    p = argparse.ArgumentParser()
    p.add_argument("url")
    p.add_argument("--seconds", type=float, default=190)
    p.add_argument("--cases", default="", help="tiền tố tên tệp, cách nhau dấu phẩy")
    p.add_argument("--modes", default=",".join(MODES))
    p.add_argument("--layers", type=int, default=80)
    p.add_argument("--table", type=float, default=8000, help="0 = để trống các giới hạn")
    p.add_argument("--at-once", type=int, default=11, help="số trình duyệt cùng lúc")
    p.add_argument("--name", default="web")
    a = p.parse_args()
    limits = dict(max_layers=a.layers, max_length=a.table) if a.table else {}
    files = [f for f in sorted((REPO / "data/final").glob("*.json"))
             if any(f.stem.startswith(c) for c in a.cases.split(","))]
    tasks = [(a.url, f.stem, f.read_text(encoding="utf-8-sig"), m, a.seconds, limits)
             for f in files for m in a.modes.split(",")]
    with ThreadPoolExecutor(a.at_once) as pool:
        rows = list(pool.map(lambda t: cell(*t), tasks))
    out = REPO / ".cache/modal" / f"{time.strftime('%d%m-%H%M%S')}-{a.name}.csv"
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    for m in a.modes.split(","):
        print(f"{m:12} {mean(r['efficiency'] if r['ok'] else 0 for r in rows if r['mode'] == m):.2f}")
    print(f"trung bình   {mean(r['efficiency'] if r['ok'] else 0 for r in rows):.2f}")
    print(f"hỏng {sum(not r['ok'] for r in rows)}/{len(rows)}, lâu nhất {max(r['seconds'] for r in rows):.1f} giây (gồm mở máy)\nghi {out}")


if __name__ == "__main__":
    main()
