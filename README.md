<h1 align="center">EdinburghRT · After the Rain</h1>

<p align="center">
  <a href="https://edinburgh.threert.app/play/"><strong>Walk the Royal Mile</strong></a> &nbsp;·&nbsp;
  <a href="https://edinburgh.threert.app/hybrid/">Watch the 30s demo</a> &nbsp;·&nbsp;
  <a href="https://edinburgh.threert.app/#light">Compare the lighting</a> &nbsp;·&nbsp;
  <a href="WALK.md">Controls &amp; captures</a> &nbsp;·&nbsp;
  <a href="README.zh-CN.md">中文</a>
</p>

<a href="https://edinburgh.threert.app/"><img src="docs/after-rain.webp" width="100%" alt="A red Tesla Model Y approaches a visitor in white armour outside St Giles’ Cathedral"></a>

Walk from St Giles’ Cathedral to the arcade, get caught in a shower and follow the street lights down the steps by the red phone box. Press **M** for the 57-second guided walk. Choose weather, lighting or time of day before or during the tour to keep your own conditions. Move or turn the camera to take over. The same Three.js scene runs in a WebGPU browser and in [ThreeRT](https://github.com/meshy-dev/ThreeRT).

| [High Street in the rain](docs/high-street.webp) | [After nightfall](docs/booth.webp) |
|:--|:--|
| ![A shower along High Street](docs/high-street.webp) | ![The red kiosk under a lamp](docs/booth.webp) |

Two 2026 Tesla Model Y Performance cars meet on High Street. Ultra Red heads west and Pearl White heads east. Press **7 → 4 → H** to watch the Model Y approach after a shower. Pause with **Space** and toggle **U** to see its headlights on the wet stones. On a phone, tap **? → Watch the red Model Y**.

| [Ultra Red in the afternoon](docs/ultra-red.webp) | [Pearl White at dusk](docs/pearl-white.webp) |
|:--|:--|
| ![Red Tesla Model Y outside the cathedral](docs/ultra-red.webp) | ![White Tesla Model Y outside the lit arcade](docs/pearl-white.webp) |

## Play

- **[Web](https://edinburgh.threert.app/play/)** uses WebGPU rasterization and a sun shadow map. Allow about 220 MB for the first download and extra time for the device to compile shaders. Phones and tablets first offer the app and download only after **Walk here in the browser**. The [original first-person viewer](https://edinburgh.threert.app/classic/) remains available.
- **[ThreeRT](https://threert.dev/download/)** traces shadows, reflections and indirect light on supported hardware. On Android it needs Vulkan ray tracing (tested on the AYN Thor). Select **Open in ThreeRT** on the [landing page](https://edinburgh.threert.app/) or open `threert://github.com/threert/EdinburghRT`. The [manifest](threert.json) points to the third-person v2 package. Build 6 updates the vehicle credit and keeps the ray tracing fix from build 5. Open the walk online to refresh the package. The street and character files stay cached. Updated players also provide newer motion reconstruction, dynamic resolution and car paint reflections.

## Controls

| Action | Input |
|---|---|
| Walk or run | WASD · hold Shift to run |
| Orbit and zoom | Drag or use the arrow keys · wheel · C to re-centre |
| Afternoon, cloud, shower, clearing, dusk, night | 1–6 |
| Cathedral, High Street, looking back along the cathedral | 7, 8, 9 |
| Next location or reset | Tab or R |
| Guided walk or weather cycle only | M or Enter |
| Hold the clock and traffic, adjust the time | Space · J / K |
| Street lights, arch lamp, all lights | B, 0, L |
| Bring the red Model Y past, toggle headlights | H, U |
| Ray tracing in the native desktop sample | F6 |

**Touch.** Drag **Move** to walk and **Look** to turn. Tap **Run** to toggle running and **View** to change camera distance. **Night**, **Weather** and **Lights** control the scene. **Tour** starts or stops the guided walk and **Next** jumps to the next stop. **?** opens the full controls. The upper-left chip reports ray tracing.

**Controller.** The left stick moves and the right stick looks. Hold RT to run. A starts or stops the tour, B recentres, X cycles weather, Y switches day or night and LT toggles the lights. LB and RB change stops. The D-pad zooms, R3 changes camera distance, Start freezes time and traffic and Select resets the walk. In ThreeRT, L3 opens the game menu. On dual-screen handhelds, the Controls page includes a legend and four shortcuts.

Try **7 → 4** for the cathedral at sunset and **8 → 3** for the rainy street. Use **9 → Tab → 6** and walk towards the steps at night. The walkable area covers a section of the Old Town. Some upper storeys and the stairs are architectural interpretations. Areas outside the street model and building interiors are incomplete.

## Quick start

Use Node.js 22.18+ and a WebGPU browser.

```sh
git clone https://github.com/threert/EdinburghRT.git
cd EdinburghRT
npm ci
npm run dev
```

The first run restores the compressed geometry and checks 41 assets. Reserve at least 633 MiB for each restored scene copy. The native build makes its own copy. No account, Blender or Git LFS is required.

## Native hybrid ray tracing

Use a GPU with hardware ray queries, Rust and the [desktop prerequisites](https://github.com/meshy-dev/ThreeRT/blob/3e680a7c119e8db3b035e18be8d70abfcffe9129/webgpu/HYBRID.md). We tested the 2026 Model Y on Apple M5 with Metal and on an NVIDIA GeForce RTX 5070 Laptop GPU with Vulkan. The wet-paving comparison uses MetalFX on M5. From this checkout after `npm ci`, use a sibling SDK or set `THREERT_DIR`.

The SDK writes the lighting preset into the package as settings that older players understand. Packaging checks that every setting of [threert.json](threert.json) has arrived and stops before uploading if one is missing.

ThreeRT 0.6.7 for macOS also plays complete installations of builds 3 and 4 offline. The first switch can take several seconds while the GPU prepares shaders and tracing structures. Let the picture resume before checking the switch. See [client and project compatibility](https://github.com/meshy-dev/ThreeRT/blob/3e680a7c119e8db3b035e18be8d70abfcffe9129/docs/HYBRID-PACKAGES.md).

```sh
git clone --no-checkout https://github.com/meshy-dev/ThreeRT.git ../ThreeRT
git -C ../ThreeRT checkout --detach 3e680a7c119e8db3b035e18be8d70abfcffe9129
npm --prefix ../ThreeRT ci
npm run build
npm run test:native
npm start
```

Keep the executable with its runtime, notices and assets in `dist-walk/`. Look for `hardware ray queries: true`. The [native preset](threert.json) uses `high` with Sobol sampling, and the lamps light the fog. Automatic upscaling starts at 0.75 scale. With GPU timing available the renderer can lower that scale to target 60 FPS. The [walk guide](WALK.md) covers fixed-step recording and the eleven paired path-tracing reference views.

## An app of its own

The walk can also be installed as an app: a tap opens the street, with nothing to download. ThreeRT builds it, from the checkout in `../ThreeRT`, and [its command line](https://github.com/meshy-dev/ThreeRT/blob/main/cli/README.md) says which platforms there are and what each needs.

```sh
npm run app -- run <platform>
npm run app -- build <platform>
```

The first run fetches the simplified street, 400 MB when unpacked. Its light is in the file: what the sky and the lamps give to every corner. Rays are left for the sun, the reflections and all that moves ([`walk/still.ts`](walk/still.ts)). After a change to the street, `npm run walk:light` and `npm run walk:still` make these files again. That takes some minutes and up to 24 GB of memory.

## Development

[Shared renderer](walk/start.ts) · [Street](walk/world.ts) · [Weather](walk/forecast.ts) · [Simulation](walk/simulation.ts) · [Movement](walk/play.ts) · [Characters](notices/character/README.md) · [Traffic](walk/traffic.ts)

| Command | Purpose |
|---|---|
| `npm test` | Check types, restore assets and run CPU tests |
| `npm run test:native` | Check free walking, rain, night, lights and active hardware RT |
| `npm run walk:paving` | [Measure paving shimmer](WALK.md#check-the-wet-paving) with the camera fixed and panning (native build and FFmpeg) |
| `npm run web` | Build the landing page, walk and classic viewer under `web/dist/` |
| `npm run web:package` | Also build and verify the native shell using the SDK |
| `npm run deploy` | Maintainers with Cloudflare access can verify shared objects, upload additions and publish the [Worker](web/worker.ts) and static site |
| `npm run dev:classic` | Run the original first-person viewer in a browser |
| `npm run classic:build` · `npm run classic:start` | Build and run the original desktop viewer in `dist/` |
| `npm run classic:test` · `npm run gallery` | Run the original native smoke test and capture five classic viewpoints |

The [30-second demo](https://edinburgh.threert.app/hybrid/) opens with the red Model Y. All full-screen shots use native ThreeRT. Split views show WebView on the left and ThreeRT HybridRenderer on the right. Both sides use the same camera, movement and lighting inputs at a fixed 1/30-second step. Exposure and temporal reconstruction differ. Measure performance separately during interactive play.

The [slider](https://edinburgh.threert.app/#light) also lets you isolate two changes within ThreeRT. Switch ray tracing off and on in the passage, or switch the street lamps while ray tracing stays on.

## Share a district in Places

The optional [place declaration](place.json) describes Old Town walks, lamps and a flight route for a shared player. Run `node tools/export-place.mjs /path/to/Places` after setup with the original `geometry/` blocks and `viewer/scene/` materials available. The exporter uses the Places author kit and the local walk geometry. Give the publisher the data directory `out/place/` and the source revision for review. No Edinburgh scripts are loaded by the shared player.

The map anchor is approximate. Heights use the model's local datum in metres, with zero as a relative reference. Use the exported ground and route for navigation.

## Licence and credits

The code is under the [MIT License](LICENSE). The street, the cars, the people, the textures and the fonts are other people’s work and keep the licences named here and in [`notices/`](notices/README.md). **The two cars are for noncommercial use only.**

Both cars use the [2026 Tesla Model Y Performance](https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847) by [BloxBloger](https://sketchfab.com/BloxBloger), licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) for noncommercial use. EdinburghRT adapted the paint, lights and motion. See the [full list of changes](notices/README.md#vehicles).

White armour, pedestrians and animations adapted from [Grab3D under CC0](notices/character/README.md).

[ThreeRT](https://github.com/meshy-dev/ThreeRT) by Meshy · [Three.js](https://github.com/mrdoob/three.js) · [Edinburgh Through the Lens](https://github.com/w1379/Edinburgh-Through-the-Lens) by w1379

The original scene is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This adaptation changes scene extent, materials, lighting, navigation and camera placement. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Contains Scottish Government data © Crown copyright and OS data © Crown copyright and database right. [Full credits and notices](notices/README.md).
