<h1 align="center">EdinburghRT · After the Rain</h1>

<p align="center">
  <a href="https://edinburgh.threert.app/play/"><strong>Walk the Royal Mile</strong></a> &nbsp;·&nbsp;
  <a href="https://edinburgh.threert.app/hybrid/">Watch the 30s demo</a> &nbsp;·&nbsp;
  <a href="https://edinburgh.threert.app/#light">Compare the lighting</a> &nbsp;·&nbsp;
  <a href="WALK.md">Controls &amp; captures</a> &nbsp;·&nbsp;
  <a href="README.zh-CN.md">中文</a>
</p>

<a href="https://edinburgh.threert.app/"><img src="docs/after-rain.webp" width="100%" alt="A visitor in white armour on the wet paving in front of St Giles’ Cathedral"></a>

Walk from St Giles’ Cathedral to the arcade, get caught in a shower and follow the street lights down the steps by the red phone box. Press **M** for the 57-second guided walk. Choose weather, lighting or time of day before or during the tour to keep your own conditions. Move or turn the camera to take over. The same Three.js scene runs in a WebGPU browser and in [ThreeRT](https://github.com/meshy-dev/ThreeRT).

| [High Street in the rain](docs/high-street.webp) | [After nightfall](docs/booth.webp) |
|:--|:--|
| ![A shower along High Street](docs/high-street.webp) | ![The red kiosk under a lamp](docs/booth.webp) |

On High Street, a red Tesla Model Y and a pearl white Model 3 pass in opposite directions. Press **7 → 4 → H** to watch the Model Y approach after a shower. Pause with **Space** and toggle **U** to see its headlights on the wet stones. On a phone, tap **? → Watch the Model Y**.

| [Model Y in the afternoon](docs/model-y.webp) | [Model 3 at dusk](docs/model-3.webp) |
|:--|:--|
| ![Red Tesla Model Y outside the cathedral](docs/model-y.webp) | ![White Tesla Model 3 outside the lit arcade](docs/model-3.webp) |

## Play

- **[Web](https://edinburgh.threert.app/play/)** uses WebGPU rasterization and a sun shadow map. Allow about 210 MB for the first download and extra time for the device to compile shaders. Phones and tablets first offer the app and download only after **Walk here in the browser**. The [original first-person viewer](https://edinburgh.threert.app/classic/) remains available.
- **[ThreeRT](https://threert.dev/download/)** traces shadows, reflections and indirect light on supported hardware. On Android it needs Vulkan ray tracing (tested on the AYN Thor). Select **Open in ThreeRT** on the [landing page](https://edinburgh.threert.app/) or open `threert://github.com/threert/EdinburghRT`. The [manifest](threert.json) points to the third-person v2 package. Older clients may lack newer reconstruction and exposure features. Build the desktop sample below to reproduce the full renderer.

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
| Bring the Model Y past, toggle headlights | H, U |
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

The first run restores the compressed geometry and checks 42 assets. Reserve at least 621 MiB for each restored scene copy. The native build makes its own copy. No account, Blender or Git LFS is required.

## Native hybrid ray tracing

Use a GPU with hardware ray queries, Rust and the [desktop prerequisites](https://github.com/meshy-dev/ThreeRT/blob/bbed46b408bf84f8bbf799d92c7ab9aa2760feaf/webgpu/HYBRID.md). The vehicle and wet-paving changes were tested with Metal on Apple M5. Earlier versions of the walk also ran on an NVIDIA GeForce RTX 5070 Laptop GPU with Vulkan. From this checkout after `npm ci`, use a sibling SDK or set `THREERT_DIR`.

These commands combine the desktop asset and reconstruction changes in [ThreeRT #496](https://github.com/meshy-dev/ThreeRT/pull/496) with the clearcoat, motion and temporal reconstruction fixes in [ThreeRT #497](https://github.com/meshy-dev/ThreeRT/pull/497) in a fresh SDK checkout.

```sh
git clone --no-checkout https://github.com/meshy-dev/ThreeRT.git ../ThreeRT
git -C ../ThreeRT fetch origin 51d467c7b6037a7284b3f24dd4cf6aae078c9503 bbed46b408bf84f8bbf799d92c7ab9aa2760feaf
git -C ../ThreeRT checkout --detach 51d467c7b6037a7284b3f24dd4cf6aae078c9503
git -C ../ThreeRT merge --no-edit bbed46b408bf84f8bbf799d92c7ab9aa2760feaf
npm --prefix ../ThreeRT ci
npm run build
npm run test:native
npm start
```

Keep the executable with its runtime, notices and assets in `dist-walk/`. Look for `hardware ray queries: true`. The [native preset](threert.json) uses `high` with four reflection samples, six diffuse samples and one bounce each. It uses Sobol sampling, coverage repair and up to 11 shadowed lights. Automatic upscaling starts at 0.75 scale. With GPU timing available the renderer can lower that scale to target 60 FPS. The [walk guide](WALK.md) covers fixed-step recording and the eleven paired path-tracing reference views.

## Development

[Shared renderer](walk/start.ts) · [Street](walk/world.ts) · [Weather](walk/forecast.ts) · [Movement](walk/play.ts) · [Characters](notices/character/README.md) · [Traffic](walk/vehicle.ts)

| Command | Purpose |
|---|---|
| `npm test` | Check types, restore assets and run CPU tests |
| `npm run test:native` | Check free walking, rain, night, lights and active hardware RT |
| `npm run web` | Build the landing page, walk and classic viewer under `web/dist/` |
| `npm run web:package` | Also build and verify the native shell using the SDK |
| `npm run deploy` | Maintainers with Cloudflare access can verify shared objects, upload additions and publish the [Worker](web/worker.ts) and static site |
| `npm run dev:classic` | Run the original first-person viewer in a browser |
| `npm run classic:build` · `npm run classic:start` | Build and run the original desktop viewer in `dist/` |
| `npm run classic:test` · `npm run gallery` | Run the original native smoke test and capture five classic viewpoints |

The [30-second demo](https://edinburgh.threert.app/hybrid/) shows WebView on the left and native ThreeRT HybridRenderer on the right. Full-screen shots use ThreeRT. Both captures follow the same camera, movement and lighting inputs at a fixed 1/30-second simulation step. Exposure and temporal reconstruction also differ. Measure performance separately during interactive play.

The [slider](https://edinburgh.threert.app/#light) also lets you isolate two changes within ThreeRT. Switch ray tracing off and on in the passage, or switch the street lamps while ray tracing stays on.

## Credits

The [vehicle credits](notices/README.md#vehicles) cover the CC BY 4.0 models by 763468712, BaiLiping and Ameer Studio, and the paint and occlusion work adapted from [Showroom](https://github.com/jeantimex/showroom).

White armour, pedestrians and animations adapted from [Grab3D under CC0](notices/character/README.md).

[ThreeRT](https://github.com/meshy-dev/ThreeRT) by Meshy · [Three.js](https://github.com/mrdoob/three.js) · [Edinburgh Through the Lens](https://github.com/w1379/Edinburgh-Through-the-Lens) by w1379

The original scene is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This adaptation changes scene extent, materials, lighting, navigation and camera placement. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Contains Scottish Government data © Crown copyright and OS data © Crown copyright and database right. [Full credits and notices](notices/README.md).
