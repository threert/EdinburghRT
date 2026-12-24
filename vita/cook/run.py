# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = [
#   "numpy==2.5.5",
#   "Pillow==13.0.0",
#   "embreex==4.4.0.post1",
#   "scipy==1.18.1",
# ]
# ///
"""Convert the checked EdinburghRT scene to the Vita renderer's binary assets."""

import argparse
import hashlib
import json
import multiprocessing as mp
import struct
import subprocess
import time

import assets
import light
import lists
import mesh
import numpy as np
import pavement
import visibility
from city import CACHE, EXTRAS, MANIFEST, OUT, ROOT, City


def manifest():
    files = [
        "edrt-" + name + ".bin"
        for name in (
            "textures",
            "paths",
            "ground",
            "actors",
            "cloth",
            "district",
            "light",
            "rigid",
            "rig1",
            "rig2",
            "rig3",
            "rig4",
        )
    ]
    for label, kind, magic in [
        ("views", "index", b"EVW1"),
        ("air", "aerial", b"EAV1"),
        ("city", "mesh", b"ECT2"),
    ]:
        name = f"edrt-{label}.bin"
        version, count, parts = struct.unpack_from("<4sII", (OUT / name).read_bytes())
        if version != magic or not count or not 0 < parts <= 128:
            raise ValueError(f"Bad header in {name}")
        files.extend(f"edrt-{kind}{i}.bin" for i in range(parts))
        files.append(name)
    inventory = {}
    for name in files:
        data = (OUT / name).read_bytes()
        inventory[name] = {
            "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
        }
    content = {
        "version": 2,
        "walk": hashlib.sha256(EXTRAS.read_bytes()).hexdigest(),
        "scene": hashlib.sha256(MANIFEST.read_bytes()).hexdigest(),
        "files": inventory,
    }
    (OUT / "assets.json").write_text(json.dumps(content, indent=2) + "\n")
    print(
        f"Wrote {len(files)} assets, {sum(row['bytes'] for row in inventory.values()) / 1048576:.2f} MiB to {OUT}"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--workers",
        type=int,
        default=2,
        help="Concurrent dense visibility surveys. Allow about 3 GiB per worker.",
    )
    parser.add_argument(
        "--survey-only",
        action="store_true",
        help="Cache lighting and visibility, then stop.",
    )
    parser.add_argument(
        "--inventory",
        action="store_true",
        help="List the current files in assets.json after a partial cook.",
    )
    args = parser.parse_args()
    if args.inventory:
        return manifest()
    if args.workers < 1:
        parser.error("workers must be positive")
    started = time.monotonic()
    subprocess.run(["npm", "run", "walk:scene"], cwd=ROOT, check=True)
    subprocess.run(["node", "vita/cook/streets.mjs"], cwd=ROOT, check=True)
    print("Using cache", CACHE, flush=True)
    city = City()
    if not (CACHE / "light.npy").exists():
        light.bake(city)
    visibility.sample(city)
    # Embree contexts belong to their worker. Avoid forking an active thread pool.
    with mp.get_context("spawn").Pool(args.workers) as pool:
        for survey in (visibility.sample_detail, visibility.sample_air):
            print(survey.__name__, flush=True)
            pool.map(survey, [(i, args.workers) for i in range(args.workers)])
    if args.survey_only:
        return
    import characters

    characters.cook()
    subprocess.run(["node", "vita/cook/rigid.mjs"], cwd=ROOT, check=True)
    (OUT / "assets.json").unlink(missing_ok=True)
    assets.nav()
    assets.materials()
    mesh.build(city)
    pavement.build(city)
    with np.load(CACHE / "source.npz") as src:
        for air in (False, True):
            lists.build(
                src["target"], src["offsets"], src["tags"], src["tag_names"], air, city
            )
    manifest()
    print("Elapsed", round(time.monotonic() - started, 1), "seconds")


if __name__ == "__main__":
    main()
