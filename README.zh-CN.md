<h1 align="center">EdinburghRT · 雨后爱丁堡</h1>

<p align="center">
  <a href="https://edinburgh.threert.app/play/"><strong>在线漫游</strong></a> &nbsp;·&nbsp;
  <a href="https://edinburgh.threert.app/hybrid/">观看 30 秒画质演示</a> &nbsp;·&nbsp;
  <a href="https://edinburgh.threert.app/#light">对比光照</a> &nbsp;·&nbsp;
  <a href="WALK.md#中文">操作和录制</a> &nbsp;·&nbsp;
  <a href="README.md">English</a>
</p>

<a href="https://edinburgh.threert.app/"><img src="docs/after-rain.webp" width="100%" alt="圣吉尔斯大教堂前，一辆红色特斯拉 Model Y 沿着雨后的石板路驶向白甲旅人"></a>

从圣吉尔斯大教堂出发，穿过街道，走进拱廊避雨。等夕阳落下，再从红色电话亭旁的石阶走进小巷。按 **M** 开始 57 秒自动漫游，随时移动或转动镜头都能接管角色。网页和原生 [ThreeRT](https://github.com/meshy-dev/ThreeRT) 共用同一个 Three.js 场景。

| [阵雨中的高街](docs/high-street.webp) | [夜幕下的电话亭](docs/booth.webp) |
|:--|:--|
| ![远处的钟楼和雨中的石板路](docs/high-street.webp) | ![街灯映在电话亭和湿石板上](docs/booth.webp) |

两辆 2026 款特斯拉 Model Y Performance 沿高街相向行驶。红车向西，白车向东。按 **7 → 4 → H** 看红车在雨后驶近。按 **空格** 暂停，再按 **U** 对比车灯在湿石板上的反光。手机上可点 **? → Watch the red Model Y** 直接看车。

| [午后的红色 Model Y](docs/ultra-red.webp) | [暮色中的珍珠白](docs/pearl-white.webp) |
|:--|:--|
| ![红色 Model Y 的车身映出教堂](docs/ultra-red.webp) | ![白色 Model Y 经过亮灯的拱廊](docs/pearl-white.webp) |

## 直接体验

- **[网页版](https://edinburgh.threert.app/play/)** 使用 WebGPU 光栅渲染和太阳阴影贴图。首次下载约 220 MB，还需要等待本机编译着色器。手机和平板会先推荐 App，点 **Walk here in the browser** 后才开始下载。也可以进入[经典第一人称版](https://edinburgh.threert.app/classic/)。
- **[ThreeRT](https://threert.dev/download/)** 在受支持的设备上使用硬件光追计算阴影、反射和间接光。Android 需要支持 Vulkan 光追的设备（已在 AYN Thor 上测试）。安装后在[首页](https://edinburgh.threert.app/)点「在 ThreeRT 中打开」，或访问 `threert://github.com/threert/EdinburghRT`。[启动清单](threert.json) 指向 v2 第三人称包。Build 6 更新了车型署名，保留了 Build 5 对旧客户端光追开关的修复。联网重新进入即可更新，街景和角色文件仍可复用。新版客户端还提供运动重建、动态分辨率和车漆反射修正。
- **[PS Vita 版](vita/README.md)** 可在支持自制软件的主机上安装独立 VPK，离线运行。主画面为 960 × 544，GXM 将离线计算的间接光与实时阴影、湿路倒影合成。按 × 开始导览，SELECT 查看地图和操作，R + SELECT 显示帧率。
- **[PlayStation 3 版](ps3/README.md)** 在支持自制软件的主机上以 30 帧运行完整的漫步。TypeScript 预先编译成机器码，画面由 ThreeRT 的原生 RSX 渲染器绘制，内部分辨率最高 1440 × 808，输出到 1080p 电视。安装包需从源码构建。

## 操作

| 操作 | 按键 |
|---|---|
| 行走、奔跑 | WASD，按住 Shift 奔跑 |
| 环看、调整距离 | 拖动鼠标或方向键，滚轮缩放，C 回正 |
| 午后、阴天、阵雨、雨后夕照、暮色、入夜 | 1–6 |
| 正对教堂、眺望高街、回望教堂侧面 | 7、8、9 |
| 切换地点、回到起点 | Tab、R |
| 自动漫游、仅播放天气和时间变化 | M、Enter |
| 暂停时间和车流、连续调整时刻 | 空格、J / K |
| 街灯、第一盏拱廊灯、全部灯光 | B、0、L |
| 让红色 Model Y 驶过、切换车灯 | H、U |
| 原生桌面程序的光追开关 | F6 |

**手机触控**　拖动左侧 **Move** 摇杆行走，右侧 **Look** 摇杆环看。点 **Run** 切换奔跑，**View** 切换镜头距离。上方的 **Night**、**Weather** 和 **Lights** 分别控制昼夜、天气和灯光。**Tour** 启停自动漫游，**Next** 前往下一站。点 **?** 展开操作说明，左上角会显示光线追踪状态。

**掌机和手柄**　左摇杆移动，右摇杆环看，按住 RT 奔跑。A 启停导览，B 回正视角，X 切换天气，Y 切换昼夜，LT 开关灯光。LB 和 RB 切换上一站和下一站，方向键上下缩放，R3 切换镜头距离，Start 暂停时间和车流，Select 回到起点。在 ThreeRT 里按 L3 打开游戏菜单。双屏掌机的下屏 Controls 页提供按键说明和四个快捷操作。

导览默认从午后走到入夜。想看雨中的街道，可以先点 **Weather** 再点 **Tour**，也可以在导览中切换天气、昼夜和灯光。推动任一摇杆就能接管行走或视角。

按 **7 → 4** 看教堂逆光，按 **8 → 3** 看雨中的高街。试试 **9 → Tab → 6**，沿着夜间亮灯的石阶向下走。可玩范围是老城的一段街区，石阶和部分楼层按当地建筑风格补建。街区边界以外和建筑内部仍有空缺。

## 开始探索

使用 Node.js 22.18 或更新版本和支持 WebGPU 的浏览器。

```sh
git clone https://github.com/threert/EdinburghRT.git
cd EdinburghRT
npm ci
npm run dev
```

首次启动会解压几何数据并校验 41 个文件。每份解压后的场景需预留约 633 MiB，原生构建还会复制一份。无需账号、Blender 或 Git LFS。

## 原生混合光追

需要支持硬件光线查询的 GPU、Rust 和 [ThreeRT 桌面编译环境](https://github.com/meshy-dev/ThreeRT/blob/b115404ab81ce7a02afef5a1ab58bbdfada45687/webgpu/HYBRID.md)。2026 款 Model Y 已在 Apple M5（Metal）和 NVIDIA GeForce RTX 5070 Laptop GPU（Vulkan）上实测。湿路面闪烁对照使用 M5 和 MetalFX。执行 `npm ci` 后，在仓库旁放置以下 ThreeRT 版本，或通过 `THREERT_DIR` 指向已有的 SDK。

这个 SDK 版本已包含 [ThreeRT #496](https://github.com/meshy-dev/ThreeRT/pull/496) 的场景路径与画面重建修正，以及 [ThreeRT #497](https://github.com/meshy-dev/ThreeRT/pull/497) 的清漆反射、运动、Metal 阴影和时域重建修正。

[ThreeRT #503](https://github.com/meshy-dev/ThreeRT/pull/503) 将画质预设展开成旧客户端能读取的参数。打包时会验证完整的基础参数和单独存放的 60 FPS 目标。使用不兼容的旧 SDK 会在上传前报错。

macOS 0.6.7 也能离线打开已经完整安装的 Build 3 和 Build 4。第一次切换光追时，着色器和光追结构的准备可能需要十几秒。等画面恢复后再查看光追状态。详见[新旧项目的兼容设计](https://github.com/meshy-dev/ThreeRT/blob/b115404ab81ce7a02afef5a1ab58bbdfada45687/docs/PROJECT-COMPATIBILITY.zh-CN.md)。

```sh
git clone --no-checkout https://github.com/meshy-dev/ThreeRT.git ../ThreeRT
git -C ../ThreeRT checkout --detach b115404ab81ce7a02afef5a1ab58bbdfada45687
npm --prefix ../ThreeRT ci
npm run build
npm run test:native
npm start
```

请保留 `dist-walk/` 下的运行时、场景和授权说明。启动日志应出现 `hardware ray queries: true`。[原生配置](threert.json)以 `high` 为基础，反射采样 4 次、漫反射采样 6 次，各反弹一次。采用 Sobol 采样和覆盖修复，最多支持 11 盏带阴影的灯。自动上采样的初始渲染比例为 0.75。设备能提供 GPU 计时时，渲染器可以降低这一比例，以 60 FPS 为目标。[漫游指南](WALK.md) 包含固定步长录制和十一组路径追踪对照的复现说明。

## 项目结构

[共享渲染流程](walk/start.ts) · [街区](walk/world.ts) · [天气](walk/forecast.ts) · [行走与相机](walk/play.ts) · [角色来源](notices/character/README.md)

| 命令 | 用途 |
|---|---|
| `npm test` | 类型检查、恢复资源和运行 CPU 测试 |
| `npm run test:native` | 在硬件光追下验证行走、阵雨、入夜和点灯 |
| `npm run walk:paving` | [测量固定机位和慢转镜头时的路面闪烁](WALK.md#check-the-wet-paving)，需先构建原生版并安装 FFmpeg |
| `npm run web` | 构建首页、第三人称和经典版到 `web/dist/` |
| `npm run web:package` | 同时使用 SDK 构建原生包并校验 |
| `npm run deploy` | 有 Cloudflare 权限的维护者可以核对已有资源，上传新增文件，发布 [Worker](web/worker.ts) 和静态站点 |
| `npm run dev:classic` | 本地运行经典第一人称网页 |
| `npm run classic:build` · `npm run classic:start` | 构建并运行 `dist/` 下的经典桌面版 |
| `npm run classic:test` · `npm run gallery` | 经典版的原生测试和五个机位的截图 |

[30 秒画质演示](https://edinburgh.threert.app/hybrid/)从红色 Model Y 行驶的近景开始。全屏镜头均来自原生 ThreeRT。分屏左侧为 WebView，右侧为 ThreeRT HybridRenderer。两端使用相同的机位、人物动作和光照输入，每帧推进 1/30 秒。曝光与时序重建方式有所不同。交互帧率需在试玩时另行测量。

[对比滑块](https://edinburgh.threert.app/#light)还提供两组原生 ThreeRT 对照。可以在拱廊中单独切换光追，也可以保持光追开启，只切换街灯。

## 署名

红白两辆车都采用 [BloxBloger](https://sketchfab.com/BloxBloger) 创作的 [2026 Tesla Model Y Performance](https://sketchfab.com/3d-models/2026-tesla-model-y-performance-8a0bc252f9da4015a02a7bd99efd4847) 模型，按 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 许可，仅限非商业使用。EdinburghRT 调整了车漆、灯光和车辆动画。详见[模型来源与改动](notices/README.md#vehicles)。

白甲、行人和角色动作改编自 [Grab3D 的 CC0 资产](notices/character/README.md)。

[ThreeRT 原仓库](https://github.com/meshy-dev/ThreeRT) · [Three.js](https://github.com/mrdoob/three.js) · [w1379 的场景原作](https://github.com/w1379/Edinburgh-Through-the-Lens)

原版爱丁堡街景采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。本项目调整了场景范围、材质、灯光、行走方式和相机位置。地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。Contains Scottish Government data © Crown copyright. Contains OS data © Crown copyright and database right. [完整来源和授权说明](notices/README.md)。
