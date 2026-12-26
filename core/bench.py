"""Compare the members' algorithms on the same markers, ranked like the exam.

npm run bench -- tv4_trang                        11 files x 3 modes, 20 s each
npm run bench -- tv4_trang start --cases Z80252,228 --modes one_way --seconds 10
npm run bench -- all --seconds 60 --workers 2     the round that picks the winner
npm run bench -- tv4_trang --plan                 whole orders with three plans"""

import argparse
import csv
import os
import time
import traceback
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .data import FINAL, MODES, kit_areas, load
from .nest import MEMBERS, algorithm, planner, run
from .plan import make_plans
from .start import build

OUT = Path(__file__).resolve().parents[1] / ".cache/bench"


def ratio_for(order, kits):
    """Share `kits` over the sizes in proportion to the order."""
    kits, total = max(kits, len(order)), sum(order.values())
    out = dict.fromkeys(order, 1)
    for _ in range(kits - len(order)):
        s = max(order, key=lambda s: order[s] / total * kits - out[s])
        out[s] += 1
    return out


def one(task):
    who, path, mode, seconds, kits, whole = task
    data = load(path)
    row = dict(who=who, file=Path(path).stem, mode=mode, kits="", ok=False, note="")
    begin = time.monotonic()
    area = sum(a * data["order"][s] for s, a in kit_areas(data).items())
    fabric = 0
    try:
        if whole:
            make = planner(who, data, {}) or make_plans
            plans = make(data, algorithm(who), mode=mode, seconds=seconds)
            if plans:
                row["ok"], row["note"] = (
                    not plans[0]["errors"],
                    f"{len(plans)} phương án",
                )
                row["kits"] = plans[0]["suggested"]["max_sets"]
                fabric = plans[0]["metrics"]["fabric"] * 1000
        else:
            ratio = ratio_for(data["order"], kits)
            row["kits"] = "-".join(str(ratio.get(s, 0)) for s in data["order"])
            out = run(algorithm(who), data, ratio, mode, seconds=seconds)
            row["ok"], row["note"] = out["ok"], "; ".join(out["errors"][:1])
            if out["ok"]:
                # Weigh the marker as if it alone covered the area of the order.
                fabric = area / data["W"] / (out["efficiency"] / 100)
    except Exception as e:
        row["note"] = f"{type(e).__name__}: {e}"
        traceback.print_exc()
    row["seconds"] = time.monotonic() - begin
    row["area"], row["cloth"] = area, fabric * data["W"]
    row["efficiency"] = 100 * area / row["cloth"] if row["ok"] else 0
    return row


def summary(rows):
    good = [r for r in rows if r["ok"]]
    cloth = sum(r["cloth"] for r in good)
    share = 100 * sum(r["area"] for r in good) / cloth if cloth else 0
    return len(rows) - len(good), share, sum(r["seconds"] for r in rows)


def main():
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ap.add_argument("who", nargs="+", help="all, start, " + ", ".join(MEMBERS))
    ap.add_argument("--cases", help="tên tệp, cách nhau bằng dấu phẩy")
    ap.add_argument("--modes", default=",".join(MODES))
    ap.add_argument("--seconds", type=float, default=20)
    ap.add_argument("--kits", type=int, default=8, help="số bộ trên một sơ đồ")
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) // 2))
    ap.add_argument("--plan", action="store_true", help="đo cả đơn hàng")
    a = ap.parse_args()
    names = ["start", *MEMBERS] if a.who == ["all"] else a.who
    files = sorted(FINAL.glob("*.json"))
    if a.cases:
        wanted = a.cases.split(",")
        files = [f for f in files if any(f.stem.startswith(w) for w in wanted)]
    if not files:
        raise SystemExit("Không có dữ liệu. Chạy npm run data, hoặc xem lại --cases.")
    build()
    tasks = [
        (who, str(f), mode, a.seconds, a.kits, a.plan)
        for f in files
        for mode in a.modes.split(",")
        for who in names
    ]
    guess = len(tasks) * a.seconds / a.workers / 60
    print(f"{len(tasks)} lượt, khoảng {guess:.1f} phút\n", flush=True)
    rows = []
    with ProcessPoolExecutor(a.workers) as pool:
        for r in pool.map(one, tasks):
            rows.append(r)
            text = f"{r['efficiency']:6.2f}%" if r["ok"] else "KHÔNG ĐẠT"
            print(
                f"{r['who']:10} {r['file'][:16]:16} {r['mode']:12} {r['kits']!s:8}"
                f" {text} {r['seconds']:6.1f}s {r['note'][:70]}",
                flush=True,
            )
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{time.strftime('%d%m-%H%M%S')}-{'-'.join(names)[:60]}.csv"
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, rows[0])
        w.writeheader()
        w.writerows(rows)
    table = []
    for who in names:
        mine = [r for r in rows if r["who"] == who]
        by_mode = [
            summary([r for r in mine if r["mode"] == m])[1] for m in a.modes.split(",")
        ]
        table.append((who, *summary(mine), by_mode))
    table.sort(key=lambda t: (t[1], -t[2], t[3]))
    print("\nXếp hạng theo đề: ít lỗi hơn, hiệu suất chung cao hơn, rồi tới thời gian")
    print(
        f"{'':10} {'lỗi':>4} {'chung':>8} {'giây':>7}  " + "  ".join(a.modes.split(","))
    )
    for who, bad, share, secs, modes in table:
        print(
            f"{who:10} {bad:4} {share:7.2f}% {secs:7.0f}  "
            + "  ".join(f"{m:.2f}%" for m in modes)
        )
    print(f"\nĐã ghi {out.relative_to(OUT.parents[1])}")


if __name__ == "__main__":
    main()
