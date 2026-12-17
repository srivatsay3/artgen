"""
Two sources of ripples meeting in the middle, cool on the left and warm on the right.
The art the website was designed with.

    python examples/waves.py art.json --seed 7
"""

import argparse
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from artfile import save  # noqa: E402


def value_noise(x, y, seed=0):
    def h(ix, iy):
        s = np.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453
        return s - np.floor(s)
    xi, yi = np.floor(x), np.floor(y)
    xf, yf = x - xi, y - yi
    u, v = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf)
    a, b = h(xi, yi), h(xi + 1, yi)
    c, d = h(xi, yi + 1), h(xi + 1, yi + 1)
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v


def fbm(x, y, seed=0):
    return 0.65 * value_noise(x, y, seed) + 0.35 * value_noise(x * 2.3 + 7, y * 2.3 + 3, seed)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def waves(seed=1, width=320, height=180):
    rng = np.random.default_rng(seed)
    s1 = (0.16 + 0.12 * rng.random(), 0.26 + 0.14 * rng.random())
    s2 = (0.70 + 0.14 * rng.random(), 0.20 + 0.14 * rng.random())
    freq = 48 + 10 * rng.random()
    aspect = height / width
    y, x = np.mgrid[0:height, 0:width]
    x, y = x / (width - 1), y / (height - 1)

    d1 = np.hypot(x - s1[0], (y - s1[1]) * aspect)
    d2 = np.hypot(x - s2[0], (y - s2[1]) * aspect)
    anchor = np.minimum(1, 1.15 * (np.exp(-d1 * 3.4) + np.exp(-d2 * 3.4)))
    amp = np.maximum(smooth((fbm(x * 2.1, y * 2.1, seed) - 0.2) / 0.6), 0.9 * anchor)
    r1 = (0.5 + 0.5 * np.sin(d1 * freq)) * np.exp(-d1 * 2.9)
    r2 = (0.5 + 0.5 * np.sin(d2 * freq)) * np.exp(-d2 * 2.9)
    drift = 0.5 + 0.5 * np.sin(x * 9 + y * 6 + fbm(x * 2, y * 2, seed) * 5)
    glow = 0.28 * (np.exp(-(d1 ** 2) * 80) + np.exp(-(d2 ** 2) * 80))
    density = np.clip((0.55 * (r1 + r2) + 0.1 * drift) * amp + glow, 0, 1)
    tone = smooth((x - 0.3 + 0.15 * (fbm(x * 2, y * 2 + 9, seed) - 0.5)) / 0.4)
    return density, tone


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("output", type=pathlib.Path)
    p.add_argument("--seed", type=int, default=1)
    a = p.parse_args()
    density, tone = waves(a.seed)
    save(a.output, density, tone, clip=(0, 100))
