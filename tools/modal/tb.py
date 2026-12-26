"""Điểm như Ban giám khảo chấm: trung bình cộng hiệu suất mọi ô (tệp × chế độ), từng chế độ, tệp thấp nhất.
Ô hỏng tính 0. Nhiều lượt thì lấy trung bình các lượt của từng ô trước.

  python tools/modal/tb.py .cache/modal/*.csv"""
import csv
import sys
from collections import defaultdict

csv.field_size_limit(10**9)
for path in sys.argv[1:]:
    cells = defaultdict(list)
    for r in csv.DictReader(open(path, encoding="utf-8")):
        cells[r["who"], r["mode"], r["file"]].append(float(r["efficiency"]) if r["ok"] == "True" else 0)
    print(path)
    for who in dict.fromkeys(k[0] for k in cells):
        text, every = f"  {who[:44]:45}", []
        for m in ("one_way", "kit_one_way", "free"):
            v = {k[2]: sum(x) / len(x) for k, x in cells.items() if k[0] == who and k[1] == m}
            if v:
                low = min(v, key=v.get)
                text += f"{m} {sum(v.values()) / len(v):.2f} (thấp nhất {low[:10]} {v[low]:.1f}) | "
                every += v.values()
        print(text + f"trung bình {sum(every) / len(every):.2f}")
