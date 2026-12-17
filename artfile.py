"""
artfile: write art.json files for the website's art port.

The website reads one format, version 1. This module is the only place that
needs to know its details; generators just hand it 2D arrays.

    from artfile import save
    save("art.json", density)                 # density: 2D array, bigger = denser
    save("art.json", density, tone=warmth)    # tone: same shape, 0 = cool, 1 = warm

It can also convert files from the command line:

    python artfile.py attention.npy art.json
    python artfile.py photo.jpg art.json --tone image

The format (version 1):
    {
      "format":  "ascii-art",
      "version": 1,
      "width":   160,                 grid columns
      "height":  90,                  grid rows
      "density": "<base64>",          width*height bytes, row by row, 0 = empty ... 255 = densest
      "tone":    "<base64>"           optional, same shape, 0 = cool ... 255 = warm
    }
Without "tone", the site runs the art cool on the left to warm on the right.
The site supplies the characters, colours, motion, fades and layout, so none
of that belongs in the file.
"""

import argparse
import base64
import json
import pathlib
import sys

import numpy as np
from PIL import Image

FORMAT, VERSION = "ascii-art", 1


def _normalise(a, clip=(1, 99), gamma=1.0):
    a = np.nan_to_num(np.asarray(a, dtype=np.float32))
    lo, hi = np.percentile(a, clip)
    a = np.clip((a - lo) / max(hi - lo, 1e-9), 0, 1)
    return a ** gamma


def _resize(a01, cols, max_rows):
    h, w = a01.shape
    rows = max(2, min(max_rows, round(cols * h / w)))
    im = Image.fromarray((np.clip(a01, 0, 1) * 255).astype(np.uint8))
    return np.asarray(im.resize((cols, rows), Image.LANCZOS), dtype=np.uint8)


def _b64(a):
    return base64.b64encode(np.ascontiguousarray(a, dtype=np.uint8).tobytes()).decode()


def save(path, density, tone=None, *, cols=160, max_rows=120, clip=(1, 99), gamma=1.0, quiet=False):
    """Write an art.json. `density` and `tone` are 2D arrays of the same shape.

    density is rescaled so its `clip` percentiles map to empty and full, then raised
    to `gamma` (>1 thins the art, <1 fills it out). tone is used as given, 0 to 1.
    The grid is resized to `cols` columns, keeping its shape. Aim for the shape of
    a wide screen (about 16:9): the site crops it to fit the window.
    """
    density = np.asarray(density)
    if density.ndim != 2:
        raise ValueError(f"density must be 2D, got shape {density.shape}")
    d = _resize(_normalise(density, clip, gamma), cols, max_rows)
    out = {"format": FORMAT, "version": VERSION, "width": int(d.shape[1]), "height": int(d.shape[0]), "density": _b64(d)}

    if tone is not None:
        tone = np.asarray(tone, dtype=np.float32)
        if tone.shape != density.shape:
            raise ValueError(f"tone shape {tone.shape} doesn't match density shape {density.shape}")
        out["tone"] = _b64(_resize(np.clip(tone, 0, 1), out["width"], max_rows))

    # the art is meant to run off every edge of the page; warn if a side is nearly empty
    band_c, band_r = max(2, d.shape[1] // 10), max(2, d.shape[0] // 10)
    for name, part in {"left": d[:, :band_c], "right": d[:, -band_c:], "top": d[:band_r]}.items():
        if (part > 50).mean() < 0.05:
            print(f"Note: the {name} edge is nearly empty, so the art won't reach that side of the page.")

    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, separators=(",", ":")))
    if not quiet:
        print(f"Wrote {path} ({out['width']}x{out['height']}, {path.stat().st_size / 1024:.1f} KB)")
    return path


def _load(path, invert):
    ext = path.suffix.lower()
    if ext == ".npy":
        arr = np.load(path)
    elif ext == ".npz":
        data = np.load(path)
        arr = data[data.files[0]]
    elif ext == ".csv":
        arr = np.loadtxt(path, delimiter=",")
    else:
        img = Image.open(path).convert("RGB")
        lum = np.asarray(img.convert("L"), dtype=np.float32) / 255.0
        return (lum if invert else 1.0 - lum), img   # dark = dense, like ink on paper
    arr = np.squeeze(np.asarray(arr, dtype=np.float32))
    if arr.ndim != 2:
        sys.exit(f"Expected a 2D array, got shape {arr.shape}")
    return (-arr if invert else arr), None


def main():
    p = argparse.ArgumentParser(description="Convert an array or image into an art.json for the website.")
    p.add_argument("input", type=pathlib.Path, help=".npy / .npz / .csv (2D array) or an image")
    p.add_argument("output", type=pathlib.Path, help="where to write art.json")
    p.add_argument("--cols", type=int, default=160)
    p.add_argument("--invert", action="store_true", help="flip which end is dense")
    p.add_argument("--gamma", type=float, default=1.0, help=">1 thins the art, <1 fills it out")
    p.add_argument("--clip", type=float, nargs=2, default=(1, 99), metavar=("LO", "HI"))
    p.add_argument("--tone", choices=["x", "image"], default="x",
                   help="x: cool left, warm right (default); image: warm where the image is red/orange")
    a = p.parse_args()

    density, img = _load(a.input, a.invert)
    tone = None
    if a.tone == "image":
        if img is None:
            sys.exit("--tone image needs an image input")
        rgb = np.asarray(img, dtype=np.float32) / 255.0
        tone = np.clip(0.5 + (rgb[..., 0] - rgb[..., 2]), 0, 1)
    save(a.output, density, tone, cols=a.cols, clip=tuple(a.clip), gamma=a.gamma)


if __name__ == "__main__":
    main()
