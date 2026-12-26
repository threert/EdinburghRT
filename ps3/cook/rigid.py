"""The two cars and the umbrella, from the Vita's cooked shapes.

Each has three lists over one set of vertices. Wheels and cloth carry how far
they move, so a whole car or an umbrella is one draw.
"""
import struct

import numpy as np

import scenepack as sp
from city import OUT

STRIDE = 28
LAYOUT = [(0, 0, 4, "s16"), (2, 8, 1, "cmp"), (5, 12, 4, "s16"), (4, 20, 4, "u8n"), (3, 24, 4, "u8n")]
PARTS = ["red", "red glass", "white", "white glass", "canopy"]


def build(pack, materials):
    """materials: car, window, canopy, and car shade, canopy shade for the sun."""
    raw, at, made = (OUT / "edrt-rigid.bin").read_bytes(), 4, {}
    assert raw[:4] == b"ERG3"
    for name in PARTS:
        n, *counts = struct.unpack_from("<4I", raw, at)
        at += 16
        v = np.frombuffer(raw, [("p", "<i2", 3), ("n", "<i2", 3), ("d", "<i2", 3), ("s", "u1", 2), ("c", "u1", 4)], n, at)
        at += n * 24
        lists = []
        for c in counts:
            lists.append(np.frombuffer(raw, "<u2", c, at))
            at += c * 2
        out = np.zeros(n, [("p", ">i2", 4), ("n", ">u4"), ("d", ">i2", 4), ("s", "u1", 4), ("c", "u1", 4)])
        out["p"][:, :3], out["d"][:, :3], out["s"][:, :2], out["c"] = v["p"], v["d"], v["s"], v["c"]
        out["n"] = sp.cmp_normals(v["n"] / 32767)
        half = (abs(v["p"].astype(int)) + abs(v["d"].astype(int))).max(0) / 8192
        made[name] = pack.add_vertices(out.tobytes()), [(pack.add_indices(l), len(l)) for l in lists], half
    assert at == len(raw)

    def part(name, material, serves):
        vertices, ranges, half = made[name]
        return pack.part((0, 0, 0), 1 / 8192, half, materials[material], vertices, [ranges[k] for k in serves])

    for name in ("red", "white"):
        first = part(name, "car", [0, 0, 1, 1, 2, 2, 2, 2])
        part(name + " glass", "window", [0, 0, 1, 1, 2, 2, 2, 2])
        part(name, "car shade", [2])
        pack.model(name, first, 3, 2.95)
    first = part("canopy", "canopy", [0, 0, 0, 2, 2, 2, 2, 2])
    part("canopy", "canopy shade", [2])
    pack.model("canopy", first, 2, 1.3)
    print("cars and umbrella", len(raw), "bytes", flush=True)
