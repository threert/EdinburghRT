# Rebuilding the walking assets

The normal build reads the checked-in, compressed data. It needs no Python, art services or credentials. [Credits and asset licences](../notices/README.md) accompany the art.

## Traffic

Both cars use one [2026 Model Y Performance](../notices/README.md#vehicles) from [Showroom](https://github.com/jeantimex/showroom/blob/01f8102d1adf60e7a439faffd8c977b3a3d07807/ASSETS.md). The [asset terms](../notices/CC-BY-NC-4.0.txt) are separate from the MIT software licence. To reproduce the checked-in file, run these commands from the project root. Keep the source folder under the project so the pinned panel code resolves the same copy of Three.js as the importer.

```sh
npm ci
npm run walk:scene
source_url=https://raw.githubusercontent.com/jeantimex/showroom/01f8102d1adf60e7a439faffd8c977b3a3d07807
models=out/showroom
mkdir -p "$models"
curl -fL "$source_url/public/models/model-y.glb" -o "$models/model-y.glb"
curl -fL "$source_url/public/models/model-y.ao" -o "$models/model-y.ao"
curl -fL "$source_url/vehicles/tesla/model-y/panel-normals.js" -o "$models/panel-normals.mjs"
node art/cars/import.mjs "$models"
node art/character/pack.mjs
npm test
```

The importer checks all three SHA-256 digests before loading the refinement code. It decodes the packed vertices, aligns the body to +Z in metres and runs Showroom’s curved-panel pass. The 444,376 visibility values follow the exact mesh traversal order, including glass. Only after matching them does it split the axles into four hubs and sharpen the spoke edges. The finished geometry preserves all 828,908 refined triangles, plus the two sets of plate lettering.

The browser and ThreeRT each read a single self-contained GLB. The two instances share vertex and index buffers, with separate paint, lamps, drivers and wheel transforms. No network requests to Showroom, texture transcoder or Python runtime are required to play.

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
