"""First step of the ratio model: learn from 100,000 real nesting tasks of Lectra.

  python models/ratio/pretrain.py data/train

The folder holds tasks, parts, shapes and constraints.parquet of "Nesting Tasks Dataset for
2D-Nesting Efficiency Estimation" (Lallier et al., CC BY 4.0, zenodo.org/records/7030786).
The target is the efficiency that Lectra's nesting reached. What the data does not tell
(kits, rotation mode, time) stays empty. Needs polars. Writes .cache/ratio/lectra.npz for train.py."""

import sys
from pathlib import Path

import numpy as np
import polars as pl

HOME = Path(__file__).parent
sys.path.insert(0, str(HOME.parents[1]))
from core.ratio_model import INPUTS, describe, shape  # noqa: E402

EMPTY = 6  # the last inputs: kits, kits_odd, sizes, mode, effort, one_over_kits

if __name__ == "__main__":
    tasks, parts, shapes, rules = (
        pl.read_parquet(Path(sys.argv[1]) / f"{name}.parquet")
        for name in ("tasks", "parts", "shapes", "constraints")
    )
    known, row = np.zeros((len(shapes), 6)), {}
    for i, (key, raw, sizes) in enumerate(shapes.select("shape_hash", "raw", "sizes").iter_rows()):
        row[key], size = i, sizes[0] if sizes else 0
        raw = raw[:size] if 6 <= size <= len(raw) and size % 2 == 0 else raw
        if len(raw) >= 6:
            known[i] = shape(np.reshape(raw, (-1, 2)) / 10)  # tenths of a millimetre
    turns = rules.filter(pl.col("type") == "s1").group_by("tasks_index")
    turns = turns.agg(pl.col("r1_start").list.len().mean().alias("turns"))
    odd = rules.filter(~pl.col("type").is_in(["s1", "g1"]))["tasks_index"].unique()
    tasks = tasks.filter(
        (pl.col("sheet_type") == 0) & ~pl.col("tasks_index").is_in(odd.implode())
    ).join(turns, on="tasks_index", how="left")
    lies = parts.with_columns(
        pl.col("shape_hash").replace_strict(row, return_dtype=pl.Int64).alias("row")
    )
    tasks = tasks.join(lies.group_by("tasks_index").agg("row"), on="tasks_index")
    X, y, part = [], [], []
    for rows, W, turn, got, train, val in tasks.select(
        "row", "sheet_width", "turns", "efficiency", "is_train", "is_val"
    ).iter_rows():
        on = known[rows]
        on = on[on[:, 0] > 0]
        if 4 <= len(on) < 400 and got >= 40:
            line = describe(on, [1], W / 10, "free", 1)
            line[INPUTS.index("turns")] = turn
            X.append(line[:-EMPTY] + [np.nan] * EMPTY)
            y.append(got)
            part.append(0 if train else 1 if val else 2)
    out = HOME.parents[1] / ".cache/ratio/lectra.npz"
    out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, X=np.float32(X), y=np.float32(y), part=part)
    print(len(y), "tasks")
