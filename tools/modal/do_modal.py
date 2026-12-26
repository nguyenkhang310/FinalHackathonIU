"""Đo cả đơn hàng trên Modal, đúng đường của web (core/jobs.solve_plan), để cả nhóm ra cùng số.

Chạy từ gốc repo, sau `npm run data` và `pip install modal` + `modal token new`:

  modal run tools/modal/do_modal.py --who "web:8" --seconds 190 --limits "btc 1500" --reps 2 --name moc-190

--who      các bản cần đo, cách nhau dấu phẩy. "web:8" = đường của web, 8 nhân (TV3_WORKERS=8).
           "core:4" = core/plan.py, "tv3:4" = algorithms/tv3_nghia/plan.py.
           Thêm biến môi trường sau dấu chấm phẩy: "web:8;B=main". Lấy mã từ cây khác sau @: "web:8;B=thu@../cay-khac".
--seconds  thời gian cho cả đơn ở MỘT chế độ. Mỗi tệp tối đa 10 phút cho 3 chế độ thì dùng 190.
--limits   một khóa trong LIMITS bên dưới. "btc 1500" = 80 lớp, bàn 8 m, khổ của tệp; "btc" = thêm giảm khổ 1450.
--data     thư mục tệp JSON đề, mặc định data/final. --cases "228,9968" chọn tệp theo tiền tố.
--reps     số lượt; lượt k dùng hạt giống khác (--base đổi lượt bắt đầu).

Mỗi máy Modal chạy một (tệp, chế độ, lượt) và lần lượt mọi bản trong --who, đảo thứ tự theo lượt,
nên máy nhanh hay chậm không làm lệch phép so. Số tuyệt đối khác máy nhà; chỉ so trong cùng lượt đo.
Kết quả ghi vào .cache/modal/<ngày-giờ>-<name>.csv. Tính điểm như Ban giám khảo: python tools/modal/tb.py <csv>."""

import csv
import hashlib
import io
import json
import os
import subprocess
import sys
import tarfile
import time
from pathlib import Path

import modal

app = modal.App("shipcode-do")
vol = modal.Volume.from_name("shipcode-do", create_if_missing=True)
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("g++", "procps")
    .pip_install("numpy==2.5.5", "shapely==2.2.0", "scipy==1.18.1", "pydantic", "lightgbm==4.6.0")
    .env({"OPENBLAS_NUM_THREADS": "1", "OMP_NUM_THREADS": "1"})
)
# Máy trên Modal không cùng loại CPU, nên không dùng -march=native.
FLAGS = "-std=c++17 -O3 -ffast-math -march=x86-64-v3"
BUILDS = {f"baseline/{m}/.cache/{out}": f"baseline/{m}/engine/{src}"
          for m in ("one_way", "two_way") for src, out in (("nest.cpp", "nest"), ("lane/nest.cpp", "nest-lane"))}
BUILDS |= {".cache/tv3/press": "algorithms/tv3_nghia/engine/press.cpp", ".cache/tv2_hoang/press": "algorithms/tv2_hoang/press.cpp",
           ".cache/tv3/place": "algorithms/tv3_nghia/place.cpp", ".cache/tv3/nest": "algorithms/tv3_nghia/engine/nest.cpp"}
EXACT = "-std=c++17 -O3 -ffp-contract=off -fno-math-errno -fno-trapping-math -pthread -march=x86-64-v3"
OWN = {".cache/tv2_hoang/press": EXACT, ".cache/tv3/press": EXACT}
# max_length dạng số thực là số lần (diện tích bộ lớn nhất ÷ khổ); "dai" là mm; "kho" là khổ giảm.
LIMITS = {"btc": dict(max_layers=80, dai=8000, kho=1450), "btc 1500": dict(max_layers=80, dai=8000), "khong": {},
          "2 bo": dict(max_sets=2), "3 bo": dict(max_sets=3), "ban 2.2 bo": dict(max_length=2.2 / .75)}
# Trên máy Modal tệp này nằm ngay ở /root, không có gốc repo.
REPO = Path("/root") if Path(__file__).parent == Path("/root") else Path(__file__).resolve().parents[2]


@app.function(image=image, cpu=4, memory=4096, timeout=600, volumes={"/vol": vol})
def compile_all(key, code):
    done = Path(f"/vol/{key}.tar")
    if done.exists():
        return "đã biên dịch từ trước"
    root = Path(f"/tmp/{key}")
    tarfile.open(fileobj=io.BytesIO(code)).extractall(root, filter="data")
    jobs = []
    for out, src in BUILDS.items():
        if (root / src).exists():
            (root / out).parent.mkdir(parents=True, exist_ok=True)
            jobs.append((src, subprocess.Popen(["g++", *OWN.get(out, FLAGS).split(), src, "-o", out], cwd=root, stderr=subprocess.PIPE, text=True)))
    for src, j in jobs:
        err = j.communicate()[1]
        if j.returncode:
            raise RuntimeError(f"{src}: {err[-1500:]}")
    with tarfile.open(done, "w") as t:
        t.add(root, arcname=".")
    vol.commit()
    return f"biên dịch {len(jobs)} chương trình"


@app.function(image=image, memory=2048, timeout=3000, volumes={"/vol": vol}, max_containers=100, single_use_containers=True)
def group(task):
    """Mọi bản trên cùng một (tệp, chế độ, lượt), mỗi bản một tiến trình Python riêng."""
    rows = []
    for who in task["who"] if task["rep"] % 2 == 0 else task["who"][::-1]:
        root = Path(f"/tmp/{who['key']}")
        if not root.exists():
            tarfile.open(f"/vol/{who['key']}.tar").extractall(root, filter="data")
            now = time.time()
            for out in BUILDS:  # để mã không tự biên dịch lại vì giờ tệp
                if (root / out).exists():
                    os.utime(root / out, (now, now))
        env = {**os.environ, "TV3_WORKERS": str(who["workers"]), "PRESS_THREADS": str(who["workers"]), "PRESS_SEED": str(100 * task["rep"] + 1),
               **who["env"], "PYTHONPATH": os.pathsep.join([str(root), *filter(None, sys.path)])}
        p = subprocess.run([sys.executable, __file__, "--child"], cwd=root, input=json.dumps({**task, "who": who}), capture_output=True, text=True, env=env)
        try:
            rows.append(json.loads([x for x in p.stdout.splitlines() if x.startswith('{"who"')][-1]))  # HiGHS in thêm chữ ra stdout
        except (IndexError, ValueError):
            rows.append(dict(who=who["label"], file=task["name"], mode=task["mode"], rep=task["rep"], kits="", ok=False,
                             note=f"mã {p.returncode} " + p.stderr[:2500] + " | " + p.stdout[-300:], seconds=0, area=0, cloth=0, efficiency=0))
    Path(task["save"]).parent.mkdir(parents=True, exist_ok=True)  # mạng rớt thì vẫn đọc lại được từ kho
    Path(task["save"]).write_text(json.dumps(rows))
    vol.commit()
    return rows


def collect(calls, folder, total):
    """Kết quả của mọi máy. Mạng rớt thì chờ rồi đọc lại từ kho trên Modal."""
    try:
        return [r for g in calls for r in g]
    except Exception as e:  # noqa: BLE001
        print("rớt mạng, đọc lại từ kho:", repr(e)[:200], flush=True)
    seen, last, files = 0, time.time(), []
    while seen < total and time.time() - last < 1500:
        time.sleep(20)
        try:
            files = [f.path for f in vol.listdir(folder)]
        except Exception:  # noqa: BLE001
            continue
        if len(files) > seen:
            seen, last = len(files), time.time()
    print(f"lấy lại {seen}/{total} máy", flush=True)
    return [r for f in files for r in json.loads(b"".join(vol.read_file(f)))]


def child():
    """Chạy trên máy Modal: một bản, một (tệp, chế độ, lượt)."""
    import importlib
    t = json.load(sys.stdin)
    import algorithms.tv3_nghia.algorithm as tv3
    from core.data import kit_areas, load
    from core.nest import algorithm

    data, who = load(t["data"]), t["who"]
    sizes = list(data["order"])
    area = sum(a * data["order"][s] for s, a in kit_areas(data).items())
    first = tv3.Race.__init__

    def init(self, *a, **k):  # mỗi lượt một dãy hạt giống khác
        first(self, *a, **k)
        self.seed += 1000000 * t["rep"]
    tv3.Race.__init__ = init

    began = time.monotonic()
    limits = dict(LIMITS[t["limits"]]) if t.get("limits") else {}
    data["W"] = min(data["W"], limits.pop("kho", data["W"]))
    if "max_length" in limits:
        limits["max_length"] = round(limits["max_length"] * max(kit_areas(data).values()) / data["W"])
    if "dai" in limits:
        limits["max_length"] = limits.pop("dai")
    if who["name"] == "web":  # đúng đường của web: core/jobs.py thử lại với ít bộ hơn khi thiếu phương án
        os.environ["ALGORITHM"] = "tv3_nghia"
        jobs = importlib.import_module("core.jobs")
        try:
            plans = jobs.solve_plan(data, jobs.Settings(mode=t["mode"], limits=limits), t["seconds"], lambda **k: None, lambda: False)["plans"]
        except jobs.DataError as e:
            print("web:", e, file=sys.stderr)
            plans = []
        for p in plans:
            p["errors"] = jobs.validate(data, p["result"], t["mode"], None, limits, None)
    else:
        planner = importlib.import_module("core.plan" if who["name"] == "core" else "algorithms.tv3_nghia.plan")
        plans = planner.make_plans(data, algorithm("tv3_nghia"), limits=limits, mode=t["mode"], seconds=t["seconds"])
    took = time.monotonic() - began
    best = plans[0] if plans else dict(errors=["không có phương án"], metrics={})
    good = bool(plans) and not any(p["errors"] for p in plans)
    cloth = best["metrics"].get("fabric", 0) * 1000 * data["W"]
    sets = {}
    for p in best.get("result", {}).get("placements", []):
        sets.setdefault(p["marker_id"], {})[p["set_id"]] = p["size"]
    lay = {m["marker_id"]: sum(m["spreads"]) for m in best.get("result", {}).get("markers", [])}
    many = len({json.dumps(p["result"], sort_keys=True) for p in plans if not p["errors"]})
    # "3 phương án; 7x0-15-0-0" = 3 phương án khả thi, phương án đầu trải 7 lớp một sơ đồ 0 S, 15 M, 0 L, 0 XL.
    note = f"{many} phương án; " + " + ".join(f"{lay[m]}x" + "-".join(str(list(v.values()).count(x)) for x in sizes) for m, v in sorted(sets.items()))
    print("\n" + json.dumps(dict(who=who["label"], file=t["name"], mode=t["mode"], rep=t["rep"], kits=note, ok=good, note="; ".join(best["errors"][:1]),
                          seconds=took, area=area, cloth=cloth, efficiency=100 * area / cloth if cloth else 0)))


def pack(src):
    """core, algorithms, baseline, models/ratio của một cây mã, kèm mã băm để biên dịch một lần."""
    buf = io.BytesIO()
    skip = {".cache", "__pycache__", ".venv", "node_modules"}
    with tarfile.open(fileobj=buf, mode="w") as t:
        for top in ("core", "algorithms", "baseline", "models/ratio"):
            for f in sorted(Path(src, top).rglob("*")):
                if f.is_file() and not skip & set(f.parts[len(Path(src).parts):]):
                    info = tarfile.TarInfo(f.relative_to(src).as_posix())
                    body = f.read_bytes()
                    info.size = len(body)
                    t.addfile(info, io.BytesIO(body))
    code = buf.getvalue()
    return hashlib.sha256(code + FLAGS.encode() + str(OWN).encode()).hexdigest()[:16], code


def summary(rows, labels):
    """Điểm như Ban giám khảo: trung bình cộng hiệu suất mọi ô (tệp × chế độ), từng lượt."""
    from statistics import mean
    for i, a in enumerate(labels):
        mine = [r for r in rows if r["who"] == a]
        print(f"[{i}] {a}")
        for rep in sorted({r["rep"] for r in mine}):
            part = [r for r in mine if r["rep"] == rep]
            by = {m: mean(r["efficiency"] if r["ok"] else 0 for r in part if r["mode"] == m) for m in dict.fromkeys(r["mode"] for r in part)}
            print(f"    lượt {rep}: " + "  ".join(f"{m} {v:.2f}" for m, v in by.items()) + f"  | trung bình {mean(r['efficiency'] if r['ok'] else 0 for r in part):.2f}")
        bad = [r for r in mine if not r["ok"]]
        short = sum(int((r["kits"] or "0").split()[0]) < 3 for r in mine)
        print(f"    hỏng {len(bad)}/{len(mine)}, chưa đủ 3 phương án {short}, lâu nhất {max(r['seconds'] for r in mine):.1f} giây")
        for r in bad:
            print("    !", r["file"], r["mode"], r["note"][:300])


@app.local_entrypoint()
def main(who: str = "web:8", seconds: float = 190, limits: str = "btc 1500", reps: int = 1, base: int = 0, data: str = "",
         cases: str = "", modes: str = "one_way,kit_one_way,free", name: str = "", per: int = 2):
    begin, algos, trees = time.time(), [], {}
    if limits not in LIMITS:
        raise SystemExit(f"--limits phải là một trong: {', '.join(LIMITS)}")
    for w in who.split(","):
        spec, _, tree = w.partition("@")
        spec, *sets = spec.split(";")
        env = dict(x.split("=", 1) for x in sets)
        kind, _, n = spec.partition(":")
        tree = str(Path(tree).resolve() if tree else REPO)
        trees.setdefault(tree, pack(tree))
        rev = subprocess.run(["git", "-C", tree, "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
        dirty = subprocess.run(["git", "-C", tree, "status", "--porcelain", "-uno", "algorithms", "core"], capture_output=True, text=True).stdout.strip()
        label = f"{spec}@{rev}{'+' if dirty else ''}" + "".join(f" {k}={v}" for k, v in env.items())
        algos.append(dict(name=kind, label=label, workers=int(n or 1), key=trees[tree][0], env=env))
    for r in compile_all.starmap(trees.values()):
        print(r, flush=True)
    folder_in = Path(data) if data else REPO / "data/final"
    files = [f for f in sorted(folder_in.glob("*.json")) if not cases or any(f.stem.startswith(c) for c in cases.split(","))]
    if not files:
        raise SystemExit(f"Không thấy tệp JSON trong {folder_in}. Chạy `npm run data` trước.")
    tasks = [dict(name=f.stem, data=json.loads(f.read_text(encoding="utf-8-sig")), mode=m, rep=base + r, seconds=seconds, limits=limits)
             for r in range(reps) for f in files for m in modes.split(",")]
    # Mỗi máy chạy tối đa --per bản; thứ tự bản đổi theo lượt để máy nhanh chậm không lệch về bản nào.
    split = []
    for t in tasks:
        spin = algos[t["rep"] % len(algos):] + algos[:t["rep"] % len(algos)]
        split += [{**t, "who": spin[i:i + per]} for i in range(0, len(spin), per)]
    cores = max(a["workers"] for a in algos)
    stamp = time.strftime("%d%m-%H%M%S") + (f"-{name}" if name else "")
    print(f"{len(tasks) * len(algos)} lượt trên {len(split)} máy, {cores} nhân mỗi máy", flush=True)
    for i, t in enumerate(split):
        t["save"] = f"/vol/ket-qua/{stamp}/{i}.json"
    rows = collect(group.with_options(cpu=(cores, cores)).map(split, order_outputs=False), f"ket-qua/{stamp}", len(split))
    out = REPO / ".cache/modal"
    out.mkdir(parents=True, exist_ok=True)
    file = out / f"{stamp}.csv"
    with file.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, ["who", "file", "mode", "rep", "kits", "ok", "note", "seconds", "area", "cloth", "efficiency"])
        w.writeheader()
        w.writerows(rows)
    summary(rows, [a["label"] for a in algos])
    print(f"ghi {file}, {time.time() - begin:.0f} giây")


if __name__ == "__main__" and "--child" in sys.argv:
    sys.path.insert(0, os.getcwd())
    child()
