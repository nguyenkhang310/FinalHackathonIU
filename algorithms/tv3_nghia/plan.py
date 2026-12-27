"""TV3: a cutting plan made of many small markers, exact to the order. For limits that
leave no room for large ones, where core.plan has few plans to compare.

A marker of up to five kits nests well in seconds, and two runs of the same marker differ
by as much as two ratios of sizes do. So the planner nests many small ratios side by side,
one process each, and an integer program picks the ones that fill the order with the least
cloth: every ratio is a column, one layer of it gives its kits and costs its length. The
ratios that nearly made it get another try, and the rest of the time goes to the markers
of the best plan.

Every marker loses some cloth at its two ends. So in the end two markers of the plan are
put end to end and pressed as one, which is one more column for the integer program."""

import functools
import itertools
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, linprog, milp

from core.check import TOL, marker_length, validate
from core.data import kit_areas, sets_of
from core.metrics import metrics
from core.nest import run, shifted
from core.plan import candidates, level, split

from . import algorithm
from .algorithm import Lost, worker_count

CROWD = 24  # with this many processes, small markers side by side beat a few large ones ...
SIZES = 4  # with more, all ratios of a few kits are too many: core.plan lists some plans
LISTED = 6  # so many of them
ROOM = 4  # with this many kits on a marker, core.plan does as well with less work ...
CAUTIOUS = 0.75  # ... which counts on this efficiency when markers must fit on a table
COLUMNS = 130  # ratios to choose from: up to five kits of four sizes
PIECES = 250  # on a marker, unless that is less than FEW kits
FEW, MOST = 5, 24  # kits on the largest marker
# Core seconds for one try at a marker of 100 pieces. With more time both the tries and
# their number grow: 80 seconds each when there are 1200 in all.
SHORT, LONG, ALL = 20, 80, 1200
TRIES = 10  # at least, so a short time makes every try shorter
TEAM = 4  # processes that share a marker find more than single ones
WAIT = 15  # seconds that a team needs at least, a smaller one takes longer
GO_ON = 0.28  # share of the time to go on with the markers of the best plan
JOIN = 0.75  # share of that to press two of them that lie end to end ...
SEAM = 30  # ... at least so many seconds each
SEAM_CLOTH = 0.05  # share of the fabric that they have to hold
BOTH = 400  # pieces on the two of them at most
CHOICE = 3  # plans to choose from, and markers of one ratio that are kept for them
LAST = 2.0  # seconds kept back to choose, check and measure the plans ...
LATE = 0.1  # ... but no more than this share of the time
# Cloth over the area of the pieces before anything is nested: by the number of kits.
LOOSE, ENDS, HARD = 1.2, 0.13, 0.002
WIDE = 0.01  # how much two ratios of as many kits differ
NOISE = 0.01  # how much two tries at one marker differ
LEVEL, KIND = 0.05, 0.02  # how far that guess may be off: for all, by kits or sizes
SETUP = 0.0005  # one more marker has to save this share of the fabric
# Until the end it has to save more: the time is shared by all markers of the plan.
SHARE = 0.002
POOL = 60  # columns the integer program looks at
MARKERS = 6  # in a plan at most

class Pool:
    """The ratios, the best marker of each so far, and the plans made of them."""

    def __init__(self, data, limits, margin):
        self.order, self.table = data["order"], limits.get("max_length") or math.inf
        self.want = np.array(list(self.order.values()), float)
        area, width = kit_areas(data), data["W"] - margin["bottom"] - margin["top"]
        self.area = np.array([area[s] for s in self.order]) / width
        self.low, self.high = margin["bottom"], data["W"] - margin["top"]
        self.gap = margin.get("gap", 0)  # between two pieces
        count, reach = ({s: 0 for s in self.order} for _ in range(2))
        for p in data["pieces"]:
            if (s := p["size"]) in count:
                count[s] += p["quantity"]
                reach[s] = max(reach[s], float(np.ptp([x for x, _ in p["vertices"]])))
        self.count, self.reach = (np.array(list(d.values()), float) for d in (count, reach))
        most, n = 1, len(self.order)
        while math.comb(most + 1 + n, n) - 1 <= COLUMNS:
            most += 1
        most = min(most, MOST, max(FEW, PIECES // max(count.values())))
        most = int(min(most, limits.get("max_sets") or most))
        # Two joined markers may hold more. One size has all numbers of kits already.
        self.most = limits.get("max_sets") or (MOST if n > 1 else most)
        self.joins = {}  # how often two markers were put end to end, by the way they lie
        high = [range(int(min(most, q)) + 1) for q in self.want]
        if n <= SIZES:
            kits = [k for k in itertools.product(*high) if 1 <= sum(k) <= most]
        else:
            kits = {tuple(row) for row in np.eye(n)}
            for ratio, _ in itertools.chain(*candidates(data, limits, LISTED, margin)):
                kits.add(tuple(float(ratio.get(s, 0)) for s in self.order))
        self.kits = np.array(sorted(kits), float)
        self.pieces = self.kits @ self.count
        self.ideal = self.kits @ self.area
        self.top = self.allowed(self.kits)
        kits = self.kits.sum(1)
        # No marker is shorter than its longest piece.
        reach = ((self.kits > 0) * self.reach).max(1)
        self.guess = LOOSE * self.ideal * (1 + ENDS / kits**1.5 + HARD * kits)
        self.guess = np.maximum(self.guess, reach)
        self.long = (self.guess > self.table) & (kits > 1)  # most likely
        # The best markers of every ratio, and how often it was tried or is on its way.
        self.done, self.tries = {}, np.zeros(len(self.kits), int)
        self.busy, self.ready = [], False  # ratios being nested; enough plans are there
        self.seen, self.rng = [], np.random.default_rng(0)  # (ratio, log of the cloth)
        same = kits[:, None] == np.unique(kits)
        self.traits = np.hstack([np.ones((len(kits), 1)), same, self.kits / kits[:, None]])
        self.trust = np.full(self.traits.shape[1], KIND**2)
        self.trust[0] = LEVEL**2
        self.floor = np.maximum(self.ideal, reach)
        self.bad = self.floor > self.table
        self.final = np.zeros(len(self.kits), bool)  # as short as can be

    def allowed(self, kits):
        """Layers of these markers that the order has room for."""
        return np.where(kits > 0, self.want // np.maximum(kits, 1), np.inf).min(1)

    def row(self, kits):
        """The row of a ratio, a new one when it is not there yet."""
        same = np.flatnonzero((self.kits == kits).all(1))
        if len(same):
            return int(same[0])
        kits = np.array([kits], float)
        ideal = kits @ self.area
        floor = np.maximum(ideal, ((kits > 0) * self.reach).max(1))
        new = dict(kits=kits, pieces=kits @ self.count, ideal=ideal, floor=floor)
        new |= dict(top=self.allowed(kits), guess=LOOSE * ideal, long=[True])
        new |= dict(tries=[0], bad=floor > self.table, final=[False])
        for name, more in new.items():
            setattr(self, name, np.concatenate([getattr(self, name), more]))
        return len(self.kits) - 1

    def join(self, turns):
        """(row, layout) of two markers of the best plan put end to end, None when none
        fits. Those that hold the most cloth come first, each way they can lie once."""
        plan = next((plan for _, plan in self.plans(1, setup=SHARE)), {})
        left, whole = dict(plan), sum(n * self.ideal[i] for i, n in plan.items())
        ways = [(0, 0), (1, 0), (0, 1)] if turns else [(0, 0)]
        found = []
        while True:
            pairs = []
            for i, j in itertools.combinations_with_replacement(plan, 2):
                layers = left[i] // 2 if i == j else min(left[i], left[j])
                length = sum(self.done[k][0]["length"] for k in (i, j))
                pieces, kits = self.pieces[[i, j]].sum(), self.kits[[i, j]].sum()
                if pieces <= BOTH and kits <= self.most and length <= self.table:
                    pairs.append((layers * (self.ideal[i] + self.ideal[j]), i, j))
            cloth, i, j = max(pairs, default=(0, 0, 0))
            if cloth <= SEAM_CLOTH * whole:
                break
            layers = left[i] // 2 if i == j else min(left[i], left[j])
            left[i] -= layers
            left[j] -= layers
            for a, b in {(i, j), (j, i)}:
                found += [(self.joins.get((a, b, w), 0), -cloth, a, b, w) for w in ways]
        if not found:
            return None
        *_, a, b, way = min(found)
        self.joins[a, b, way] = self.joins.get((a, b, way), 0) + 1
        parts = [self.done[k][0]["placements"] for k in (a, b)]
        row = self.row(self.kits[a] + self.kits[b])
        turned = [self.turned(p) if t else p for p, t in zip(parts, way, strict=True)]
        return row, end_to_end(self.named(row), turned, self.gap)

    def turned(self, items):
        """The whole marker turned by 180 degrees."""
        far, both = marker_length(items), self.low + self.high
        return [
            {**p, "vertices": [[far - x, both - y] for x, y in p["vertices"]]} for p in items
        ]

    def named(self, i):
        pairs = zip(self.order, self.kits[i].astype(int).tolist(), strict=True)
        return {s: n for s, n in pairs if n}

    def queue(self, first=3):
        """The ratios of a few whole plans by the guess, so that there soon is one."""
        out = []
        for _ in range(first):
            cost = self.guess * np.exp(WIDE * self.rng.standard_normal(len(self.guess)))
            cost[self.bad | self.long] = math.inf
            for _, plan in self.plans(1, cost, SHARE):
                out += sorted(plan, key=lambda i: -plan[i] * self.ideal[i])
        return [int(i) for i in dict.fromkeys(out)]

    def learn(self, i, out):
        self.busy.remove(i)
        if out["ok"]:
            self.seen.append((i, math.log(out["length"] / self.ideal[i])))
            markers = self.done.setdefault(i, [])
            if all(out["placements"] != m["placements"] for m in markers):
                markers.append(out)
                markers.sort(key=lambda marker: marker["length"])
            del markers[CHOICE:]
            best = markers[0]["length"]
            self.final[i] = best <= self.floor[i] + TOL and self.tries[i] >= CHOICE
        elif i not in self.done and self.kits[i].sum() > 1:
            # One kit has no smaller marker to fall back on, so it gets all the time.
            self.bad |= (self.kits >= self.kits[i]).all(1)
            self.bad[list(self.done)] = False

    def expect(self):
        """Mean and deviation of the log of the cloth, over the area of the pieces, for
        the next try at every ratio. Learned from all tries: some orders nest best with
        two kits on a marker, others with five."""
        guess = np.log(self.guess / self.ideal)
        if not self.seen:
            return guess, np.full(len(guess), math.hypot(LEVEL, WIDE, NOISE))
        at, got = np.array([i for i, _ in self.seen]), np.array([y for _, y in self.seen])
        rows = self.traits[at]
        cross = self.trust[:, None] * rows.T
        spread = rows @ cross + (WIDE**2 + NOISE**2) * np.eye(len(at))
        gain = np.linalg.solve(spread, cross.T).T
        mean = guess + self.traits @ (gain @ (got - guess[at]))
        left = np.diag(self.trust) - gain @ cross.T
        wide = np.einsum("ij,jk,ik->i", self.traits, left, self.traits) + WIDE**2
        # What this very ratio has shown.
        many = np.bincount(at, minlength=len(mean))
        off = np.bincount(at, got - mean[at], len(mean)) / np.maximum(many, 1)
        own = np.where(many, WIDE**2 / (WIDE**2 + NOISE**2 / np.maximum(many, 1)), 0)
        wide = np.where(many, WIDE**2 * (1 - own), wide)
        return mean + own * off, np.sqrt(wide + NOISE**2)

    def layers(self, cost):
        """Layers of every ratio in the best plan, None when the order can not be made."""
        out = np.zeros(len(cost))
        for _, plan in self.plans(1, cost, SHARE):
            out[list(plan)] = list(plan.values())
        return out if out.any() else None

    def enough(self):
        """The nested markers make as many plans as the user wants to see."""
        self.ready = self.ready or len(self.plans(CHOICE)) >= CHOICE
        return self.ready

    def missing(self, cost):
        """The ratio that the first of the best plans still lacks, None when there is
        none."""
        for _, plan in self.plans(CHOICE, cost, SHARE):
            lacks = [i for i in plan if i not in self.done and i not in self.busy]
            if lacks:
                return max(lacks, key=lambda i: plan[i] * self.ideal[i] / (1 + self.tries[i]))
        return None

    def pick(self, left):
        """The ratio to nest next, when there is time for `left` more. The dice say how
        long the next try at some ratios may come out. Of those that would then be in the
        best plan, the one with the most cloth is it. None when nothing can get shorter."""
        cost = self.lengths()
        now = self.layers(cost)
        if now is None:
            return None
        if not self.enough():
            if (i := self.missing(cost)) is not None:
                return i
            self.ready = not self.busy and bool(self.plans(1))  # the limits allow no more
        mean, wide = self.expect()
        dice = self.ideal * np.exp(mean + wide * self.rng.standard_normal(len(mean)))
        some = np.zeros(len(mean), bool)
        some[self.rng.permutation(len(mean))[: max(left, 8)]] = True
        off = self.bad | self.final | ~(some | (now > 0))
        dice[off | (dice > self.table)] = math.inf
        then = self.layers(np.minimum(cost, dice))
        hope = np.zeros(1) if then is None else then * self.ideal * (dice < cost)
        if not hope.any():
            hope = now * self.ideal / (1 + self.tries) * ~self.final
        return int(np.argmax(hope)) if hope.any() else None

    def lengths(self, measured=False):
        out = np.full(len(self.kits), math.inf) if measured else 1.1 * self.guess
        out[self.bad | self.long] = math.inf
        for i, markers in list(self.done.items()):
            out[i] = markers[0]["length"]
        return out

    def prices(self, cost, use):
        """Reduced costs of the columns, as a share of their own length."""
        loose = linprog(cost[use], A_eq=self.kits[use].T, b_eq=self.want)
        if loose.x is None:
            return None
        return 1 - self.kits[use] @ loose.eqlin.marginals / cost[use]

    def plans(self, count, cost=None, setup=SETUP, most=None):
        """[(fabric, {ratio: layers})], the best first, all with other ratios. `cost` is
        the length of every ratio, those of the nested markers when there is none, and
        `most` a limit on the layers of some."""
        cost, out = self.lengths(True) if cost is None else cost, []
        use = np.flatnonzero(cost < math.inf)
        if len(use) > POOL and len(self.order) <= SIZES:
            more = self.prices(cost, use)
            if more is None:
                return []
            keep = np.argsort(more, kind="stable")[:POOL]
            use = np.union1d(use[keep], use[self.kits[use].sum(1) == 1])
        if not len(use):
            return []
        n, kits, top = len(use), self.kits[use], self.top.copy()
        for i, layers in (most or {}).items():
            top[i] = layers
        top = top[use]
        unit = float(self.want @ self.area)
        no, yes, each = np.zeros(n), np.ones(n), np.eye(n)
        # Layers x of every ratio, and y = 1 when x > 0.
        rules = [
            LinearConstraint(np.hstack([kits.T, 0 * kits.T]), self.want, self.want),
            LinearConstraint(np.hstack([each, -np.diag(top)]), -np.inf, 0),
            LinearConstraint(np.hstack([each, -each]), 0, np.inf),
            LinearConstraint(np.hstack([no, yes]), 1, max(MARKERS, len(self.order))),
        ]
        while len(out) < count:
            found = milp(
                np.hstack([cost[use] / unit, setup * yes]),
                integrality=np.ones(2 * n),
                bounds=Bounds(0, np.hstack([top, yes])),
                constraints=rules,
                options=dict(time_limit=1, mip_rel_gap=2e-4),
            )
            if found.x is None:
                break
            x = np.round(found.x[:n]).astype(int)
            plan = {int(use[k]): int(x[k]) for k in np.flatnonzero(x)}
            out.append((sum(cost[i] * m for i, m in plan.items()), plan))
            row = np.hstack([no, np.where(x > 0, 1, -1)])
            rules.append(LinearConstraint(row, -np.inf, len(plan) - 1))
        return out

def end_to_end(ratio, parts, gap=0):
    """One marker of these kits out of two, the second one behind the first."""
    ids, out, start = {}, [], 0.0
    for k, s in sets_of(ratio).items():
        ids.setdefault(s, []).append(k)
    for items in parts:
        mine = {}
        for p in items:
            if p["set_id"] not in mine:
                mine[p["set_id"]] = ids[p["size"]].pop(0)
            moved = [[x + start, y] for x, y in p["vertices"]]
            out.append({**p, "set_id": mine[p["set_id"]], "vertices": moved})
        start += marker_length(items) + gap + 2 * TOL
    return out

def takes(data, limits, margin=None):
    """Is this an order for small markers? Yes when the limits allow no others, and when
    it has one size: then the number of kits decides, and all of them can be tried. Also
    yes on a machine with many cores: more than eight of them do little for one marker."""
    if worker_count() >= CROWD:
        return True
    width = data["W"] - sum((margin or {}).get(k, 0) for k in ("bottom", "top"))
    kit = max(kit_areas(data)[s] for s in data["order"]) / width / CAUTIOUS
    fit = (limits.get("max_length") or math.inf) / kit
    return len(data["order"]) == 1 or min(limits.get("max_sets") or fit, fit) < ROOM

def reach(data):
    """The most kits that a marker of this order gets when the user gives no limit."""
    count = {s: 0 for s in data["order"]}
    for p in data["pieces"]:
        if p["size"] in count:
            count[p["size"]] += p["quantity"]
    return min(MOST, max(FEW, BOTH // max(count.values())))

def make_plans(
    data,
    nest_marker,
    limits=None,
    mode="free",
    angles=None,
    margin=None,
    seconds=60,
    count=3,
    cancel=None,
    known=None,
):
    """Like core.plan.make_plans: at least `count` plans when the limits allow, the one
    with the least fabric first. `nest_marker` also takes `workers` and `seed`. `known`
    are markers of this order from before this machine took over, by the key_of their ratio."""
    begin = time.monotonic()
    cancel = cancel or (lambda: False)
    limits = {k: v for k, v in (limits or {}).items() if v}
    margin = {"bottom": 0, "top": 0, **(margin or {})}
    pool, here = Pool(data, limits, margin), worker_count()
    lanes = here + algorithm.MORE_CORES  # the other machines take whole teams
    away = [(TEAM, True)] * (algorithm.MORE_CORES // TEAM)
    last = min(LAST, LATE * seconds)
    end = begin + seconds - last

    def nest(i, budget, workers=1, start=None, ready=None, elsewhere=False):
        with lock:
            seed = int(pool.tries[i])
            pool.tries[i] += 1
            pool.busy.append(i)
        way = functools.partial(nest_marker, workers=workers, seed=seed)
        if elsewhere:
            way = functools.partial(way, elsewhere=True)
        try:
            out = run(
                (lambda *a, **k: ready) if ready else way,
                data,
                pool.named(i),
                mode,
                angles,
                margin,
                limits.get("max_length"),
                seconds=max(0.5, budget),
                cancel=cancel,
                start=start,
            )
        except Lost:  # that says nothing about the marker
            with lock:
                pool.busy.remove(i)
            return
        with lock:
            pool.learn(i, out)

    lock = threading.RLock()
    for key, ready in (known or {}).items():
        nest(pool.row([dict(key).get(s, 0) for s in pool.order]), 1, ready=ready)
    if not (first := pool.queue()):
        return []
    queue = [i for i in first if i not in pool.done]
    work, close = (1 - GO_ON) * (seconds - last) * lanes, end - GO_ON * seconds
    each = min(
        max(SHORT, LONG * math.sqrt(work / ALL)),
        work / TRIES / (pool.pieces[first].mean() / 100),
    )
    size = each * pool.pieces / 100  # core seconds for one try
    team = max(1, min(TEAM, here, int(size[first].mean() / WAIT)))
    teams = [(team + (k < here % team), False) for k in range(here // team)] + away

    def left():
        """Until the markers of the best plan are pressed. While there are too few plans,
        nothing else is worth the time."""
        return (close if pool.enough() else end) - time.monotonic()

    def lane(squad):
        workers, elsewhere = squad
        while not cancel():
            with lock:
                if (rest := left()) <= 0.5:
                    return
                while queue and pool.bad[queue[0]]:
                    queue.pop(0)
                many = round(rest * lanes / size[list(pool.done) or ...].mean())
                i = queue.pop(0) if queue else pool.pick(many)
                if i is None:
                    return
                # A marker that did not get short enough for the table needs longer.
                worth = size[i] * 2 ** (0 if i in pool.done else min(4, pool.tries[i]))
            # The last try of a lane gets all the time that is left.
            budget = rest / max(1, round(rest * workers / worth))
            nest(i, budget, workers, elsewhere=elsewhere)

    with ThreadPoolExecutor(len(teams)) as threads:
        list(threads.map(lane, teams))

    def press_plan(until):
        """Go on with every marker of the best plan, all of them side by side."""
        best = pool.plans(1, setup=SHARE)
        if not best or cancel():
            return
        plan = best[0][1]
        cloth = {i: math.sqrt(n * pool.ideal[i] * pool.pieces[i]) for i, n in plan.items()}
        rows = [[] for _ in range(min(here, len(cloth)))]
        for i in sorted(cloth, key=cloth.get, reverse=True):
            min(rows, key=lambda r: sum(cloth[k] for k in r)).append(i)

        def press(squad):
            k, workers, elsewhere = squad
            for at, i in enumerate(rows[k]):
                share = cloth[i] / sum(cloth[j] for j in rows[k][at:])
                budget = (until - time.monotonic()) * share
                if budget > 0.5 and not cancel():
                    start = pool.done[i][0]["placements"]
                    nest(i, budget, workers, start, elsewhere=elsewhere)

        n = len(rows)
        squads = [(k, here // n + (k < here % n), False) for k in range(n)]
        squads += [(k % n, *squad) for k, squad in enumerate(away)]
        with ThreadPoolExecutor(len(squads)) as threads:
            list(threads.map(press, squads))

    def press_seams(squad):
        """Two markers of the plan as one, until the time is up or none is left."""
        workers, elsewhere = squad
        while not cancel() and (rest := end - time.monotonic()) > SEAM / 2:
            with lock:
                pair = pool.join(turns=mode != "one_way" and not angles)
            if not pair:
                return
            row, start = pair
            budget = max(SEAM, seams / 2)
            budget = rest if rest < 1.5 * budget else budget
            nest(row, budget, workers, start, elsewhere=elsewhere)

    seams = JOIN * GO_ON * seconds
    if seams < 0.6 * SEAM:
        seams = 0
    press_plan(end - seams)
    if seams:
        team = max(1, min(TEAM, here))
        squads = [(team, False)] * (here // team) + away
        with ThreadPoolExecutor(len(squads)) as threads:
            list(threads.map(press_seams, squads))
        if end - time.monotonic() > SEAM / 2:  # nothing more to join
            press_plan(end)
    out = [
        finish(data, pool, plan, which, mode, angles, limits, margin, begin)
        for plan, which in choose(pool, count)
    ]
    return sorted(out, key=lambda p: (bool(p["errors"]), p["metrics"]["fabric"]))

def compose(data, known, limits=None, mode="free", angles=None, margin=None, count=3):
    """The best plans out of `known`, valid markers by the key_of their ratio, without
    nesting anything. None are left when they do not cover the order."""
    begin = time.monotonic()
    limits = {k: v for k, v in (limits or {}).items() if v}
    margin = {"bottom": 0, "top": 0, **(margin or {})}
    pool = Pool(data, limits, margin)
    for key, items in known.items():
        items = shifted(items, margin["bottom"])
        length = marker_length(items)
        if length <= pool.table + TOL:
            row = pool.row([dict(key).get(s, 0) for s in pool.order])
            pool.done[row] = [dict(ok=True, length=length, placements=items)]
    if not pool.done:
        return []
    out = [
        finish(data, pool, plan, which, mode, angles, limits, margin, begin)
        for plan, which in choose(pool, count)
    ]
    return sorted((p for p in out if not p["errors"]), key=lambda p: p["metrics"]["fabric"])

def choose(pool, count):
    """[(plan, {ratio: which of its markers})] for the user to choose from, best first."""
    plans = [plan for _, plan in pool.plans(count)]
    out = [(plan, {}) for plan in plans]
    if not plans or len(out) >= count:
        return out
    # Tight limits leave few ratios. Then the others divide the layers in another way, or
    # have the next best markers.
    main = sorted(plans[0], key=lambda i: -plans[0][i] * pool.ideal[i])
    for i in main:
        for _, plan in pool.plans(1, most={i: plans[0][i] - 1}):
            if plan not in plans:
                plans.append(plan)
                out.append((plan, {}))
    best = {i: pool.done[i][0]["length"] for i in main}
    more = [(i, k) for i in main for k in range(1, len(pool.done[i]))]
    more.sort(key=lambda m: pool.done[m[0]][m[1]]["length"] - best[m[0]] < TOL)
    return (out + [(plans[0], {i: k}) for i, k in more])[:count]

def finish(data, pool, plan, which, mode, angles, limits, margin, begin):
    """One plan in the form of core.plan, checked. `which` marker of every ratio."""
    layers = limits.get("max_layers") or level(list(plan.values()))
    order = sorted(plan.items(), key=lambda p: -p[1])
    parts = [(pool.done[i][which.get(i, 0)], n) for i, n in order]
    result = dict(
        markers=[
            dict(marker_id=k, spreads=split(n, layers))
            for k, (_, n) in enumerate(parts, 1)
        ],
        placements=[
            dict(marker_id=k, **p)
            for k, (part, _) in enumerate(parts, 1)
            for p in part["placements"]
        ],
    )
    kits = max(int(pool.kits[i].sum()) for i in plan)
    longest = max(part["length"] for part, _ in parts)
    return dict(
        result=result,
        metrics=metrics(data, result, time.monotonic() - begin),
        errors=validate(data, result, mode, angles, limits, margin),
        suggested=dict(
            max_layers=layers,
            max_sets=limits.get("max_sets") or kits,
            max_length=limits.get("max_length") or math.ceil(longest),
        ),
    )
