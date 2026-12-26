"""Train the ratio model in two steps and write lectra.txt, ratio.txt and ratio.json.

  python models/ratio/train.py .cache/ratio/orders models/ratio/markers.csv

1. Learn from 100,000 nesting tasks of Lectra (pretrain.py) how tight pieces nest.
2. Fine-tune: new trees learn what the first step gets wrong for our own solver, from the
   markers of data.py. A target is how many points a marker lies over the mean of its
   case: the same garment, rotation mode and time for a piece.

How much of the first step to keep is chosen on garments that were not trained on. No file
of the contest is used."""

import csv
import json
import sys
from pathlib import Path

import lightgbm as lgb
import numpy as np

HOME = Path(__file__).parent
sys.path.insert(0, str(HOME.parents[1]))
from core.ratio_model import INPUTS, describe, shape  # noqa: E402

FIRST = dict(objective="l1", learning_rate=0.08, num_leaves=95, min_data_in_leaf=40)
FIRST |= dict(feature_fraction=0.6, bagging_fraction=0.8, bagging_freq=1)
THEN = dict(objective="l2", learning_rate=0.03, num_leaves=15, min_data_in_leaf=30)
THEN |= dict(feature_fraction=0.5, bagging_fraction=0.8, bagging_freq=1, lambda_l2=5)
BOTH = dict(seed=1, verbose=-1, deterministic=True, force_row_wise=True)
TREES, MORE, FOLDS = 500, 400, 5
KEEP = (0, 0.25, 0.5, 0.75, 1)  # share of the first step


def table(folder, rows):
    """Inputs, targets, and the case and garment of every marker."""
    seen, X = {}, []
    for r in rows:
        if r["file"] not in seen:
            data = json.loads((folder / f"{r['file']}.json").read_text(encoding="utf-8-sig"))
            parts = {s: [] for s in data["order"]}
            for p in data["pieces"]:
                parts[p["size"]] += [shape(p["vertices"])] * p["quantity"]
            seen[r["file"]] = data["W"], [np.array(v) for v in parts.values()]
        W, parts = seen[r["file"]]
        kits = [int(k) for k in r["kits"].split("-")]
        on = np.concatenate([p for p, n in zip(parts, kits, strict=True) for _ in range(n)])
        X.append(describe(on, kits, W, r["mode"], float(r["seconds"]) / len(on) * 100))
    y = np.array([float(r["efficiency"]) for r in rows])
    _, case = np.unique([r["file"] + r["mode"] for r in rows], return_inverse=True)
    return np.array(X), over(y, case), case, np.array([r["file"] for r in rows])


def over(v, case):
    return v - (np.bincount(case, v) / np.bincount(case))[case]


def tune(X, y, start):
    """New trees that go on from the guesses `start`."""
    return lgb.train(THEN | BOTH, lgb.Dataset(X, y, init_score=start), MORE)


def grade(guess, y, case):
    """How well guesses order the ratios of a case (1 is perfect), and their mean error."""
    match = [np.corrcoef(guess[case == c], y[case == c])[0, 1] for c in np.unique(case)]
    error = np.sqrt(np.mean((over(guess, case) - y) ** 2))
    return dict(match=round(float(np.mean(match)), 3), error=round(float(error), 2))


if __name__ == "__main__":
    z = np.load(HOME.parents[1] / ".cache/ratio/lectra.npz")
    use = z["part"] == 0
    first = lgb.Dataset(np.float64(z["X"][use]), z["y"][use], feature_name=INPUTS)
    first = lgb.train(FIRST | BOTH, first, TREES)
    miss = np.abs(first.predict(np.float64(z["X"][z["part"] == 2])) - z["y"][z["part"] == 2])
    with open(sys.argv[2], encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if r["ok"] == "True"]
    X, y, case, garment = table(Path(sys.argv[1]), rows)
    lectra = over(first.predict(X), case)
    names = np.random.default_rng(0).permutation(np.unique(garment))
    tried = {}
    for keep in KEEP:
        guess = np.zeros(len(y))
        for k in range(FOLDS):
            test = np.isin(garment, names[k::FOLDS])
            trees = tune(X[~test], y[~test], keep * lectra[~test])
            guess[test] = trees.predict(X[test]) + keep * lectra[test]
        tried[keep] = grade(guess, y, case)
    keep = min(tried, key=lambda k: tried[k]["error"])
    small, kits = X[:, INPUTS.index("one_over_kits")], X[:, INPUTS.index("kits")]
    formula = -(13 * small + 0.2 * kits)  # Pool in algorithms/tv3_nghia/plan.py
    notes = dict(
        inputs=INPUTS,
        keep=keep,
        lectra=dict(tasks=int(use.sum()), mean_error_on_its_test=round(float(miss.mean()), 2)),
        own=dict(markers=len(y), cases=int(case.max()) + 1, garments=len(names)),
        on_new_garments=dict(
            formula=grade(formula, y, case), **{f"keep {k}": v for k, v in tried.items()}
        ),
    )
    save = dict(encoding="utf-8", newline="\n")
    (HOME / "lectra.txt").write_text(first.model_to_string(), **save)
    (HOME / "ratio.txt").write_text(tune(X, y, keep * lectra).model_to_string(), **save)
    (HOME / "ratio.json").write_text(json.dumps(notes, indent=1) + "\n", **save)
    print(json.dumps({k: v for k, v in notes.items() if k != "inputs"}, indent=1))
