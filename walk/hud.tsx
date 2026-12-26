// The walk's HUD as an app of components, for hosts of ThreeRT without a page:
// `"hud": "walk/hud.tsx"` in a threert.json (ThreeRT, docs/HUD.md). It has the
// actions and icons of the DOM controls (controls.ts). ThreeRT gives it the
// fingers on what it paints and leaves the others to the scene.
import { mount } from '@pocketjs/framework'
import { Image, Text, useViewport, View } from '@pocketjs/framework/components'
import { createGesture, type GestureContact } from '@pocketjs/framework/gesture'
import { getOps } from '@pocketjs/framework/host'
import { onFrame } from '@pocketjs/framework/lifecycle'
import { registerTexture, type NodeMirror } from '@pocketjs/framework/renderer'
import { createSignal, For, Show } from 'solid-js'
import { walkControls } from './controls.ts'
import { discPixels, iconPixels } from './icon.ts'
import { session } from './session.ts'
import { thumbStick } from './sticks.ts'

const walk = session.walk!
const { touch } = walkControls(walk)
type Action = typeof touch.left
const places = [
  'Royal Mile', 'The arcade', 'Parliament Square', 'High Street', 'Cathedral porch',
  'St Giles’ Cathedral', 'Tron Kirk', 'The east end', 'The close',
]
const top: Action[] = [
  {
    label: 'Tesla', icon: 'M3 15v-2.5l2.6-1L8.4 8h6.4l3.6 3.4 2.6 1V15zM8.8 16a1.9 1.9 0 1 1-3.8 0 1.9 1.9 0 1 1 3.8 0M19 16a1.9 1.9 0 1 1-3.8 0 1.9 1.9 0 1 1 3.8 0',
    run: () => walk.tap('KeyH'),
  },
  {
    label: 'Beams', icon: 'M10 6c5 0 8 2.7 8 6c0 3.3-3 6-8 6zM7 8.5L3 9.5M7 12H3M7 15.5l-4 1',
    run: () => walk.tap('KeyU'), pressed: () => walk.sky.state.headlights,
  },
  ...touch.top,
]
const exit: Action = { label: 'Exit', icon: 'M6 6l12 12M18 6L6 18', run: () => session.leave?.() }

const amber = [255, 210, 151] as const, dark = [29, 32, 37] as const
/** The names of the pictures. An icon has one for the button's glass and one for its bright face. */
const icon = (d: string, lit: boolean) => `${lit ? 'lit' : 'dim'}:${d}`, plate = (held: boolean) => `plate:${held}`, knob = (held: boolean) => `knob:${held}`
/** Makes all of them. A small device needs milliseconds for each, so no press waits for one. */
function draw() {
  const add = (name: string, size: number, pixels: Uint8Array) => {
    // An image of PocketJS: both sizes, 32-bit colour, and 2 for smooth scaling.
    const image = new Uint8Array(8 + size * size * 4)
    new DataView(image.buffer).setUint32(0, size | (size << 16), true)
    image[5] = 2
    image.set(pixels, 8)
    registerTexture(name, getOps().uploadImgEntry!(image))
  }
  for (const on of [false, true]) {
    for (const a of [touch.left, touch.right, ...touch.bottom, ...top, exit]) if (a.icon) add(icon(a.icon, on), 32, iconPixels(a.icon, 32, 1.8, on ? dark : amber))
    const colour = on ? [...amber, 1] as const : [255, 248, 236, 0.69] as const
    add(plate(on), 256, discPixels(256, [18, 23, 30, 0.33], on ? colour : [255, 252, 241, 0.58], 3.5))
    add(knob(on), 128, discPixels(128, colour, colour, 0))
  }
}

/** What the walk says now, read once per frame. */
function watch<T>(read: () => T): () => T {
  const [value, set] = createSignal(read())
  onFrame(() => { set(() => read()) })
  return value
}

function Stick(props: { label: string; x: number; y: number; r: number; to: { x: number; y: number } }) {
  let node: NodeMirror | undefined, finger = -1
  const [at, setAt] = createSignal({ x: 0, y: 0 }), [held, setHeld] = createSignal(false)
  const throwOf = () => props.r * 0.68, small = () => props.r * 0.34
  function steer(c: GestureContact) {
    if (c.id !== finger) return
    const { value, shown } = thumbStick((c.x - props.x) / throwOf(), (c.y - props.y) / throwOf())
    Object.assign(props.to, value)
    setAt(shown)
  }
  function lift(c: GestureContact) {
    if (c.id !== finger) return
    finger = -1
    Object.assign(props.to, { x: 0, y: 0 })
    setAt({ x: 0, y: 0 })
    setHeld(false)
  }
  createGesture({
    region: { node: () => node },
    onDown(c) {
      if (finger < 0) finger = c.id
      setHeld(true)
      steer(c)
    },
    onMove: steer,
    onUp: lift,
    onCancel: lift,
  })
  return (
    <>
      <Image ref={(n: NodeMirror) => (node = n)} class="absolute" src={plate(held())} style={{ insetL: props.x - props.r, insetT: props.y - props.r, width: 2 * props.r, height: 2 * props.r }} />
      <Image class="absolute" src={knob(held())} style={{ hitPass: 1, insetL: props.x - small(), insetT: props.y - small(), width: 2 * small(), height: 2 * small(), translateX: at().x * throwOf(), translateY: at().y * throwOf() }} />
      <Shaded class="text-2xs font-bold tracking-wide text-[#fff8ec]" shade="text-2xs font-bold tracking-wide text-[#101319c0]" x={props.x - props.r} y={props.y + props.r + 5} w={2 * props.r} h={14} middle>{props.label}</Shaded>
    </>
  )
}

/** Words on the picture itself. They need an edge, and take no finger. */
function Shaded(props: { class: string; shade: string; x: number; y: number; w: number; h: number; middle?: boolean; children: string }) {
  const row = () => props.middle ? 'absolute flex-row items-center justify-center' : 'absolute flex-row items-center'
  return (
    <>
      <View class={row()} style={{ hitPass: 1, insetL: props.x + 0.5, insetT: props.y + 1, width: props.w, height: props.h }}><Text class={props.shade} style={{ hitPass: 1 }}>{props.children}</Text></View>
      <View class={row()} style={{ hitPass: 1, insetL: props.x, insetT: props.y, width: props.w, height: props.h }}><Text class={props.class} style={{ hitPass: 1 }}>{props.children}</Text></View>
    </>
  )
}

const tall = 44
/** Room for an icon and a label of semibold letters of 12 pixels. */
const widthOf = (a: Action) => Math.ceil(a.label.length * 7.1) + 48

function Button(props: { action: Action; w?: number }) {
  let node: NodeMirror | undefined
  const [held, setHeld] = createSignal(false), on = watch(() => !!props.action.pressed?.()), lit = () => held() || on()
  createGesture({
    region: { node: () => node },
    tapSlop: 24,
    onDown: () => setHeld(true),
    onUp: () => setHeld(false),
    onCancel: () => setHeld(false),
    onTap: () => props.action.run(),
  })
  return (
    <View
      ref={(n: NodeMirror) => (node = n)}
      class={lit() ? 'flex-row items-center justify-center gap-[6px] rounded-[22px] border border-[#ffd297] bg-[#ffd297]' : 'flex-row items-center justify-center gap-[6px] rounded-[22px] border border-[#ffffff40] bg-[#0e1319bd]'}
      style={{ width: props.w ?? widthOf(props.action), height: tall }}
    >
      <Show when={props.action.icon}>{d => <Image src={icon(d(), lit())} style={{ width: 16, height: 16 }} />}</Show>
      <Text class={lit() ? 'text-xs font-bold text-[#1d2025]' : 'text-xs font-bold text-[#fff8ec]'}>{props.action.label}</Text>
    </View>
  )
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))

function Hud() {
  draw()
  const size = useViewport(), title = watch(() => walk.touring ? 'Guided walk' : places[walk.stage]!)
  const wide = () => size().w > size().h * 1.3
  // The sticks lie where the thumbs are and never move.
  const side = () => clamp(size().w * 0.044, 12, 54), floor = () => size().h - (wide() ? 14 : 24)
  const r = () => clamp(Math.min(size().w * 0.3, size().h * 0.31), 88, 146) / 2, y = () => floor() - 20 - r()
  const left = () => side() + r(), right = () => size().w - side() - r()
  const above = () => y() - r() - 8 - tall, rail = Math.max(...top.map(widthOf))
  return (
    <>
      <Stick label="MOVE" x={left()} y={y()} r={r()} to={session.move} />
      <Stick label="LOOK" x={right()} y={y()} r={r()} to={session.look} />
      <View class="absolute" style={{ insetL: left() - widthOf(touch.left) / 2, insetT: above() }}><Button action={touch.left} /></View>
      <View class="absolute" style={{ insetL: right() - widthOf(touch.right) / 2, insetT: above() }}><Button action={touch.right} /></View>
      <View
        class={wide() ? 'absolute flex-row items-end justify-center gap-[6px]' : 'absolute flex-col items-center justify-end gap-[6px]'}
        style={{ insetL: left() + r(), insetT: floor() - 100, width: right() - left() - 2 * r(), height: 94 }}
      >
        <For each={touch.bottom}>{a => <Button action={a} />}</For>
      </View>
      <Show when={session.leave}><View class="absolute" style={{ insetL: 12, insetT: 10 }}><Button action={exit} /></View></Show>
      <View
        class={wide() ? 'absolute flex-row justify-end gap-[6px]' : 'absolute flex-row flex-wrap justify-center gap-[6px]'}
        style={wide() ? { insetR: 12, insetT: 10 } : { insetL: 12, insetT: 60, width: size().w - 24 }}
      >
        <For each={top}>{a => <Button action={a} w={rail} />}</For>
      </View>
      <Shaded class="text-base font-bold text-[#fff8ec]" shade="text-base font-bold text-[#101319c0]" x={wide() || !session.leave ? 16 : 98} y={wide() ? 60 : 20} w={240} h={24}>{title()}</Shaded>
    </>
  )
}

mount(() => <Hud />)
