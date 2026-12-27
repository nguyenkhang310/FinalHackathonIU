"""SAM 2.1 tiny (Meta, Apache-2.0) as one more guess of where the cloth is in a picture.

It runs on the processor through ONNX Runtime, with the weights in models/. Without the
weights or the package there is no guess, and `cloth.find` works with its own ones. It
only sees pictures of the table: nesting never waits for it. `spot` outlines a flaw of the
cloth from one tap on it."""

import logging
import os
import threading
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

HOME = Path(__file__).parents[1] / "models/sam2.1-tiny"
SIDE = 1024  # the picture is squeezed into a square of this size
MASK = 256
# The cloth covers the middle of the picture: one tap there, then three next to each other.
TAPS = ([[512, 512]], [[512, 512], [400, 512], [624, 512]])
SPOT, SURE = 0.03, 0.7  # a flaw covers at most this share, and the model is this sure
NEAR = 6  # pixels between a tap and the flaw
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]
KIND = {"tensor(float16)": np.float16, "tensor(float)": np.float32}
loading = threading.Lock()


@lru_cache(1)
def load():
    """The two halves of the model, None when they are not here."""
    try:
        import onnxruntime as ort

        rules = ort.SessionOptions()
        rules.intra_op_num_threads = min(4, os.cpu_count() or 1)
        rules.log_severity_level = 3
        rules.enable_cpu_mem_arena = False  # gives the memory back after a picture
        return [
            ort.InferenceSession(
                HOME / f"{name}_fp16.onnx", rules, providers=["CPUExecutionProvider"]
            )
            for name in ("vision_encoder", "prompt_encoder_mask_decoder")
        ]
    except Exception as e:  # noqa: BLE001 - the picture is read without it
        logging.getLogger("uvicorn.error").warning("SAM 2.1 is off: %r", e)
        return None


def ask(img, taps):
    """[(maps, scores)] for every list of taps on a picture (BGR). Taps are pixels of the
    SIDE x SIDE square. Empty when the model is missing or fails."""
    with loading:
        model = load()
    if model is None:
        return []
    see, pick = model
    square = cv2.resize(img[..., ::-1], (SIDE, SIDE)).astype(np.float32) / 255
    first = see.get_inputs()[0]
    pixels = ((square - MEAN) / STD).transpose(2, 0, 1)[None].astype(KIND[first.type])
    wants, out = {i.name: i.type for i in pick.get_inputs()}, []
    try:
        seen = see.run(None, {first.name: pixels})
        seen = {o.name: v for o, v in zip(see.get_outputs(), seen, strict=True)}
        given = {k: v for k, v in seen.items() if k in wants}
        given["input_boxes"] = np.zeros((1, 0, 4), KIND[wants["input_boxes"]])
        for tap in taps:
            points = np.array(tap, KIND[wants["input_points"]])[None, None]
            labels = np.ones((1, 1, len(tap)), np.int64)
            found, sure = pick.run(
                ["pred_masks", "iou_scores"],
                given | dict(input_points=points, input_labels=labels),
            )
            out.append((np.float32(found).reshape(-1, MASK, MASK), np.ravel(sure)))
    except Exception as e:  # noqa: BLE001
        logging.getLogger("uvicorn.error").warning("SAM 2.1 failed: %r", e)
    return out


def masks(img):
    """[map] of what lies in the middle of a picture (BGR), above zero inside. Each is
    MASK x MASK, squeezed like the picture. Empty when the model is missing or fails."""
    return [m for maps, _ in ask(img, TAPS) for m in maps if (m > 0).any()]


def spot(img, at):
    """The outline of the small thing at `at`, in pixels of the picture, None when the
    model is missing or sees nothing small there."""
    high, wide = img.shape[:2]
    best, line = SURE, None
    for maps, scores in ask(img, [[[at[0] / wide * SIDE, at[1] / high * SIDE]]]):
        for found, score in zip(maps, scores, strict=True):
            if score <= best or (found > 0).mean() > SPOT:
                continue
            mask = (cv2.resize(found, (wide, high)) > 0).astype(np.uint8)
            rims = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
            for rim in rims:
                near = cv2.pointPolygonTest(rim, (float(at[0]), float(at[1])), True)
                if near >= -NEAR and len(rim) >= 8:
                    best, line = score, rim[:, 0].astype(float)
    return line
