import { appFunnel, insideThreeRT, mountDemoKit, type Control, type Copy, type RenderStatus, type TwinStickControls } from '@threert/demo-kit'

import type { play } from './play.ts'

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
  { gesture: 'Move', label: 'walk with the left stick' },
  { gesture: 'Look', label: 'turn with the right stick' },
  { gesture: 'Run', label: 'toggle running' },
  { gesture: 'View', label: 'camera distance' },
]
const gamepad: Control[] = [
  { keys: ['LS'], label: 'walk' },
  { keys: ['RS'], label: 'look' },
  { keys: ['RT'], label: 'run' },
  { keys: ['A'], label: 'guided walk' },
]
const moreGamepad: Control[] = [
  { keys: ['B'], label: 'recenter' },
  { keys: ['X'], label: 'weather' },
  { keys: ['Y'], label: 'day or night' },
  { keys: ['LT'], label: 'lights' },
  { keys: ['LB', 'RB'], label: 'previous or next stop' },
  { keys: ['↑', '↓'], label: 'zoom' },
  { keys: ['R3'], label: 'camera distance' },
  { keys: ['Start'], label: 'freeze time and traffic' },
  { keys: ['Select'], label: 'back to the start' },
]
const moreKeyboard: Control[] = [
  { keys: ['←', '↑', '↓', '→'], label: 'look' },
  { keys: ['Q', 'E'], label: 'zoom, or the wheel' },
  { keys: ['F'], label: 'camera distance' },
  { keys: ['C'], label: 'centre behind you' },
  { keys: ['PgUp', 'Tab'], label: 'previous or next stop' },
  { keys: ['N'], label: 'day or night' },
  { keys: ['7', '8', '9'], label: 'cathedral, High Street, looking back' },
  { keys: ['R'], label: 'back to the start' },
  { keys: ['Space'], label: 'hold time and traffic' },
  { keys: ['J', 'K'], label: 'scrub the clock' },
  { keys: ['X'], label: 'next weather' },
  { keys: ['L'], label: 'all lights' },
  { keys: ['B'], label: 'street lights' },
  { keys: ['H'], label: 'call the red Model Y' },
  { keys: ['U'], label: 'switch headlights' },
  { keys: ['Esc'], label: 'free the mouse' },
]
const moreTouch: Control[] = [
  { gesture: 'Night', label: 'switch day and night' },
  { gesture: 'Weather', label: 'rain, wet streets or clear' },
  { gesture: 'Lights', label: 'switch the lights' },
  { gesture: 'Tour', label: 'start or stop the guided walk' },
  { gesture: 'Next', label: 'next stop' },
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
export function mountHints(renderer: unknown, game: Pick<ReturnType<typeof play>, 'press'>, sticks: TwinStickControls) {
  const native = insideThreeRT()
  return mountDemoKit({
    title: 'Royal Mile',
    storage: 'edinburghrt',
    native,
    status: native ? () => rayStatus(renderer as Hybrid) : undefined,
    input: sticks.input,
    touchHUD: true,
    controls: { keyboard, touch, gamepad },
    more: {
      keyboard: native ? [...moreKeyboard, ...nativeOnly] : moreKeyboard,
      touch: moreTouch,
      gamepad: moreGamepad,
    },
    actions: [
      { label: 'Guided walk', run: () => game.press('tour') },
      { label: 'Recenter', run: () => game.press('recentre') },
      { label: 'Back to start', run: () => game.press('restart') },
      { label: 'Freeze / resume time', run: () => game.press('pause') },
      {
        label: 'Watch the red Model Y',
        run() {
          game.press('stop', 5)
          game.press('car')
        },
      },
      { label: 'Switch headlights', run: () => game.press('headlights') },
      ...(native ? [{ label: 'Switch reflections', run: () => game.press('reflections') }] : []),
    ],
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
