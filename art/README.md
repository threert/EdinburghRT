# Rebuilding the walking assets

The normal build reads the checked-in, compressed data. It needs no Python, art services or credentials. [Credits and asset licences](../notices/README.md) accompany the art.

## Traffic

The [Model Y and Model 3](../notices/README.md#vehicles) use pinned source files. From the project root, run `npm ci` and the following commands to rebuild them. Only this offline step needs Python, NumPy and Embree.

```sh
npm run walk:scene
models=../source/tesla
mkdir -p "$models"
curl -fL https://raw.githubusercontent.com/BaiLiping/bailiping.github.io/c3b48249fecb5855107dd465dd99e0713269f95d/tesla-model-y-2023/model-y.glb -o "$models/model-y.glb"
curl -fL https://raw.githubusercontent.com/jamesalmeida/tesla-infotainment/f090a05eec1aaaed684cc6c140c8e139f4fe0f48/public/car-models/tesla-model-3-2018.glb -o "$models/model-3.glb"
npx --yes @gltf-transform/cli@4.5.1 copy "$models/model-y.glb" "$models/model-y-raw.glb"
python3 -m venv "$models/bake"
"$models/bake/bin/python" -m pip install numpy==2.0.2 embreex==4.4.0.post1
PYTHON="$models/bake/bin/python" node art/cars/import.mjs "$models"
node art/character/pack.mjs
npm test
```

The Model Y download has SHA-256 `b35db04ae457ec178ff8983983a0da6620443c9e85e83171c79f3b6cd47202f0`. The copy step decodes its Draco geometry. The importer checks the SHA-256 of this decoded file and the Model 3 download, simplifies the meshes, groups parts by finish and wheel, and bakes occlusion into the opaque vertex colours. The output is a self-contained GLB in metres, +Y up and +Z forward. The walk reads the four hub centres, separate lamp finishes and clearcoat directly from each GLB. The wheels roll at the radius given by their hub height.

## Playable character and pedestrians

The normal build uses the packed models in `walk/geometry`. To reimport them, use the checked-in version of Three.js and the [pinned CC0 GLBs](../notices/character/inputs.json). Run from the project root.

```sh
npm run walk:scene
node art/character/sources.mjs ../source
node art/character/import-armor.mjs ../source/gear
node art/character/import-crowd.mjs ../source/walkers
node art/character/pack.mjs
npm test
```

The detail and rigged versions of the playable model use the same UV charts. Its three original high-resolution maps replace the embedded lower-resolution maps. The importer increases the weight of the head joint over the rigid helmet and blends the change into the neck seal. A glTF `KHR_materials_clearcoat` mask follows the polished part of the source roughness map on the same indexed skin.

The scalar mask is checked in. To regenerate it, run `node art/character/visor.mjs ../source/gear ../ThreeRT` before the armour importer. The second argument is a Node project with `sharp` installed. The checked-in mask was produced with version 0.35.5.

Pedestrians retain their original PBR maps. Vertex reduction uses the meshoptimizer WASM module bundled with Three.js.

## Surrounding buildings

The inputs are the documents and elevation data in the [pinned survey](https://github.com/w1379/Edinburgh-Through-the-Lens/tree/1bc516634d71f6487d7174be3d831fadf5babc07/survey). Place `town.osm`, `nt27se_50cm_dsm_phase5.npy`, `nt27se_50cm_dtm_phase5.npy` and `uk_os_OSTN15_NTv2_OSGBtoETRS.tif` in `../source/edin/survey`, or point `WALK_SURVEY` at the directory. Use the full files when downloading Git LFS assets.

```sh
python3 -m pip install numpy shapely pyproj scipy
python3 art/city/footprints.py
node art/character/pack.mjs
```

The [survey and derived data credits](../notices/README.md) apply to the output. The original detailed street meshes stay in place. The additional outlines provide occlusion, roof lines and reflection geometry beyond them.

## Shop signs

The build includes the finished sign atlas. To regenerate it, use Pillow 13 and provide the three variable fonts from the Google Fonts repository. The generator checks the SHA-256 digest of each font before rendering. See the [font notices](../notices/fonts/) for the SIL Open Font License.

```sh
mkdir -p /tmp/walk-fonts
for font in Cinzel EBGaramond EBGaramond-Italic
do
    family=$(printf %s "${font%-Italic}" | tr '[:upper:]' '[:lower:]')
    curl -fL "https://raw.githubusercontent.com/google/fonts/main/ofl/$family/$font%5Bwght%5D.ttf" -o "/tmp/walk-fonts/$font.ttf"
done
python3 art/city/lettering.py /tmp/walk-fonts
node art/character/pack.mjs
```
