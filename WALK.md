# Edinburgh Walk

[中文](#中文) · [Character credits](notices/character/README.md) · [Vehicle credits](notices/README.md#vehicles) · [Art sources](art/README.md)

Edinburgh Walk is the third-person entry for [WebGPU](https://edinburgh.threert.app/play/) and native ThreeRT. Launch into free play on the Royal Mile. Press **M** for one uninterrupted 57-second walk. Cross the road, take cover under the arcade, turn towards the rain, follow the setting sun along the wet pavement and walk back past the lit windows. Move or look around to take over at any point.

## Run on desktop

Use Node 22.18 or later, a ray-query capable GPU and a local ThreeRT checkout with the Hybrid lighting and reconstruction changes. Install the SDK's dependencies and native toolchain as described in its desktop build instructions. Put ThreeRT next to this repository or set `THREERT_DIR` to its root.

```sh
npm ci
npm test
npm run walk:build
npm run walk:start
```

`walk:build` verifies the shared survey and nine Walk assets, restores the compressed geometry and writes `dist-walk/`. Keep the included credits, sources and licence notices with the desktop build. The standard `npm run build`, `npm start`, [browser preview](https://edinburgh.threert.app/play/) and hosted launch manifest now use the walk. The [original first-person viewer](https://edinburgh.threert.app/classic/) has separate `classic:build` and `classic:start` commands. No art service or API key is required.

For a faster desktop walk, try `npm start -- --quality medium --render-scale 0.5`. This keeps hardware ray tracing and the full model. At 1280 × 720 with MetalFX on Apple M5, a dusk drive took 48 ms per frame at the median, down from 107 ms with the default high preset at 0.75 scale. Keeping high quality and changing only the scale to 0.5 took 58 ms. We measured 420 frames per setting across three interleaved runs. The lower internal resolution softens the paving and the edges of the lights. Launch with `npm start` to return to the default.

## One walk, whoever draws it

[`walk/simulation.ts`](walk/simulation.ts) is the whole walk without its picture: the player and the camera, the weather and the light, the cars and the people. It imports nothing that draws, reads no page and knows no device. It takes what somebody asks for in the walk's own words ([`walk/actions.ts`](walk/actions.ts): `tour`, `night`, a stick to the left) and gives back `state`, numbers in a fixed shape. The page shows it with three.js ([`walk/world.ts`](walk/world.ts), [`walk/camera.ts`](walk/camera.ts)), and keys, pad and touch are tables of words ([`walk/keyboard.ts`](walk/keyboard.ts), [`walk/controls.ts`](walk/controls.ts)).

What is drawn changes nothing about where anybody is: a person who is left out of a small picture still walks there, and whoever is near enough to bump into is always drawn. The same input gives the same walk (`test/simulation.test.ts`).

## Every device its own picture

[`walk/quality.json`](walk/quality.json) says once, for all devices, what the walk can do with less of and what it gives up first: resolution, detail, the lens, materials, shadows, rays, the crowd, and at which point the frame rate. ThreeRT measures which stage of a frame is too slow, takes the steps this device needs and takes them back when there is room. [`walk/quality.ts`](walk/quality.ts) and `walk/start.ts` apply them. Nothing in the walk asks what device it is.

A device without memory for the survey gets the light street. `npm run walk:light` makes it from the same survey, in some minutes and with 12 GB of memory: cells with four levels of detail each, a table of what can be seen from every 3 m of walkable ground, and at every corner the light that rays found there from the sky, the sun and the lamps, over two more surfaces. The cars and the people get levels of their own. The hour, the weather and the lamps still change (`tools/light-scene.ts`, `tools/bake.ts`, `walk/baked.ts`, `walk/surfaces.ts`).

The files take 316 MiB and are not among the published ones yet. A package without them shows the survey on every device, as before.

When such a device traces rays, the street and its light come from another file. `npm run walk:still` makes it with ThreeRT's [prepare tool](https://github.com/meshy-dev/ThreeRT/blob/main/docs/PREPARE.md): each part of the street is as fine as it needs to be from where you stand, and the light of the sky and the lamps is in its corners. Rays are left for the sun, the reflections and all that moves (`tools/prepare.ts`, `walk/still.ts`). `npm run walk:light:get` fetches this file and the cars, people, glass and air that go with it, 400 MB when unpacked, instead of making them.

On a Moto G Play (2024, Adreno 610) with these files the walk opens at 15 fps, and the controller brings it to 30 within ten seconds: 92 % of 960 × 540 with four samples, geometry within 8 pixels, people within 40 m, the sun's shadows as baked.

In a ThreeRT client, **Rendering Statistics** (⇧⌘I on a Mac, the game menu on Android) shows the frame, what limits it, and every step with its reason.

## Controls

| Action | Keys |
|---|---|
| Walk, run | WASD, hold Shift |
| Look around | Drag or use arrow keys. Click for mouse look where supported. Escape releases the pointer. |
| Change distance, re-centre | Wheel, Q/E or F. Press C to centre behind the character. |
| Return to the opening view, start at shoulder height, cycle nine locations | R, Home, Tab |
| Face St Giles’ Cathedral, look down High Street towards the Tron Kirk, look back along the cathedral | 7, 8, 9 |
| Walk the route, run the clock alone | M, Enter |
| Pause time and traffic, resume | Space or P |
| Afternoon, overcast, shower, clearing, dusk, night | 1 through 6 |
| Cycle the weather at the current time | X |
| Scrub time, step by 15 minutes | Hold J or K, tap [ or ] |
| Jump between afternoon and night, jump to dusk | N, T |
| Toggle the first arch lamp, all lamps, street circuit, porch fixtures | 0, L, B, Y |
| Headlights, bring a car past | U, H |
| Indirect diffuse, indirect specular, local exposure | G, I, Z |

Press **4** and **7** to see the cathedral in the low sun. Start walking to ease the camera up to shoulder height. Turning or zooming by hand gives you control. Press **8** and **3** to watch headlights approach in the rain. Move from **5** to **6**, let the sky settle and press **Space**. Try **B** with the sun, traffic and pose frozen. Check the lit rooms, lanterns, paving and armour as you orbit. The location keys preserve the weather.

For a close look at traffic, press **7**, **4**, then **H**. The red Model Y approaches with its headlights on. Pause with **Space** as it nears the cathedral. Orbit to see the street reflected in the paint. Use **U** to switch the headlights and **I** to isolate indirect reflections in ThreeRT. Resume to see the white Model Y in the opposite lane. Both cars steer through the bends, roll on independent hubs and brake for the player.

Press **9** then **Tab** to face the stone passage by the red kiosk. Walk down both flights with **W**. The iron gate closes the lower end. Use **S** to retrace your steps before turning the camera. Try **6**, then **B** to compare the wall lanterns on and off. The stair, railings and detailed upper storeys are architectural interpretations built into the terrain.

For a sheltered lighting check, press **R**, **Tab** and **6**. Let the sky settle, then press **Space**. Toggle **0** while watching the helmet, stone and wet paving. Restore the lamp and toggle **G** to isolate the bounced diffuse contribution. Orbit the camera and try the same test facing out of the arch. Use **I** to check the view-dependent reflection separately. Each key toggles the corresponding contribution back on.

Press **?** for the full list. F6 in the desktop sample switches between raster and hybrid rendering. The GI, reflection and local exposure controls require the corresponding native features.

### Touch and controller

| Action | Touch | Standard controller |
|---|---|---|
| Walk and look | Drag **Move** and **Look** | Left and right sticks |
| Run | Toggle **Run** | Hold RT |
| Guide | **Tour** | A |
| Recenter or return to start | **?** → **Recenter** or **Back to start** | B or Select |
| Camera distance | **View** | R3 to cycle, D-pad up or down to zoom |
| Weather and time of day | **Weather**, **Night** | X, Y |
| Lamps | **Lights** | LT |
| Change stops | **Next** | LB for previous, RB for next |
| Freeze time and traffic | **?** → **Freeze / resume time** | Start |

On a phone, open **? → Watch the red Model Y** to face the approaching car. This keeps your current weather. The same menu offers **Switch headlights** and, inside ThreeRT, **Switch reflections**. If time is frozen, resume it to let the car approach.

Tour follows a 57-second route from afternoon into night. Set Weather, Night or Lights before or during the tour to walk the route in your own conditions. Move either stick to take over. Touch gestures start on labelled controls. Tapping empty space leaves the walk alone. The left stick sets speed continuously. The right stick sets angular velocity, so camera movement follows elapsed time.

ThreeRT chooses Controller on handhelds with two sticks, and Touch on a phone or when selected in the library. Physical controls keep working in Touch mode. The dual-screen Controls page lists the bindings and includes Tour, Weather, Day / Night and Next stop. L3 opens the game menu.

## Reproduce the capture

Install FFmpeg with H.264 encoding support or set `FFMPEG` to its executable. These native runs replay input events. They record a frame sequence, a state log and an MP4 under `out/`. Each recording uses a fixed simulation step. Measure interactive frame times in a separate window run.

```sh
npm run walk:record -- passage 1280x720 30
npm run walk:record -- traffic 1280x720 30
npm run walk:record -- shelter 1280x720 30
npm run walk:record -- controls 1280x720 30
npm run walk:record -- mile 1280x720 24
npm run walk:record -- close 1280x720 24
```

`passage` follows the walk. `shelter` isolates weather, lamp and indirect-light switches under the arch. `controls` covers walking, sprinting, orbit, zoom and changing location from the shoulder-height start. `mile` visits the three landmarks over 24 seconds. At 17 and 19 seconds compare the street lights off and on with the same camera and frozen simulation. `close` follows the descent to the first landing and orbits the armour as the lanterns come on. The recorder rejects raster fallback, missing geometry and pending textures.

The 18-second `traffic` recording holds the Model Y while its headlights switch off and back on at seconds 1–3. At seconds 14–16, compare both cars with indirect reflections on, off and on again. The script checks that the camera, player pose, time, traffic and other light settings stay fixed during each comparison.

## Check the wet paving

Pause the approaching Model Y with **Space**. Watch the stone joints in front of its tyres, then pan slowly across the street.

After `npm run build`, run `npm run walk:paving` with FFmpeg on your path. After checking the first two frames, it replays the `traffic` keys at 30 Hz up to 1 s by day or 14 s at dusk, leaving the simulation paused with the headlights on. Each of those marks is frame 0 for the measurements below. The command prints the active upscaler, render size, fixed and panning measurements and saves the lossless PNG sequences under `out/paving-*`. Allow about 1 GB for the two takes.

![The same Model Y and wet paving with the original and revised MetalFX inputs. The lower images show where the brightness changes between frames.](docs/paving.webp)

Both columns use the same Tesla build and camera on Apple M5 with MetalFX at 960 × 540 internal resolution. Only the native reconstruction mask changes. At narrow edges, jitter can sample a different surface on each frame. Letting MetalFX use depth and motion there keeps the joints sharp. A sudden local light change still discards old lighting.

For the right column use [commit 1436f74](https://github.com/threert/EdinburghRT/commit/1436f74ddaeda4a7b942e0bbe1af161963fa5343) of this repository with [ThreeRT b115404](https://github.com/meshy-dev/ThreeRT/commit/b115404ab81ce7a02afef5a1ab58bbdfada45687). To reproduce the left column, make a second copy of that SDK with only [pack.wgsl from 2352dff](https://github.com/meshy-dev/ThreeRT/blob/2352dff6eab3c341d9513ea1b3509c0f10075fc3/gpu/crates/reconstruction/src/pack.wgsl) substituted. Point `THREERT_DIR` to that copy, rebuild the native app and repeat `npm run walk:paving`.

The upper row shows frame 75 of a fixed view. Below it, brighter pixels mean more variation. Each pixel shows the mean absolute change in 8-bit luma across frames 40–79, multiplied by 12 for visibility. Across the foreground strip (x 32–1247, y 662–712 at 1280 × 720), the unscaled value fell from 3.22 to 0.52 by day and from 2.23 to 0.56 at dusk.

For the slow pan, we kept the simulation paused and increased camera yaw by 0.002 radians per frame from frame 80. We aligned each pair to the midpoint angle by bilinear interpolation. Over 40 pairs (frames 87–127), the mean absolute change in the same strip fell from 3.14 to 1.02 by day and from 2.34 to 1.24 at dusk.

<details>
<summary>Why the first two frames matter on Metal</summary>

The check starts a fresh run with **7**, **4** and **U** at time zero and **Space** one tick later, before traffic changes transforms. At that point the character is the only mesh updating. A Metal acceleration structure build still reads the stationary geometry. Missing those dependencies used to make the shadows disappear until the next rebuild.

![Second frame of the same pause on M5, before and after the Metal residency fix](docs/first-pose.webp)

On M5 the mean brightness rose from 51.41 to 93.15 in the earlier build (left). Keeping the stationary meshes resident during the build held it at 51.41 to 51.80 (right). With 1280 × 720 output, the check samples the cathedral wall at x 90–381 and y 432–525. It allows less than six levels of mean luma change (0–255) from frame 0 to frame 1. The PNGs are in `out/first-pose-*`.

</details>

## Compare light transport

Build the SDK's path sample in release mode. Set `THREERT_PATH_HOST` to its executable if using a custom build directory. The native Hybrid app must already be built.

```sh
npm run walk:reference -- --resolved
npm run walk:reference -- --both arch-off arch-on sunset
npm run walk:reference -- --resolved mile crown
npm run walk:reference -- --resolved ultra-red pearl-white
```

![Ultra Red and Pearl White Model Y Performance with environment reflections on the clearcoat, traced reflections and a 96-sample path reference](docs/clearcoat.webp)

Compare the red doors on the westbound car and the lower panels of the pearl white car. With environment lighting on the clearcoat (left), the bright sky appears even where the street blocks it. The traced coat (centre) picks up the darker paving and shop fronts visible in the path reference (right). The comparison uses the same incoming reflection sample for the base and clearcoat layers. Each keeps its own material response.

On Apple M5, the mean absolute RGB error against the 96-sample path reference changed from 15.60 to 9.17 on the red car and from 9.98 to 8.75 on the white car. We measured 8-bit values in the lossless captures before WebP encoding. Both crops are 608 × 304 pixels, starting at (22, 115) for Ultra Red and (145, 115) for Pearl White. The path trace still has sampling noise.

To reproduce the centre and right columns, build [commit 1436f74](https://github.com/threert/EdinburghRT/commit/1436f74ddaeda4a7b942e0bbe1af161963fa5343) of this repository with [ThreeRT b115404](https://github.com/meshy-dev/ThreeRT/commit/b115404ab81ce7a02afef5a1ab58bbdfada45687), set `THREERT_REFERENCE_SIZE=768x432` and run the last command. For the left column, use the same executable with the JavaScript from [ThreeRT 2352dff](https://github.com/meshy-dev/ThreeRT/commit/2352dff6eab3c341d9513ea1b3509c0f10075fc3) by pointing `THREERT_DIR` to a separate checkout. Run `node tools/check-walk.ts --resolved ultra-red pearl-white` and save the PNGs before changing SDKs.

The two vehicle views, `ultra-red` and `pearl-white`, frame the paint, wheels and glazing from the front quarter. The nine street views are `arch-off`, `arch-on`, `stroll`, `sunset`, `windows`, `display`, `mile`, `crown` and `close`. The last three cover the distant belfry at dusk, the backlit cathedral and the lanterns along the lower passage. The output under `out/walk-reference/` contains ungraded comparisons with a fixed exposure and common AgX tone mapping. Both renderers use the same scene state, pose, camera and environment. Hybrid inherits the lighting settings from `threert.json` and disables upscaling for a fixed pixel grid. The script checks the input records, mesh counts and geometry totals. The path run uses four bounces and disables the denoiser. The default is 96 samples at 640 × 360. Use `THREERT_REFERENCE_SPP=192` and `THREERT_REFERENCE_SIZE=896x504` for a larger comparison.

The paired test uses the intersection of the two shading paths. A continuous wet film and shared normal maps replace the live puddle cutouts and procedural rain normals on both sides. View the moving raindrops, ripples, local exposure and camera handling in the native recording. The route and inspection cameras live in the project. The renderer only receives geometry, materials, lights, camera matrices and generic render settings.

## 中文

这是网页版和原生 ThreeRT 共用的第三人称漫游。准备好支持硬件光追的 ThreeRT 桌面开发环境，在本仓库旁放置 ThreeRT，或设置 `THREERT_DIR`。依次执行上面的 `npm ci`、`npm run walk:build` 和 `npm run walk:start`。[网页版](https://edinburgh.threert.app/play/)、原生启动包和默认构建均进入漫游。[经典第一人称](https://edinburgh.threert.app/classic/)仍可独立使用。

- 玩法只有一份。[`walk/simulation.ts`](walk/simulation.ts) 是不带画面的整个漫游：人物和镜头、天气和光、车和行人，不依赖浏览器、three.js 或任何设备。键盘、手柄和触屏各是一张表，把按键翻成漫游自己的动作名（[`walk/actions.ts`](walk/actions.ts)）。画质高低不影响谁在哪里，碰得到的人一定画出来。同样的输入得到同样的漫游。
- 画质随设备自动调整。[`walk/quality.json`](walk/quality.json) 只写一次：这个场景能省什么、先省什么。ThreeRT 测出一帧里哪个环节太慢，只降有用的那几档，有余量再升回来。内存放不下完整测绘的设备改用轻量街景：`npm run walk:light` 用同一份测绘生成，建筑、车和行人都有多级细节，天光、日光和灯光用光线预先算好，时间、天气和灯仍可切换。这批文件有 316 MiB，还没有随发布包提供；没有它们时，所有设备都和以前一样加载完整测绘。在客户端里打开“渲染统计”（Mac 按 ⇧⌘I，Android 在游戏菜单里）可以看到每一步和原因。
- 若操作偏慢，可运行 `npm start -- --quality medium --render-scale 0.5`。仍使用完整车型和硬件光追，石缝和灯带边缘会稍柔和。Apple M5 在 720p、MetalFX 暮色场景下的帧时间中位数从 107 毫秒降到 48 毫秒。下次运行 `npm start` 即恢复默认画质。
- **M** 播放 57 秒连续漫步。移动或转动视角可以随时接管。**Enter** 只推进天气和时间。
- **WASD** 行走，**Shift** 跑，拖动鼠标或用方向键环看，**F** 切换距离，**C** 回正。
- **1–6** 依次选择午后、阴天、阵雨、雨后夕照、暮色和入夜。**X** 保持时间切换天气，**J / K** 连续调整时间。
- **7** 正对圣吉尔斯教堂，**8** 从高街看向特隆教堂钟楼，**9** 回望教堂侧面。试试 **7 → 4** 看夕照，**8 → 3** 看阵雨，再按 **5 → 6** 入夜。等天空稳定后按空格定住时间和车流，按 **B** 单独开关街灯和沿街门窗照明。按空格继续。行走会将低视角平滑抬到肩后，手动转动和缩放优先。
- **R** 恢复开场视角，**Home** 从原肩后视角起步，**Tab** 轮换九个位置。按 **R → Tab → 6** 进入夜间拱廊。用 **0** 单独开关头顶的灯，**L** 切换街道和拱廊照明。分别用 **G** 和 **I** 检查漫反射间接光和反射。
- **9 → Tab** 到红色电话亭旁的石巷，按住 **W** 可以下两段共 15 级石阶，到铁门前停下。保持朝向，按住 **S** 原路返回。按 **6** 等入夜，再用 **B** 开关壁灯。石阶、栏杆和部分楼层细节按街区风格补建，未逐项实测。上面的 `close` 命令可以录制一段走到平台后环看的回放。
- **7 → 4 → H** 让红色 Model Y 开灯驶来。靠近教堂时按空格暂停，转动视角观察车漆上的街景。按 **U** 切换车灯，在原生版用 **I** 单独切换间接反射。恢复时间后可看到反向行驶的白色 Model Y。手机上点 **? → Watch the red Model Y** 进入看车视角，同一菜单可切换车灯和原生反射。[车型来源与授权](notices/README.md#vehicles)
- 可玩版使用一套白甲角色和四套市民模型，街区有 16 名步行者和两名驾驶员。角色由成品 GLB 导入，授权和来源见[资产说明](notices/character/README.md)。
- 用 `traffic` 录制 18 秒双车回放。在第 1、2、3 秒对比车灯开启、关闭和恢复的效果，在第 14、15、16 秒对比两车交会时的间接反射。
- 按空格暂停后观察轮胎前的石缝，再缓慢转动镜头。[路面闪烁对照图](docs/paving.webp)使用同一辆 Model Y 和同一机位。下排标出相邻帧的亮度变化，越暗越稳定。用 Apple M5 和 MetalFX 固定机位测量湿石板，白天的平均变化从 3.22 降至 0.52，黄昏从 2.23 降至 0.56（亮度范围 0–255）。
- [启动时的阴影对照](docs/first-pose.webp)取自相同的第二帧。旧版在启动后立刻暂停时，Metal 有时会漏掉教堂和人物身上的阴影。右图用修正后的引擎渲染。
- 上面的 `mile` 命令用按键回放录制 24 秒街景。第 17 秒和第 19 秒可对照关灯和开灯。视频按固定步长录制，交互帧率需在原生窗口内单独测量。
