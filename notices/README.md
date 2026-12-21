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

Both sports cars are by **SDC Performance**, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([full terms](CC-BY-4.0.txt)). The geometry and vertex occlusion come from [Yong Su’s Showroom, revision 426d971](https://github.com/jeantimex/showroom/blob/426d97169c698a9a3f41b9e3319602c6e0c52811/ASSETS.md). The [Showroom MIT notice](Showroom-MIT.txt) covers its software. The vehicle assets retain their own licences.

- [Lamborghini Aventador LP 700-4](https://sketchfab.com/3d-models/free-lamborghini-aventador-lp-700-4-df69d51ba10146f79c8c765810ca2132) by [SDC Performance](https://sketchfab.com/3Duae). [Aurelion](https://github.com/gilddelgado/aurelion/blob/33f8014b7011a25cdc05319c0677407debe74c18/assets/models/aventador-lp700-4.glb) modified materials, separated the wing, simplified parts and compressed the model. Showroom closed the doors, levelled the axles and revised surface finishes, optics and occlusion (`aventador-lp700.glb`, `aventador-lp700.ao`).
- [Lamborghini Centenario Roadster](https://sketchfab.com/3d-models/lamborghini-centenario-roadster-sdc-938d3e3642cf4ea895c62c2a4bf6fc08) by [SDC Performance](https://sketchfab.com/Lambo_SC04), via [LynnT-2003’s model collection](https://github.com/LynnT-2003/Lamborghini-3D-Landing/tree/main/public/models). Showroom adapted the surface finishes, glass, lighting and tyre contact and added occlusion (`roadster.glb`, `roadster.ao`).

EdinburghRT [simplifies and batches the geometry](../art/cars/import.mjs), bakes occlusion into vertex colours, rebuilds the paint, trim, glass and lamps, backs the Aventador intakes and aligns the Roadster trim and wheels. The walk adds moving wheel hubs, fictional registration plates, seated drivers, brake lights and dipped beams. The comparison images show the modified cars on the Royal Mile. Vehicle names and marks belong to their respective owners. No endorsement is implied.

## People and movement

[Character credits and source inventory](character/README.md) covers the Grab3D characters, materials and motion clips used for the walking experience.

## Materials and typography

[Poly Haven](https://polyhaven.com/license) provides the original texture scans and skies under CC0. The [upstream material manifest](materials.json) records authors, original source URLs and checksums. The upstream lettering uses fonts under the SIL Open Font License, with [notices preserved here](fonts/).

## Rendering

- [ThreeRT](https://github.com/meshy-dev/ThreeRT) by Meshy LLC. [MIT notice](ThreeRT-MIT.txt) and [component notices](https://github.com/meshy-dev/ThreeRT/blob/91df81979cbcbb5569b6996ca5324fc1a580da40/THIRD_PARTY_NOTICES.md).
- [Three.js](https://github.com/mrdoob/three.js) by the three.js authors. [MIT notice](three-MIT.txt).

These credits identify the sources and do not imply endorsement.
