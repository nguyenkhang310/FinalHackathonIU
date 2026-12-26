"""Exact finish: slide all pieces together until the marker cannot get shorter.

Every pair of convex parts that could meet gives one straight dividing line. Within a small
step, the shortest marker that respects all lines is a linear program. HiGHS solves it, we
move, draw new lines, and repeat. It works on the original outlines, not simplified ones,
and leaves a real gap between pieces, so rounding can never turn into an overlap."""

import contextlib
import subprocess
import time

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix

GAPS = (1e-3, 1e-4, 0.0)  # mm; smaller only if the pieces fill the width exactly


class Contacts:
    """Talks to contacts.cpp, which keeps the convex parts of all types in memory."""

    def __init__(self, binary, outlines):
        self.proc = subprocess.Popen(
            [str(binary)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
        )
        rows = [str(len(outlines))]
        for v in outlines:
            rows.append(f"{len(v)} " + " ".join(f"{x!r} {y!r}" for x, y in v))
        self.proc.stdin.write("\n".join(rows) + "\n")

    def __call__(self, types, turned, pos, reach):
        rows = [f"{len(types)} {reach!r}"]
        for t, a, (x, y) in zip(types, turned, pos.tolist(), strict=True):
            rows.append(f"{t} {int(a)} {x!r} {y!r}")
        self.proc.stdin.write("\n".join(rows) + "\n")
        self.proc.stdin.flush()
        count = int(self.proc.stdout.readline())
        text = "".join(self.proc.stdout.readline() for _ in range(count))
        return np.array(text.split(), float).reshape(-1, 5)

    def close(self):
        self.proc.kill()
        self.proc.wait()
        with contextlib.suppress(BrokenPipeError):  # text the killed program never read
            self.proc.stdin.close()
        self.proc.stdout.close()


def step(rows, pos, half, width, fixed, reach, gap):
    """One linear program. Returns the new positions and the new length, or None."""
    n, m = len(pos), len(rows)
    i, j = rows[:, 0].astype(int), rows[:, 1].astype(int)
    nx, ny, free = rows[:, 2], rows[:, 3], rows[:, 4]
    at = np.arange(m)
    # Variables: dx of all pieces, dy of all pieces, then the length.
    line = np.concatenate([at, at, at, at, m + np.arange(n), m + np.arange(n)])
    col = np.concatenate([i, j, n + i, n + j, np.arange(n), np.full(n, 2 * n)])
    val = np.concatenate([nx, -nx, ny, -ny, np.ones(n), -np.ones(n)])
    a = coo_matrix((val, (line, col)), shape=(m + n, 2 * n + 1)).tocsr()
    b = np.concatenate([free - gap, -(pos[:, 0] + half[:, 0])])
    r = np.where(fixed, 0.0, reach)
    low = np.maximum(np.stack([half[:, 0], half[:, 1]], 1) - pos, -r[:, None])
    high = np.minimum(
        np.stack([np.full(n, np.inf), width - half[:, 1]], 1) - pos, r[:, None]
    )
    low, high = np.minimum(low, r[:, None]), np.maximum(high, -r[:, None])
    low[fixed], high[fixed] = 0, 0
    if (low > high).any():
        return None
    bounds = (
        np.concatenate([low[:, 0], low[:, 1], [0]]),
        np.concatenate([high[:, 0], high[:, 1], [np.inf]]),
    )
    cost = np.zeros(2 * n + 1)
    cost[-1] = 1
    out = linprog(cost, a, b, bounds=np.stack(bounds, 1), method="highs")
    if out.status != 0:
        return None
    move = np.stack([out.x[:n], out.x[n : 2 * n]], 1)
    return pos + move, float(out.x[-1])


def polish(contacts, types, turned, pos, half, width, fixed, end, rounds=40):
    """Positions of a layout with real gaps, never longer than needed. None if impossible."""
    fixed = np.asarray(fixed, bool)
    pos = np.array(pos, float)
    for gap in GAPS:
        now, length, reach, result = pos, None, 4.0, None
        for _ in range(rounds):
            rows = contacts(types, turned, now, float(2 * np.sqrt(2) * reach + 0.01))
            done = step(rows, now, half, width, fixed, reach, gap)
            if done is None:
                break
            gain = None if length is None else length - done[1]
            now, length = done
            result = now, length
            if gain is not None and gain < 0.02:
                if reach <= 0.5 or gain < 0.002:
                    break
                reach /= 3
            if time.monotonic() > end:
                break
        if result is not None:
            return result
    return None
