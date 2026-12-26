"""Joins the baked colour and light into the pictures the web loads.

    python web/blender/paint.py  folder-of-the-bake  web/src/show/hall"""

import sys

import cv2
import numpy as np

src, dst = sys.argv[1:3]
GAIN = 0.56


def smooth(light, radius, step):
    """Evens the noise of the light but keeps its edges, such as shadows."""
    x = np.log1p(np.maximum(light.astype(np.float32), 0) * 4)
    h, w = x.shape[:2]
    if step > 1:
        x = cv2.resize(x, (w // step, h // step), interpolation=cv2.INTER_AREA)
    x = cv2.medianBlur(x, 3)
    for _ in range(2):
        x = cv2.bilateralFilter(x, radius * 2 + 1, 0.3, radius * 0.8)
    if step > 1:
        x = cv2.resize(x, (w, h), interpolation=cv2.INTER_CUBIC)
    return np.maximum(np.expm1(x), 0) / 4


def screen(x):
    """Scene light to screen values. A soft shoulder keeps white things from burning out."""
    x = np.maximum(x, 0) * GAIN
    y = np.where(x < 0.45, x, 0.45 + 0.55 * (1 - np.exp(-(x - 0.45) / 0.55)))
    return np.where(y <= 0.0031308, y * 12.92, 1.055 * np.power(y, 1 / 2.4) - 0.055)


sizes = {"floor": (3, 3), "shell": (3, 1), "upper": (2, 1), "racks": (2, 1)}
for name, (radius, step) in sizes.items():
    color = np.load(f"{src}/{name}-color.npy").astype(np.float32)
    light = smooth(np.load(f"{src}/{name}-light.npy"), radius, step)
    rgb = (np.clip(screen(color * light), 0, 1) * 255 + 0.5).astype(np.uint8)[:, :, ::-1]
    print(name, rgb.shape, "mean", rgb.mean().round(1))
    def write(file, im, quality):
        cv2.imwrite(f"{dst}/{file}.webp", im, [cv2.IMWRITE_WEBP_QUALITY, quality])

    # The hall is drawn out of focus. Only the ground around the table is sharp:
    # 14 m to each side, 7.6 m behind and 5.6 m before the middle (see hall.ts).
    if name == "floor":
        m = rgb.shape[1] // 64
        write("near", rgb[int((16 - 5.6) * m) : int((16 + 7.6) * m), (32 - 14) * m : (32 + 14) * m], 80)
        rgb = cv2.resize(rgb, (1024, 512), interpolation=cv2.INTER_AREA)
    elif name == "shell":
        rgb = cv2.resize(rgb, (1024, 1024), interpolation=cv2.INTER_AREA)
    else:
        rgb = cv2.resize(rgb, (512, 512), interpolation=cv2.INTER_AREA)
    write(name, rgb, 70)
