# Scene provenance and credits

EdinburghRT’s own code is under the [MIT License](../LICENSE). What follows is not: each part keeps the licence of its author.

## Edinburgh Through the Lens

[Edinburgh Through the Lens](https://github.com/w1379/Edinburgh-Through-the-Lens) by **w1379** is the source of the street and architectural models. The export used [revision 1bc5166](https://github.com/w1379/Edinburgh-Through-the-Lens/tree/1bc516634d71f6487d7174be3d831fadf5babc07). See the [original credits](https://github.com/w1379/Edinburgh-Through-the-Lens/blob/1bc516634d71f6487d7174be3d831fadf5babc07/THIRD_PARTY.md).

The original models and scene designs are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([full terms](CC-BY-4.0.txt)). Upstream code and documentation carry the [MIT notice](Edinburgh-MIT.txt).

This viewer extracts the streets around St Giles’ Cathedral, groups triangles by material and rebases the coordinates for interactive rendering. It adapts stonework, weathering, wet paving, clothing, lighting and color for Three.js. Two height grids support walking with or without obstacles. The gallery shows this adaptation from new viewpoints rendered by ThreeRT.

## Map and elevation sources

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See the [original map extract](https://github.com/w1379/Edinburgh-Through-the-Lens/blob/1bc516634d71f6487d7174be3d831fadf5babc07/survey/town.osm).
- [Scottish Public Sector LiDAR](https://remotesensingdata.gov.scot/about), NT27SE, Phase 5, 0.5 m. Contains Scottish Government data © Crown copyright. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- [OSTN15 via PROJ](https://cdn.proj.org/uk_os_README.txt). Contains OS data © Crown copyright and database right. © Copyright and database rights Ordnance Survey Limited 2016. All rights reserved. [BSD 2-Clause notice](OSTN15-BSD-2-Clause.txt).

Edinburgh Walk adapts the surveyed street plate and window recesses, adds furnished displays and extends the street silhouette. The additional footprint and elevation table [surroundings.json](../walk/scene/surroundings.json) is available under ODbL 1.0 with the source credits above. [footprints.py](../art/city/footprints.py) describes the extraction, simplification and height estimates. Shop interiors and roof details are illustrative.

The High Street extension uses the same sources for its road centreline, elevations and building outlines. The stonework, shop fronts, signs, street furniture and working clock are artistic reconstructions. The shop names are fictional. [The sign generator](../art/city/lettering.py) uses [Cinzel](fonts/Carved-OFL.txt) and EB Garamond in [roman](fonts/Roman-OFL.txt) and [italic](fonts/Italic-OFL.txt).

## Vehicles

**[2026 Tesla Model Y Performance](https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847)** by **[BloxBloger](https://sketchfab.com/BloxBloger)**. The model is available under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) ([full terms](CC-BY-NC-4.0.txt)) for noncommercial use only. For commercial use, obtain permission from the rights holder.

The [intermediate export](https://github.com/jamesalmeida/tesla-infotainment/tree/f090a05eec1aaaed684cc6c140c8e139f4fe0f48/public/car-models) by jamesalmeida compressed the model and separated the doors. Further processing refined the panel normals, closed the doors and added paint finishes and baked vertex occlusion.

EdinburghRT [adapted the mesh](../art/cars/import.mjs) for the red and pearl white cars in the walk, gallery and films. Changes include vertex shading, clearcoat, glazing, headlamps, tail lights, the Performance badge, fictional registrations, steering, wheel motion and seated drivers. Names and marks belong to their respective owners.

## People and movement

[Character credits and source inventory](character/README.md) covers the Grab3D characters, materials and motion clips used for the walking experience.

## Materials and typography

[Poly Haven](https://polyhaven.com/license) provides the original texture scans and skies under CC0. The [upstream material manifest](materials.json) records authors, original source URLs and checksums. The upstream lettering uses fonts under the SIL Open Font License, with [notices preserved here](fonts/).

## Rendering

- The offline panel processing code carries a separate [MIT software notice](Showroom-MIT.txt).
- [ThreeRT](https://github.com/meshy-dev/ThreeRT) by Meshy LLC. [MIT notice](ThreeRT-MIT.txt) and [component notices](https://github.com/meshy-dev/ThreeRT/blob/91df81979cbcbb5569b6996ca5324fc1a580da40/THIRD_PARTY_NOTICES.md).
- [Three.js](https://github.com/mrdoob/three.js) by the three.js authors. [MIT notice](three-MIT.txt).

These credits identify the sources and do not imply endorsement.
