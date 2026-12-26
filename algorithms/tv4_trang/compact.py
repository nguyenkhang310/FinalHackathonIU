"""Move all pieces at once so that the marker is as short as possible.

Angles never change here, so "piece j stays on its side of a line that separates it from
piece i" is a linear condition on the two moves. Choosing one line for every pair of
nearby convex parts turns the question into a linear program with an exact answer. The
lines are then chosen again at the new positions, until nothing gets shorter."""

import os
import queue
import threading
import time

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix

GAP = 0.002  # mm kept between two pieces, a fifth of what the exam tolerates
PRICE = 20.0  # mm of length that one mm of overlap is worth


FREE = []  # solver threads that wait for work
if hasattr(os, "register_at_fork"):
    os.register_at_fork(after_in_child=FREE.clear)


def serve(tasks):
    while True:
        args, more, answer = tasks.get()
        try:
            answer.put((linprog(*args, **more), None))
        except Exception as e:
            answer.put((None, e))


def solve(*args, **more):
    """linprog on a thread that never ends.

    A thread that ends after it used HiGHS sometimes hangs or stops the whole program."""
    try:
        tasks = FREE.pop()
    except IndexError:
        tasks = queue.SimpleQueue()
        threading.Thread(target=serve, args=(tasks,), daemon=True).start()
    answer = queue.SimpleQueue()
    tasks.put((args, more, answer))
    out, error = answer.get()
    FREE.append(tasks)
    if error:
        raise error
    return out


def step(world, boxes, shape, xy, width, fixed, trust):
    """One linear program. Returns new positions, their length and the overlap left."""
    n = len(shape)
    ij, normal, gap = world.rows(shape, xy, 2 * np.sqrt(2) * trust + GAP)
    m, soft = len(gap), np.flatnonzero(gap < GAP)
    r, one = np.arange(m), np.ones(n)
    low, high = boxes[shape, :2] + xy, boxes[shape, 2:] + xy
    # Unknowns: dx and dy of every piece, the length, one slack for every touching pair.
    rows = np.concatenate([r, r, r, r, soft, m + np.arange(n), m + np.arange(n)])
    cols = np.concatenate(
        [2 * ij[:, 0], 2 * ij[:, 0] + 1, 2 * ij[:, 1], 2 * ij[:, 1] + 1,
         2 * n + 1 + np.arange(len(soft)), 2 * np.arange(n), np.full(n, 2 * n)]
    )  # fmt: skip
    vals = np.concatenate(
        [normal[:, 0], normal[:, 1], -normal[:, 0], -normal[:, 1],
         -np.ones(len(soft)), one, -one]
    )  # fmt: skip
    a = coo_matrix((vals, (rows, cols)), shape=(m + n, 2 * n + 1 + len(soft))).tocsr()
    room = np.where(fixed[:, None], 0.0, trust)
    down = np.minimum(np.maximum(-room, -low), room)
    up = np.column_stack([room[:, 0], np.minimum(room[:, 0], width - high[:, 1])])
    up = np.maximum(up, down)
    bounds = np.concatenate(
        [np.column_stack([down.ravel(), up.ravel()]), [[0, np.inf]],
         np.tile([0, np.inf], (len(soft), 1))]
    )  # fmt: skip
    # A light pull to the left keeps loose pieces from blocking later moves.
    price = np.zeros(a.shape[1])
    price[0 : 2 * n : 2] = 1e-4
    price[2 * n] = 1
    price[2 * n + 1 :] = PRICE
    out = solve(
        price,
        a,
        np.concatenate([gap - GAP, -high[:, 0]]),
        bounds=bounds,
        method="highs",
    )
    if out.status:
        return None
    moved = xy + out.x[: 2 * n].reshape(n, 2)
    return moved, (boxes[shape, 2] + moved[:, 0]).max(), out.x[2 * n + 1 :].sum()


def compact(
    world, boxes, shape, xy, width, fixed, end, trust=20.0, enough=0.05, goal=None
):
    """(positions, length, overlap) after repeated programs, or None when one fails.

    `goal`: stop early when the overlap does not go away or the length cannot reach it."""
    best, last = None, np.inf
    while trust > enough / 2 and time.monotonic() < end:
        out = step(world, boxes, shape, xy, width, fixed, trust)
        if out is None:
            trust /= 4
            continue
        moved, length, left = out
        value = length + PRICE * left
        if goal and best and left > 0.05 and value > last - 0.5:
            break
        if value > last - enough:
            trust /= 4
        if value <= last + 1e-6:
            xy, last, best = moved, value, out
    return best
