"""Cosine-weighted vertex AO adapted from jeantimex/showroom tools/bake.py.
Copyright (c) 2026 Yong Su. MIT, see ../../notices/Showroom-MIT.txt.
"""
import sys

import numpy as np
from embreex import rtcore_scene
from embreex.mesh_construction import TriangleMesh

data = sys.stdin.buffer.read()
count = int.from_bytes(data[:4], 'little')
points, normals = np.frombuffer(data, '<f4', 6 * count, 4).reshape(2, count, 3).copy()
faces = np.frombuffer(data, '<i4', offset=4 + 24 * count).reshape(-1, 3).copy()
scene = rtcore_scene.EmbreeScene()
mesh = TriangleMesh(scene, points, faces)
origins = points + normals * 0.002
weight = np.zeros(count)
blocked = np.zeros(count)
# A spherical Fibonacci sequence with a short falloff for panel seams.
samples = 128
for i in range(samples):
    z = 1 - 2 * (i + 0.5) / samples
    r = (1 - z * z) ** 0.5
    angle = i * 2.39996323
    ray = np.array([r * np.cos(angle), z, r * np.sin(angle)], dtype=np.float32)
    cosine = (normals * ray).sum(axis=1)
    valid = cosine > 0
    start = origins[valid]
    dist = scene.run(start, np.tile(ray, (len(start), 1)), query='DISTANCE')
    weight[valid] += cosine[valid]
    blocked[valid] += cosine[valid] * np.maximum(0, 1 - dist / 0.58) ** 2
visibility = 1 - blocked / np.maximum(weight, 0.001)
sys.stdout.buffer.write(np.clip(visibility * 255 + 0.5, 0, 255).astype('uint8').tobytes())
