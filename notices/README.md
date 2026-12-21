# Scene provenance and credits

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

The red and pearl white cars use the [2026 Tesla Model Y Performance](https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847) by [BloxBloger](https://sketchfab.com/BloxBloger), published under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) ([full terms](CC-BY-NC-4.0.txt)). The [intermediate rig](https://github.com/jamesalmeida/tesla-infotainment/tree/f090a05eec1aaaed684cc6c140c8e139f4fe0f48/public/car-models) separates the closures and axles.

Yong Su’s [Showroom](https://github.com/jeantimex/showroom/blob/01f8102d1adf60e7a439faffd8c977b3a3d07807/ASSETS.md) provides the [model](https://github.com/jeantimex/showroom/blob/01f8102d1adf60e7a439faffd8c977b3a3d07807/public/models/model-y.glb), [baked visibility](https://github.com/jeantimex/showroom/blob/01f8102d1adf60e7a439faffd8c977b3a3d07807/public/models/model-y.ao), [panel refinement](https://github.com/jeantimex/showroom/blob/01f8102d1adf60e7a439faffd8c977b3a3d07807/vehicles/tesla/model-y/panel-normals.js) and [finishes](https://github.com/jeantimex/showroom/blob/01f8102d1adf60e7a439faffd8c977b3a3d07807/vehicles/tesla/model-y/index.js). The [MIT notice](Showroom-MIT.txt) covers the software. The public vehicle licence is noncommercial. EdinburghRT uses the vehicle with separate project permission. No additional permission is granted to downstream users.

EdinburghRT [repackages the refined mesh](../art/cars/import.mjs) for two independent cars in motion. Changes include vertex shading, street lighting, clearcoat, glazing, projector and tail lamp profiles, the Performance badge, fictional registrations, steering, wheel motion and seated drivers. The gallery and videos show these adaptations. Names and marks belong to their respective owners. No endorsement is implied.

## People and movement

[Character credits and source inventory](character/README.md) covers the Grab3D characters, materials and motion clips used for the walking experience.

## Materials and typography

[Poly Haven](https://polyhaven.com/license) provides the original texture scans and skies under CC0. The [upstream material manifest](materials.json) records authors, original source URLs and checksums. The upstream lettering uses fonts under the SIL Open Font License, with [notices preserved here](fonts/).

## Rendering

- [ThreeRT](https://github.com/meshy-dev/ThreeRT) by Meshy LLC. [MIT notice](ThreeRT-MIT.txt) and [component notices](https://github.com/meshy-dev/ThreeRT/blob/91df81979cbcbb5569b6996ca5324fc1a580da40/THIRD_PARTY_NOTICES.md).
- [Three.js](https://github.com/mrdoob/three.js) by the three.js authors. [MIT notice](three-MIT.txt).

These credits identify the sources and do not imply endorsement.
