"""Pictures of a cloth on a table, drawn from a known camera, to test core/cloth.py."""

import cv2
import numpy as np

W, H = 1280, 960


def camera(eye, at, focal=0.75 * W):
    """Table millimetres to pixels, for a camera at `eye` that looks at `at`."""
    eye, at = np.asarray(eye, float), np.asarray(at, float)
    z = (at - eye) / np.linalg.norm(at - eye)
    x = np.cross(z, [0, 0, 1])
    x /= np.linalg.norm(x)
    turn = np.array([x, np.cross(z, x), z])
    lens = np.array([[focal, 0, W / 2], [0, focal, H / 2], [0, 0, 1]])
    full = lens @ np.c_[turn, -turn @ eye]
    return full[:, [0, 1, 3]]


def pixels(m, points):
    p = np.c_[np.asarray(points, float), np.ones(len(points))] @ m.T
    return p[:, :2] / p[:, 2:]


def cloth(length, width, shift=(0, 0), angle=0.0):
    """Four corners in millimetres: low start, low end, high end, high start."""
    a = np.radians(angle)
    turn = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    return np.array([[0, 0], [length, 0], [length, width], [0, width]]) @ turn.T + shift


def picture(
    m, corners, colour=(60, 90, 170), table=(150, 165, 175), seed=0, stripes=False
):
    rng = np.random.default_rng(seed)
    img = np.full((H * 2, W * 2, 3), table, np.float32)
    img *= np.linspace(0.8, 1.15, W * 2)[None, :, None]  # light from one side
    q = pixels(m, corners)
    k = lambda p: np.round((p * 2 + 0.5) * 16).astype(np.int32)
    shade = np.zeros(img.shape[:2], np.float32)
    cv2.fillConvexPoly(shade, k(q + [4, 5]), 1, cv2.LINE_AA, 4)
    img *= 1 - 0.3 * cv2.GaussianBlur(shade, (0, 0), 7)[..., None]
    mask = np.zeros(img.shape[:2], np.uint8)
    cv2.fillConvexPoly(mask, k(q), 255, cv2.LINE_AA, 4)
    top = np.full_like(img, colour)
    if stripes:
        c = np.asarray(corners, float)
        for t in np.arange(0.05, 1, 0.1):
            s = [c[0] + (c[3] - c[0]) * t, c[1] + (c[2] - c[1]) * t]
            s += [c[1] + (c[2] - c[1]) * (t + 0.04), c[0] + (c[3] - c[0]) * (t + 0.04)]
            cv2.fillConvexPoly(top, k(pixels(m, s)), (225, 225, 230), cv2.LINE_AA, 4)
    folds = cv2.GaussianBlur(
        rng.normal(0, 1, img.shape[:2]).astype(np.float32), (0, 0), 40
    )
    top *= 1 + 0.05 * (folds / folds.std())[..., None]
    a = mask[..., None] / 255
    img = cv2.resize(img * (1 - a) + top * a, (W, H), interpolation=cv2.INTER_AREA)
    img = cv2.GaussianBlur(img, (0, 0), 0.8) + rng.normal(0, 4, img.shape)
    return np.clip(img, 0, 255).astype(np.uint8)
