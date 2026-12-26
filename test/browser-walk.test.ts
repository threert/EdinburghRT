import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { shadowMode } from '../walk/shadows.ts'
import { readBuffer } from '../walk/stream.ts'

test('raster sunlight follows the same world vector, and a mode switch restores traced light selection', () => {
  const renderer = { shadowMap: { enabled: false }, rayTracingEnabled: true }
  const scene = new T.Scene()
  const day = new T.DirectionalLight()
  const light = new T.PointLight()
  const unshadowed = new T.PointLight()
  day.shadow.autoUpdate = false
  day.castShadow = light.castShadow = true
  scene.add(day, light, unshadowed)
  const c = new T.PerspectiveCamera()
  c.position.set(49, 19, 30)
  const { follow } = shadowMode(renderer as unknown as T.WebGPURenderer, scene)
  const sky = new T.Vector3(80, 30, 60)
  for (const enabled of [true, false, false, true]) {
    day.position.copy(sky)
    renderer.rayTracingEnabled = enabled
    follow(c)
    assert.equal(renderer.shadowMap.enabled, !enabled)
    assert.equal(light.castShadow, enabled)
    assert.equal(unshadowed.castShadow, false)
    assert.equal(day.shadow.autoUpdate, !enabled)
    assert.ok(day.position.clone().sub(day.target.position).distanceTo(sky) < 1e-8)
    if (enabled) assert.equal(day.target.position.length(), 0)
  }
})

test('streaming uses the decoded length even when compressed size differs, rejecting incomplete downloads', async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2]))
      controller.enqueue(new Uint8Array([3, 4, 5]))
      controller.close()
    },
  })
  const progress: number[] = []
  const response = new Response(body, { headers: { 'Content-Length': '3' } })
  assert.deepEqual(new Uint8Array(await readBuffer(response, 5, (n) => progress.push(n))), new Uint8Array([1, 2, 3, 4, 5]))
  assert.deepEqual(progress, [2, 5])
  await assert.rejects(readBuffer(new Response('x'), 2, () => {}), /interrupted/)
  await assert.rejects(readBuffer(new Response('xx'), 1, () => {}), /larger/)
  await assert.rejects(readBuffer(new Response('', { status: 404 }), 3, () => {}), /HTTP 404/)
})
