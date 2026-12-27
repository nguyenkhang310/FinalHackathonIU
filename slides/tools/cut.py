"""Dựng phim demo từ các đoạn quay thô: cắt đoạn chờ, tua nhanh đoạn máy đang giác, tính lại mốc.

python tools/cut.py <thư mục chứa đoạn quay .webm> [tên phim...]
Mỗi phim ra <tên>.mp4, <tên>.webp (ảnh chờ), <tên>-dau.webp (khung hình đầu) trong public/media và <tên>.json trong src/data/clips.
Cách cắt từng phim nằm ở tools/films.json: đoạn [từ giây, tới giây, tua mấy lần], mốc tính theo giây của đoạn quay thô, crop là [rộng, cao, x, y].
"""

import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
OUT, INFO = HERE / "public/media", HERE / "src/data/clips"
FILMS = json.loads((HERE / "tools/films.json").read_text("utf-8"))
FF = ["ffmpeg", "-v", "error", "-y"]


def build(raw, name):
    f = FILMS[name]
    parts, w = f["parts"], f.get("width", 1440)

    def at(t):
        return round(sum((min(t, b) - a) / k for a, b, k in parts if t > a), 2)

    graph = [f"[0:v]trim={a}:{b},setpts=(PTS-STARTPTS)/{k}[p{i}]" for i, (a, b, k) in enumerate(parts)]
    crop = "crop={}:{}:{}:{},".format(*f["crop"]) if "crop" in f else ""
    heads = "".join(f"[p{i}]" for i in range(len(parts)))
    graph.append(f"{heads}concat=n={len(parts)}:v=1,fps=30,{crop}scale={w}:-2:flags=lanczos,format=yuv420p[v]")
    mp4 = OUT / f"{name}.mp4"
    code = ["-an", "-c:v", "libx264", "-preset", "medium", "-crf", str(f.get("crf", 25)), "-g", "30", "-movflags", "+faststart"]
    subprocess.run([*FF, "-i", str(raw / f["raw"]), "-filter_complex", ";".join(graph), "-map", "[v]", *code, str(mp4)], check=True)
    ask = ["ffprobe", "-v", "error", "-show_entries", "stream=width,height:format=duration", "-of", "json", str(mp4)]
    info = json.loads(subprocess.run(ask, capture_output=True, text=True, check=True).stdout)
    long, size = float(info["format"]["duration"]), info["streams"][0]
    for tail, t in (("", at(f["poster"])), ("-dau", 0.04)):
        subprocess.run([*FF, "-ss", str(t), "-i", str(mp4), "-frames:v", "1", "-q:v", "82", str(OUT / f"{name}{tail}.webp")], check=True)
    marks = [{"at": at(m["at"]), "look": [{"at": at(t), "box": box or [0, 0, 1, 1]} for t, box in m.get("look", [])]} for m in f.get("marks", [])]
    if marks:
        marks[0]["at"] = 0
    cut = sum(b[0] - a[1] for a, b in zip(parts, parts[1:]))
    data = dict(width=size["width"], height=size["height"], duration=round(long, 2), cut=round(cut, 1), sound=False, marks=marks)
    (INFO / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), "utf-8")
    print(name, f"{long:.1f} giây", f"{mp4.stat().st_size / 1e6:.1f} MB", [m["at"] for m in marks], flush=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    INFO.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[2:] or list(FILMS):
        build(Path(sys.argv[1]), name)


main()
