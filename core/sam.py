"""SAM 2.1 tiny (Meta, Apache-2.0) as one more guess of where the cloth is in a picture.

It runs on the processor through ONNX Runtime, with the weights in models/. Without the
weights or the package there is no guess, and `cloth.find` works with its own ones. It
only sees pictures of the table: nesting never waits for it."""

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


def masks(img):
    """[map] of what lies in the middle of a picture (BGR), above zero inside. Each is
    MASK x MASK, squeezed like the picture. Empty when the model is missing or fails."""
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
        for taps in TAPS:
            points = np.array(taps, KIND[wants["input_points"]])[None, None]
            labels = np.ones((1, 1, len(taps)), np.int64)
            found = pick.run(
                ["pred_masks"], given | dict(input_points=points, input_labels=labels)
            )[0]
            out += list(np.float32(found).reshape(-1, MASK, MASK))
    except Exception as e:  # noqa: BLE001
        logging.getLogger("uvicorn.error").warning("SAM 2.1 failed: %r", e)
    return [m for m in out if (m > 0).any()]
