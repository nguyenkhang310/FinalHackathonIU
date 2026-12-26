"""Đưa SeamNest lên Modal: web, app điện thoại và bộ giải ở cùng một địa chỉ.

Chạy từ gốc repo, sau `npm ci`, `npm run data`, `npm run app` và `modal token new`:

  npm run build && modal deploy tools/modal/web.py

Trang web nằm trên một máy nhỏ. Mỗi lượt tính chạy trên một máy riêng có đúng 32 nhân, cùng ảnh
máy, cùng cờ biên dịch và cùng hàm `core/jobs.solve_plan` như do_modal.py, nên điểm trên web và
điểm đo là một. Ba chế độ quay chạy cùng lúc trên ba máy, nên mỗi chế độ được trọn 10 phút.
Đo thẳng qua web: python tools/modal/do_web.py <địa chỉ>."""

import contextlib
import gzip
import json
import os
import queue
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import modal

HERE = Path(__file__).resolve().parent
CORES = 32  # như --who "web:32" của do_modal.py
MACHINES = 12  # lượt tính cùng lúc, cũng là mức chi cao nhất; lượt sau chờ
app = modal.App("seamnest")
store = modal.Volume.from_name("seamnest-store", create_if_missing=True)
line = modal.Queue.from_name("seamnest-line", create_if_missing=True)
kept = modal.Dict.from_name("seamnest-kept", create_if_missing=True)
solver = site = None

if modal.is_local():
    sys.path.insert(0, str(HERE))
    from do_modal import (  # ảnh máy và cờ biên dịch của phép đo
        BUILDS,
        FLAGS,
        OWN,
        image,
    )

    ROOT = HERE.parents[1]
    for need, how in (
        ("dist/index.html", "npm run build"),
        ("mobile/dist/index.html", "npm run app"),
        ("data/final", "npm run data"),
    ):
        if not (ROOT / need).exists():
            raise SystemExit(f"Thiếu {need}. Chạy `{how}` trước.")
    skip = ["**/.cache/**", "**/__pycache__/**", "**/tests/**", "**/.DS_Store"]
    made = {out: src for out, src in BUILDS.items() if (ROOT / src).exists()}
    solver = image.env(
        {"PYTHONPATH": "/app", "ALGORITHM": "tv3_nghia", "TV3_WORKERS": str(CORES)}
    ).workdir("/app")
    for top in ("algorithms", "baseline", "core"):
        solver = solver.add_local_dir(ROOT / top, f"/app/{top}", copy=True, ignore=skip)
    solver = solver.add_local_dir(ROOT / "models/ratio", "/app/models/ratio", copy=True)
    solver = solver.run_commands(
        *(
            f"mkdir -p {Path(out).parent} && g++ {OWN.get(out, FLAGS)} {src} -o {out}"
            for out, src in made.items()
        ),
        # Thiếu một chương trình thì bộ giải vẫn chạy nhưng kém hơn, nên dừng ngay ở đây.
        'python -c "from algorithms.tv3_nghia import algorithm as a; '
        'assert len(a.programs()) == len(a.sources()) == 2 and a.start_is_built()"',
    )
    site = (
        solver.pip_install(
            "fastapi==0.168.1",
            "opencv-python-headless==4.14.0.94",
            "onnxruntime==1.32.0",
        )
        .env({"SHIPCODE_JOBS": "/store/jobs", "SHIPCODE_TICKETS": "/store/tickets"})
        .add_local_dir(ROOT / "dist", "/app/dist")
        .add_local_dir(ROOT / "mobile/dist", "/app/mobile/dist")
        .add_local_dir(ROOT / "models", "/app/models")
        .add_local_dir(ROOT / "data/final", "/app/data/final", ignore=["**/.git/**"])
    )


def packed(news):
    return gzip.compress(json.dumps(news).encode(), 1)


@app.function(
    image=solver,
    cpu=(CORES, CORES),
    memory=4096,
    timeout=1200,
    # Máy giá thường, 32 nhân khoảng 0,25 USD mỗi 10 phút. Modal có thể thu hồi máy giữa
    # chừng rồi giao lượt tính cho máy khác, nên các sơ đồ tốt nhất được cất trong `kept`.
    # Đổi chế độ rồi tính tiếp thì dùng lại máy đang mở, khỏi chờ máy mới.
    scaledown_window=30,
    max_containers=MACHINES,
)
def calculate(key, kind, args):
    """Một lượt tính, trọn một máy. Tiến độ đi qua hàng đợi, kết quả là giá trị trả về."""
    now = time.time()
    for name in ("algorithms", "baseline", ".cache"):  # chương trình không cũ hơn mã
        for f in Path("/app", name).rglob("*"):
            if f.is_file() and ".cache" in f.parts:
                os.utime(f, (now, now))
    from core.data import DataError
    from core.solve import solve

    news, lock, stop, over = {}, threading.Lock(), threading.Event(), threading.Event()
    # Có gì trong `kept` tức là máy trước bị thu hồi: lấy lại sơ đồ và chỉ dùng thời gian còn lại.
    before = dict(began=now, known={})
    if kind == "plan":
        with contextlib.suppress(Exception):  # không cất được thì vẫn tính
            before = kept.get(key) or before
            kept[key] = before
        args = (*args[:2], max(5, args[2] - (now - before["began"])))
    known, seen = dict(before["known"]), dict(before["known"])

    def tell(**more):
        with lock:
            news.update(more)

    def keep():
        """Cất các sơ đồ tốt nhất, mười giây một lần là đủ."""
        nonlocal seen
        while not over.wait(10):
            fresh = dict(known)
            if any(seen.get(k) is not items for k, items in fresh.items()):
                try:
                    kept[key] = {**before, "known": fresh}
                    seen = fresh
                except Exception as e:  # noqa: BLE001
                    print("cất sơ đồ:", repr(e)[:200], file=sys.stderr)

    def report():
        while not over.wait(0.7):
            with lock:
                fresh = dict(news)
                news.clear()
            try:
                blob = packed(fresh) if fresh else None
                if blob and len(blob) < 1_000_000:  # một mục của hàng đợi tối đa 1 MiB
                    line.put(blob, partition=key, partition_ttl=3600)
                if line.get(block=False, partition=key + "-stop"):
                    stop.set()
            except Exception as e:  # noqa: BLE001 - mất tiến độ không được làm mất kết quả
                print("tiến độ:", repr(e)[:200], file=sys.stderr)

    threads = [threading.Thread(target=f, daemon=True) for f in (report, keep)]
    for t in threads:
        t.start()
    begin = time.monotonic()
    try:
        out = dict(out=solve(kind, args, tell, stop.is_set, known))
    except DataError as e:
        out = dict(error=str(e))
    finally:
        over.set()
        for t in threads:
            t.join()
    with contextlib.suppress(Exception):
        kept.pop(key, None)
    print(kind, f"{time.monotonic() - begin:.1f} giây, có sẵn {len(before['known'])} sơ đồ")
    return out


def far(kind, args, tell, cancel):
    """Thay cho core/solve.py trên máy web: gửi lượt tính đi, chuyển tiến độ và lệnh dừng."""
    from core.data import DataError

    key, asked = uuid.uuid4().hex, False
    call = calculate.spawn(key, kind, args)
    while True:
        if not asked and cancel():
            asked = True
            line.put(True, partition=key + "-stop", partition_ttl=3600)
        try:
            for blob in line.get_many(20, timeout=0.5, partition=key):
                tell(**json.loads(gzip.decompress(blob)))
        except queue.Empty:
            pass
        try:
            done = call.get(timeout=0)
            break
        except (TimeoutError, modal.exception.TimeoutError):
            pass
    if "error" in done:
        raise DataError(done["error"])
    return done["out"]


@app.function(
    image=site,
    cpu=(0.5, 4),
    memory=1024,
    nonpreemptible=True,
    volumes={"/store": store},
    # Lượt tính và phiếu cắt nằm trong bộ nhớ của một máy, nên chỉ có một máy và luôn mở.
    min_containers=1,
    max_containers=1,
    timeout=300,
    # Gần Việt Nam thì mỗi thao tác đỡ trễ. Đổi routing_region phải đổi cả tên hàm.
    region="ap",
    routing_region="ap-south",
)
@modal.concurrent(max_inputs=300)
@modal.asgi_app(label="seamnest")
def desk():
    from core import api

    api.pool = ThreadPoolExecutor(MACHINES)
    api.solve = far
    return api.app
