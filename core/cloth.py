"""Find the cloth on the cutting table in a picture and lay the marker on it.

`find` returns the four corners of the cloth. `place` turns them into millimetres: how far
the cloth has moved and turned since the first picture, how long it is, and how narrow it
has become. Lengths are measured on the plane of the table, so one flat piece of cloth and
a picture that shows all four corners are enough. Pictures are never stored."""

import base64
import binascii
import itertools
import math
import os

import numpy as np

from .data import DataError, need

# Must be set before OpenCV loads: a tiny file can otherwise unpack into a huge picture.
os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", str(60_000_000))
import cv2  # noqa: E402

from . import sam  # noqa: E402

SIDE = 1280  # longest side used to measure
SMALL = 420  # longest side used to tell cloth from table
OUTLINE = 90  # points around a flaw
LENS = 0.75  # focal length over the long side of a phone picture, when it cannot be measured


def decode(text):
    """A picture sent as base64, with or without the data URL in front."""
    try:
        blob = base64.b64decode(text.rsplit(",", 1)[-1], validate=True)
        img = cv2.imdecode(np.frombuffer(blob, np.uint8), cv2.IMREAD_COLOR)
    except (binascii.Error, ValueError, cv2.error):
        img = None
    if img is None or min(img.shape[:2]) < 60:
        raise DataError("Không đọc được ảnh. Hãy chụp lại hoặc chọn ảnh JPEG, PNG.")
    k = SIDE / max(img.shape[:2])
    return (
        cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        if k < 1
        else img
    )


# --- Cloth and table ---------------------------------------------------------


def solid(mask):
    """The largest part of a mask, without holes."""
    n = max(3, round(max(mask.shape) / 90)) | 1
    kernel = np.ones((n, n), np.uint8)
    mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE, kernel)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
    found, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not found:
        return None
    best = max(found, key=cv2.contourArea)
    out = np.zeros_like(mask)
    cv2.drawContours(out, [best], -1, 1, -1)
    return out


def masks(img):
    """Several guesses of where the cloth is. A later step picks the best shape."""
    k = SMALL / max(img.shape[:2])
    small = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(cv2.GaussianBlur(small, (0, 0), 1.6), cv2.COLOR_BGR2LAB)
    lab = lab.astype(np.float32)
    h, w = lab.shape[:2]
    rim = max(3, round(0.03 * min(h, w)))
    edge = np.ones((h, w), bool)
    edge[rim:-rim, rim:-rim] = False
    colours = lab[edge]
    # Distance to the few colours of the rim, where the table and the floor are.
    rule = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 0.5)
    cv2.setRNGSeed(1)
    for kinds in (1, 3):
        _, _, mids = cv2.kmeans(colours, kinds, None, rule, 2, cv2.KMEANS_PP_CENTERS)
        far = np.min([np.linalg.norm(lab - m, axis=2) for m in mids], axis=0)
        grey = cv2.normalize(far, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        _, cut = cv2.threshold(grey, 0, 1, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        guess = solid(cut)
        if guess is not None:
            yield guess
            # The same guess, refined by a colour model of both sides.
            if 0.04 < guess.mean() < 0.95:
                yield grab(small, guess)
    box = np.zeros((h, w), np.uint8)
    box[h // 8 : -h // 8, w // 12 : -w // 12] = 1
    yield grab(small, box)
    # Closed outlines: a cloth in the colour of the table still throws a thin shadow.
    lines = cv2.Canny(cv2.GaussianBlur(small, (0, 0), 1.2), 25, 70)
    lines = cv2.dilate(lines, np.ones((3, 3), np.uint8))
    found, _ = cv2.findContours(lines, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    for c in sorted(found, key=cv2.contourArea, reverse=True)[:3]:
        if cv2.contourArea(c) > 0.04 * h * w:
            out = np.zeros((h, w), np.uint8)
            cv2.drawContours(out, [cv2.convexHull(c)], -1, 1, -1)
            yield out


def grab(small, guess):
    h, w = guess.shape
    n = max(3, round(max(h, w) / 45)) | 1
    kernel = np.ones((n, n), np.uint8)
    state = np.where(guess > 0, cv2.GC_PR_FGD, cv2.GC_PR_BGD).astype(np.uint8)
    state[cv2.erode(guess, kernel, iterations=2) > 0] = cv2.GC_FGD
    state[cv2.dilate(guess, kernel, iterations=2) == 0] = cv2.GC_BGD
    state[[0, -1]], state[:, [0, -1]] = cv2.GC_BGD, cv2.GC_BGD
    try:
        cv2.setRNGSeed(1)
        cv2.grabCut(
            small,
            state,
            None,
            np.zeros((1, 65)),
            np.zeros((1, 65)),
            3,
            cv2.GC_INIT_WITH_MASK,
        )
    except cv2.error:  # one side is empty
        return guess
    out = solid((state == cv2.GC_FGD) | (state == cv2.GC_PR_FGD))
    return guess if out is None else out


# --- Four straight sides -----------------------------------------------------


def meet(p, q):
    """Crossing of two lines given as (vx, vy, x, y)."""
    a = np.array([[p[0], -q[0]], [p[1], -q[1]]])
    if abs(np.linalg.det(a)) < 1e-6:
        return None
    t = np.linalg.solve(a, [q[2] - p[2], q[3] - p[3]])[0]
    return np.array([p[2] + t * p[0], p[3] + t * p[1]])


def quad_of(mask):
    """Four corners of a mask, from straight lines through its sides."""
    found, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not found:
        return None
    outline = max(found, key=cv2.contourArea)
    hull = cv2.convexHull(outline)
    round_, rough = cv2.arcLength(hull, True), None
    for e in np.linspace(0.01, 0.12, 23):
        rough = cv2.approxPolyDP(hull, e * round_, True)
        if len(rough) <= 4:
            break
    if rough is None or len(rough) != 4:
        return None
    rough, points = rough[:, 0].astype(float), outline[:, 0].astype(float)
    lines = []
    for i in range(4):
        a, b = rough[i], rough[(i + 1) % 4]
        d = b - a
        long = np.hypot(*d)
        t = (points - a) @ d / long**2
        off = np.abs((points - a) @ np.array([-d[1], d[0]])) / long
        near = points[(t > 0.08) & (t < 0.92) & (off < max(4, 0.05 * long))]
        if len(near) < 8:
            return None
        lines.append(
            cv2.fitLine(near.astype(np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
        )
    corners = [meet(lines[i - 1], lines[i]) for i in range(4)]
    if any(c is None for c in corners):
        return None
    return turned_right(np.array(corners))


def turned_right(q):
    """Corners in counter-clockwise order as seen in the picture."""
    x, y = q[:, 0], q[:, 1]
    return q[::-1] if np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y) > 0 else q


def sharpen(lab, q, near):
    """Move every side onto the change from table to cloth within `near` pixels of it."""
    h, w = lab.shape[:2]
    reach, lines = 2 * near, []
    for i in range(4):
        a, b = q[i], q[(i + 1) % 4]
        d = (b - a) / max(1e-9, np.hypot(*(b - a)))
        n = np.array([-d[1], d[0]])
        s = np.linspace(0.05, 0.95, 90)[:, None]
        t = np.arange(-reach - 4, reach + 5)
        at = (a + s * (b - a))[:, None] + t[None, :, None] * n
        line = cv2.remap(
            lab,
            at[..., 0].astype(np.float32),
            at[..., 1].astype(np.float32),
            cv2.INTER_LINEAR,
        )
        total = np.cumsum(np.pad(line, ((0, 0), (1, 0), (0, 0))), axis=1)
        k = 4
        c = np.arange(k, len(t) - k)
        jump = (total[:, c + 1 + k] - total[:, c + 1]) - (total[:, c] - total[:, c - k])
        power = (
            np.linalg.norm(jump, axis=2)
            / k
            * np.exp(-0.5 * (t[c] / (0.55 * reach)) ** 2)
        )
        inside = (at[:, len(t) // 2] > 1).all(1) & (
            at[:, len(t) // 2] < [w - 2, h - 2]
        ).all(1)
        best = power.argmax(1)
        good = inside & (power.max(1) > 0.5 * np.median(power.max(1)))
        if good.sum() < 12:
            lines.append(np.array([*d, *a]))
            continue
        hit = at[np.arange(len(at)), c[best]][good].astype(np.float32)
        lines.append(cv2.fitLine(hit, cv2.DIST_WELSCH, 0, 0.01, 0.01).ravel())
    corners = [meet(lines[i - 1], lines[i]) for i in range(4)]
    if any(c is None or not np.isfinite(c).all() for c in corners):
        return q
    out = np.array(corners)
    # A wild line means that the picture has no clear edge there.
    return out if np.hypot(*(out - q).T).max() < 3 * reach else q


def worth(lab, mask, q):
    """How much a guess looks like a cloth: straight sides and a change of colour on them."""
    h, w = lab.shape[:2]
    if not cv2.isContourConvex(q.astype(np.float32).reshape(-1, 1, 2)):
        return 0
    if (q < [-0.06 * w, -0.06 * h]).any() or (q > [1.06 * w, 1.06 * h]).any():
        return 0
    drawn = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(drawn, np.round(q).astype(np.int32), 1)
    share = drawn.mean()
    if not 0.03 < share < 0.97:
        return 0
    same = (drawn & mask).sum() / max(1, (drawn | mask).sum())
    steps = []
    for i in range(4):
        a, b = q[i], q[(i + 1) % 4]
        d = (b - a) / max(1e-9, np.hypot(*(b - a)))
        n = np.array([-d[1], d[0]]) * max(3, 0.012 * max(h, w))
        s = a + np.linspace(0.1, 0.9, 40)[:, None] * (b - a)
        x, y = [
            lab[
                np.clip(p[:, 1], 0, h - 1).astype(int),
                np.clip(p[:, 0], 0, w - 1).astype(int),
            ]
            for p in (s + n, s - n)
        ]
        steps.append(np.linalg.norm(x - y, axis=1).mean())
    edge = np.minimum(np.array(steps) / 12, 1).mean()
    return same**2 * (0.25 + 0.75 * edge) * min(1, share / 0.12) ** 0.5


def find(img, more=()):
    """Corners in pixels, counter-clockwise, and how sure the search is, from 0 to 1.
    `more` holds maps of core.sam. They compete with the own guesses under one rule."""
    h, w = img.shape[:2]
    lab = cv2.cvtColor(cv2.GaussianBlur(img, (0, 0), 1.0), cv2.COLOR_BGR2LAB).astype(
        np.float32
    )
    found, low = [], (SMALL * np.array([w, h]) / max(w, h)).round().astype(int)
    grown = (cv2.resize(m, low) > 0 for m in more)
    for small in itertools.chain(masks(img), map(solid, grown)):
        q = None if small is None else quad_of(small)
        if q is None:
            continue
        k = np.array([w / small.shape[1], h / small.shape[0]])
        q = (q + 0.5) * k - 0.5
        full = cv2.resize(small, (w, h), interpolation=cv2.INTER_NEAREST)
        if value := worth(lab, full, q):
            found.append((value, q))
    if not found:
        return None, 0.0
    sure = max(value for value, _ in found)
    # Good guesses differ by a few pixels. The one whose sides lie on the edge wins.
    close = []
    for value, q in found:
        if value > 0.75 * sure:
            fine = sharpen(lab, sharpen(lab, q, 5), 3)
            close += [(crisp(lab, q), 0, q), (crisp(lab, fine), 1, fine)]
    best = max(close, key=lambda c: c[:2])[2]
    return best, float(min(1, sure))


def crisp(lab, q):
    """Share of the four sides that lie on a change of colour, to about two pixels."""
    h, w = lab.shape[:2]
    out = []
    for i in range(4):
        a, b = q[i], q[(i + 1) % 4]
        d = (b - a) / max(1e-9, np.hypot(*(b - a)))
        n = np.array([-d[1], d[0]])
        s = a + np.linspace(0.03, 0.97, 120)[:, None] * (b - a)
        t = np.arange(-12, 13)
        at = (s[:, None] + t[None, :, None] * n).astype(np.float32)
        line = cv2.remap(lab, at[..., 0], at[..., 1], cv2.INTER_LINEAR)
        jump = np.linalg.norm(line[:, 4:] - line[:, :-4], axis=2)  # over four pixels
        out.append(np.mean(jump[:, 10] / np.maximum(6, jump.max(1))))
    return float(np.mean(out) + min(out))


# --- Millimetres -------------------------------------------------------------


def homography(a, b):
    out, _ = cv2.findHomography(np.asarray(a, float), np.asarray(b, float), 0)
    if out is None or not np.isfinite(out).all():
        raise DataError("Bốn góc vải chưa đúng. Hãy kéo lại từng góc.")
    return out


def move(m, points):
    p = np.c_[points, np.ones(len(points))] @ m.T
    return p[:, :2] / p[:, 2:]


def shape(q, size):
    """Length over width of a flat rectangle, from the picture of its corners alone."""
    w, h = size
    m = np.c_[q - [w / 2, h / 2], np.ones(4)]
    a, b, d, c = m[0], m[1], m[2], m[3]  # start low, end low, end high, start high
    over = lambda p, r, s: np.dot(np.cross(p, r), s)
    try:
        along = over(a, d, c) / over(b, d, c) * b - a
        up = over(a, d, b) / over(c, d, b) * c - a
    except ZeroDivisionError:
        return 1.0
    f = LENS * max(w, h)
    slope = [abs(v[2]) * f / max(1e-9, np.hypot(v[0], v[1])) for v in (along, up)]
    if min(slope) > 0.06:  # seen at an angle both ways: the lens can be measured
        square = -(along[:2] @ up[:2]) / (along[2] * up[2])
        if square > 0 and 0.45 < math.sqrt(square) / max(w, h) < 2.2:
            f = math.sqrt(square)
    size_of = lambda v: math.sqrt((v[0] ** 2 + v[1] ** 2) / f**2 + v[2] ** 2)
    return size_of(along) / max(1e-9, size_of(up))


def ordered(q, size, W, length=None, base=None):
    """Start the corners at the lower end where the marker begins."""
    turns = [np.roll(q, -k, axis=0) for k in range(4)]
    if base is not None:
        return min(turns, key=lambda t: np.hypot(*(t - base).T).sum())
    want = max(1.2, (length or 0) / W)

    def cost(t):
        along = (t[1] + t[2] - t[0] - t[3]) / 2
        # The marker runs to the right, or upwards when the cloth stands in the picture.
        back = along[0] < 0 if abs(along[0]) > abs(along[1]) else along[1] > 0
        return abs(math.log(max(1e-6, shape(t, size)) / want)) + 5 * back

    return min(turns, key=cost)


def place(q, size, W, length=None, base=None, span=None):
    """Where the marker goes on the cloth, and what changed since the first picture.

    q: corners in pixels in the order of `ordered`. base: the corners and the length of the
    first picture from the same camera. Without it this is the first picture, and the cloth
    is taken as straight and as wide as the order says. span: length of the marker."""
    if base is None:
        ratio = shape(q, size)
        length = length or ratio * W
        table = homography([[0, 0], [length, 0], [length, W], [0, W]], q)
        seen = np.array([[0, 0], [length, 0], [length, W], [0, W]], float)
    else:
        long = base["length"]
        table = homography([[0, 0], [long, 0], [long, W], [0, W]], base["corners"])
        seen = move(np.linalg.inv(table), q)
    low, end, far, top = seen
    u = (end - low) / max(1e-9, np.hypot(*(end - low)))
    n = np.array([-u[1], u[0]])
    x = lambda p: float((p - low) @ u)
    y = lambda p: float((p - low) @ n)
    # The first cut is square to the lower edge, behind the slanted end of the cloth.
    start, stop = max(0.0, x(top)), min(x(end), x(far))
    if stop - start < 0.2 * W or min(y(top), y(far)) < 0.2 * W:
        raise DataError("Bốn góc vải chưa đúng. Hãy kéo lại từng góc.")
    last = min(stop, start + span) if span else stop
    wide = lambda at: (
        y(top) + (y(far) - y(top)) * (at - x(top)) / max(1e-9, x(far) - x(top))
    )
    narrow = min(wide(start), wide(last))
    origin = low + start * u
    pose = np.array([[u[0], n[0], origin[0]], [u[1], n[1], origin[1]], [0, 0, 1]])
    # Millimetres that one pixel covers at the worst corner: the limit of this picture.
    back = np.linalg.inv(table)
    blur = max(
        np.hypot(*(move(back, [p + d]) - move(back, [p]))[0])
        for p in np.asarray(q, float)
        for d in np.eye(2)
    )
    loss = W - narrow
    first = base is None
    return dict(
        matrix=(np.diag([1 / size[0], 1 / size[1], 1]) @ table @ pose).ravel().tolist(),
        length=stop - start,
        width=W if first else min(W, narrow),
        lost=0.0 if first or loss <= max(3.0, 1.5 * blur) else math.ceil(loss + blur),
        angle=0.0 if first else math.degrees(math.atan2(u[1], u[0])),
        shift=[0.0, 0.0] if first else origin.tolist(),
        blur=float(blur),
    )


def measure(image, size, corners, W, length, span, base, quick=False):
    """The answer of /api/cloth. Corners go in and out as fractions of the picture.
    A `quick` one, for a camera that follows the cloth, does not ask the AI model."""
    sure, guesses = 1.0, []
    if corners is None:
        need(image, "Thiếu ảnh bàn cắt.")
        img = decode(image)
        size = (img.shape[1], img.shape[0])
        guesses = [] if quick else sam.masks(img)
        q, sure = find(img, guesses)
        need(q is not None, "Chưa thấy tấm vải. Hãy chụp đủ bốn góc rồi thử lại.")
    else:
        need(size and min(size) >= 10, "Thiếu kích thước ảnh.")
        q = np.array(corners) * size
        need(
            cv2.isContourConvex(q.astype(np.float32).reshape(-1, 1, 2)),
            "Bốn góc vải chưa đúng. Hãy kéo lại từng góc.",
        )
    first = None
    if base:
        first = dict(corners=np.array(base.corners) * size, length=base.length)
    if corners is None:
        q = ordered(q, size, W, length or span, first and first["corners"])
    out = place(q, size, W, length, first, span)
    return dict(
        size=[int(v) for v in size],
        corners=(q / size).tolist(),
        sure=sure,
        ai=bool(guesses),
        out=bool(((q < -2) | (q > np.array(size) + 2)).any()),
        short=bool(span and out["length"] + out["blur"] < span),
        **out,
    )


def flaw(image, at):
    """The answer of /api/cloth/flaw: the outline of the tapped flaw as fractions of the
    picture, at most OUTLINE points at even distances. None: only the tap is known."""
    need(image, "Thiếu ảnh bàn cắt.")
    img = decode(image)
    size = np.array([img.shape[1], img.shape[0]])
    line = sam.spot(img, np.array(at) * size)
    if line is None:
        return dict(outline=None)
    step = np.linspace(0, len(line), min(OUTLINE, len(line)), endpoint=False).astype(
        int
    )
    return dict(outline=(line[step] / size).tolist())
