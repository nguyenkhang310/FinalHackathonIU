"""Pieces spoilt by a flaw in the cloth, cut again from a small marker of their own.

The marker of the order never changes for it. Only the pieces under the flaw are cut once
more, one for every layer the flaw goes through, so the order stays exactly as it was."""

import functools
import inspect
import math
from collections import Counter

from .check import pose
from .data import DataError, need
from .jobs import ALGORITHM, Settings
from .nest import algorithm, run

MOST = 300  # pieces on one small marker
SECONDS = 5
KIT = "bù"  # all pieces of the small marker count as one kit of this size


def turn_of(patterns, placed):
    """0 or 180, as the piece lies on the marker. The new one must lie the same way."""
    for p in patterns:
        if (p["id"], p["size"]) == (placed["piece_id"], placed["size"]):
            return pose(p["vertices"], placed["vertices"])
    return None


def counted(spoilt):
    """How many of each kind on the marker, and how many layers of it. Flaws through the
    same number of layers need one spread of that many layers, not a longer marker."""
    many = Counter()
    for f in spoilt:
        many[f["piece_id"], f["size"], f["turn"]] += f["layers"]
    layers = math.gcd(*many.values())
    return {kind: n // layers for kind, n in many.items()}, layers


def nester():
    """The solver on two processes: the web itself runs on the same machine."""
    main = algorithm(ALGORITHM)
    if "workers" in inspect.signature(main).parameters:
        return functools.partial(main, workers=2)
    return main


def marker(W, patterns, spoilt, settings: Settings, seconds=SECONDS):
    """The shortest marker found for the spoilt pieces.

    `spoilt` holds piece_id, size, turn and layers of every piece under a flaw."""
    need(spoilt, "Chưa đánh dấu mảnh nào bị lỗi vải.")
    many, layers = counted(spoilt)
    need(
        sum(many.values()) <= MOST,
        f"Quá nhiều mảnh lỗi. Một sơ đồ cắt bù nhận tối đa {MOST} mảnh.",
    )
    shape = {(p["id"], p["size"]): p["vertices"] for p in patterns}
    rules, pieces, angles, kinds = settings.rules(), [], {}, []
    free = settings.mode == "free"
    for (name, size, turn), n in many.items():
        v = shape.get((name, size))
        need(v and turn in (0, 180), f"Không có rập của {name} cỡ {size}.")
        # The nap of the cloth runs one way. Without free rotation a new piece lies just
        # like the one it replaces, so its outline is turned before it is laid.
        fixed = rules["angles"].get(name) if free else None
        if not free and turn:
            v = [[-x, -y] for x, y in v]
        key = str(len(kinds))
        if fixed is not None:
            angles[key] = fixed
        kinds.append((name, size, n))
        pieces.append(dict(id=key, size=KIT, quantity=n, vertices=v))
    data = dict(W=W, order={KIT: 1}, pieces=pieces)
    out = run(
        nester(),
        data,
        {KIT: 1},
        "free" if free else "one_way",
        angles,
        rules["margin"],
        settings.limits.max_length,
        seconds=seconds,
    )
    if not out["ok"]:
        raise DataError("Chưa xếp được các mảnh cắt bù. Hãy thử lại.")
    items = []
    for i, p in enumerate(out["placements"]):
        name, size, _ = kinds[int(p["piece_id"])]
        items.append(
            dict(set_id=i + 1, size=size, piece_id=name, vertices=p["vertices"])
        )
    return dict(
        layers=layers,
        length=out["length"] / 1000,
        fabric=layers * out["length"] / 1000,
        efficiency=out["efficiency"],
        pieces=[
            dict(piece_id=name, size=size, count=n * layers) for name, size, n in kinds
        ],
        items=items,
    )
