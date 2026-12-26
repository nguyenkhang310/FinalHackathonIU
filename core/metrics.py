"""The eight indicators of section 3.2. Lengths in m, time in minutes."""

from collections import Counter

from .check import marker_length
from .data import kit_areas


def metrics(data, result, seconds):
    area, width = kit_areas(data), data["W"]
    markers, fabric, waste = [], 0.0, 0.0
    by_size = dict.fromkeys(data["order"], 0.0)
    for m in result["markers"]:
        items = [p for p in result["placements"] if p["marker_id"] == m["marker_id"]]
        ratio = Counter({p["set_id"]: p["size"] for p in items}.values())
        length, layers = marker_length(items), sum(m["spreads"])
        used = sum(area[s] * n for s, n in ratio.items())
        markers.append(
            dict(
                marker_id=m["marker_id"],
                ratio=dict(ratio),
                spreads=m["spreads"],
                length=length / 1000,
                efficiency=100 * used / (length * width),
            )
        )
        fabric += length * layers
        waste += (length - used / width) * layers
        # Fabric of a marker is shared by the piece area of every size on it.
        for s, n in ratio.items():
            by_size[s] += length * layers * area[s] * n / used
    total = sum(data["order"].values())
    return dict(
        marker_count=len(markers),
        spread_count=sum(len(m["spreads"]) for m in markers),
        markers=markers,
        efficiency=100 * (fabric - waste) / fabric,
        fabric=fabric / 1000,
        consumption=fabric / 1000 / total,
        consumption_by_size={
            s: by_size[s] / 1000 / n for s, n in data["order"].items()
        },
        waste=waste / 1000,
        minutes=seconds / 60,
    )


def figures(numbers):
    """The indicators that the markers and spreads of a plan do not tell by themselves."""
    keys = ("consumption", "consumption_by_size", "waste", "minutes")
    return {k: numbers[k] for k in keys}
