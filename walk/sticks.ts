import type { Stick, TouchAction } from '@threert/demo-kit'

/** Angular deltas shared by the first- and third-person walks. Keep the
 * centre precise and a shader hitch from spinning the camera too far. */
export function turnStick(dt: number, stick?: Stick) {
  const x = stick?.x ?? 0, y = stick?.y ?? 0
  const gain = (0.3 + 0.7 * Math.hypot(x, y)) * Math.min(dt, 1 / 12)
  return { yaw: -x * gain * 1.86, pitch: -y * gain * 1.02 }
}

/** A thumb this far from the middle of a stick that is drawn, 1 at its edge.
 * `value` is what it does and `shown` is where the knob lies. */
export function thumbStick(x: number, y: number) {
  const long = Math.hypot(x, y), rest = 0.075
  const reach = long > 1 ? 1 / long : 1
  const gain = long > rest ? Math.min(1, (long - rest) / (1 - rest)) / long : 0
  return { value: { x: x * gain, y: y * gain }, shown: { x: x * reach, y: y * reach } }
}

export function runButton(run: () => void, pressed: () => boolean): TouchAction {
  return { label: 'Run', icon: 'm5 7 5 5-5 5m8-10 5 5-5 5', run, pressed }
}

export function nextButton(run: () => void): TouchAction {
  return { label: 'Next', icon: 'M5 4v16l12-8zM20 4v16', run }
}
