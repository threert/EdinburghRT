import { appFunnel, insideThreeRT, mountDemoKit, type Control, type Copy, type RenderStatus } from '@threert/demo-kit'

/** The renderer surface ThreeRT's hybrid WebGPURenderer adds. A browser renderer has none of it. */
type Stats = { active?: boolean; rasterReason?: string | null } | null | undefined
type Hybrid = {
  rayTracing?: { enabled: boolean; available: boolean; stats?: Stats }
  rayTracingEnabled?: boolean
  getHybridStats?(): Stats
}

export const app = {
  open: 'threert://github.com/threert/EdinburghRT',
  download: 'https://threert.dev/download/',
  testflight: 'https://testflight.apple.com/join/txC8NUBS',
  testflightApp: 'https://apps.apple.com/app/testflight/id899247664',
  opensOnAndroid: true,
}

export const copy: Partial<Copy> = {
  browserBody: 'This page rasterizes the Royal Mile with WebGPU and a single sun shadow map.',
  appBody:
    'ThreeRT traces the light instead: every lamp casts its own shadows, wet paving reflects the windows and light bounces off the stone.',
  androidNote: 'Needs an Android device with Vulkan ray tracing. Tested on the AYN Thor; other devices may not open the walk.',
}

const keyboard: Control[] = [
  { keys: ['W', 'A', 'S', 'D'], label: 'walk' },
  { keys: ['Shift'], label: 'run' },
  { gesture: 'drag', label: 'look' },
  { keys: ['1–6'], label: 'weather' },
  { keys: ['M'], label: 'guided walk' },
]
const touch: Control[] = [
  { gesture: 'drag left', label: 'walk, far to run' },
  { gesture: 'drag right', label: 'look' },
  { gesture: 'hold', label: 'lights' },
]
const moreKeyboard: Control[] = [
  { keys: ['←', '↑', '↓', '→'], label: 'look' },
  { keys: ['Q', 'E'], label: 'zoom, or the wheel' },
  { keys: ['F'], label: 'camera distance' },
  { keys: ['C'], label: 'centre behind you' },
  { keys: ['Tab'], label: 'next stop' },
  { keys: ['7', '8', '9'], label: 'cathedral, High Street, looking back' },
  { keys: ['R'], label: 'back to the start' },
  { keys: ['Space'], label: 'hold time and traffic' },
  { keys: ['J', 'K'], label: 'scrub the clock' },
  { keys: ['X'], label: 'next weather' },
  { keys: ['L'], label: 'all lights' },
  { keys: ['B'], label: 'street lights' },
  { keys: ['H'], label: 'bring a car past' },
  { keys: ['Esc'], label: 'free the mouse' },
]
const moreTouch: Control[] = [
  { gesture: 'tap upper left', label: 'day or night' },
  { gesture: 'tap upper right', label: 'weather' },
  { gesture: 'tap lower left', label: 'guided walk' },
  { gesture: 'tap lower right', label: 'next stop' },
]
const nativeOnly: Control[] = [
  { keys: ['G'], label: 'bounced light on or off' },
  { keys: ['I'], label: 'reflections on or off' },
  { keys: ['Z'], label: 'local exposure' },
]

function rayStatus(renderer: Hybrid): RenderStatus {
  // The desktop sample (webgpu/entry) has only the flag and the stats.
  const flag = renderer.rayTracingEnabled
  const rt = renderer.rayTracing ?? (flag === undefined ? undefined : { enabled: flag, available: true, stats: undefined })
  if (!rt || !rt.available) return { rayTracing: 'unavailable' }
  if (!rt.enabled) return { rayTracing: 'off' }
  // getHybridStats() is recent (ThreeRT #458). Older clients have the same
  // object as rayTracing.stats, or nothing: then the switch is all we know.
  const stats = renderer.getHybridStats?.() ?? rt.stats
  if (!stats || stats.active) return { rayTracing: 'on' }
  if (typeof stats.rasterReason === 'string')
    return { rayTracing: 'pending', detail: 'Drawing raster for now: ' + stats.rasterReason }
  return { rayTracing: 'pending' }
}

/** Corner hints while walking, in the browser and in the ThreeRT clients. */
export function mountHints(renderer: unknown, tour: () => void) {
  const native = insideThreeRT()
  return mountDemoKit({
    title: 'Royal Mile',
    storage: 'edinburghrt',
    native,
    status: native ? () => rayStatus(renderer as Hybrid) : undefined,
    controls: { keyboard, touch },
    more: { keyboard: native ? [...moreKeyboard, ...nativeOnly] : moreKeyboard, touch: moreTouch },
    actions: [{ label: 'Guided walk', run: tour }],
    links: [
      { label: 'EdinburghRT', href: '/' },
      { label: 'First-person walk', href: '/classic/' },
      { label: 'Source', href: 'https://github.com/threert/EdinburghRT' },
    ],
    app,
    copy,
  })
}

/** The way to ThreeRT on this platform, for the loading screen. */
export const funnel = () => appFunnel({ app, copy, storage: 'edinburghrt' })
