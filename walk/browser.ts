import { loadStreet } from './stream.ts'
import { textureLimit } from './assets.ts'
import { releaseGeometry } from './memory.ts'
import { funnel, mountHints } from './hints.ts'
import type { start as Start } from './start.ts'

const status = document.getElementById('stage')!
const progress = document.querySelector('progress')!
const intro = document.getElementById('arrival')!
const choose = document.getElementById('choose')!
for (const link of document.querySelectorAll('a[href^="threert:"]')) {
  link.addEventListener('click', () => {
    let left = false
    const away = () => { left = true }
    addEventListener('blur', away, { once: true })
    document.addEventListener('visibilitychange', away, { once: true })
    setTimeout(() => {
      removeEventListener('blur', away)
      document.removeEventListener('visibilitychange', away)
      if (!left && document.hasFocus()) document.body.classList.add('missed')
    }, 1600)
  })
}

// Phones and tablets. Safari on iPhone gives a tab a fraction of the memory a
// desktop browser has, so they get smaller textures, and they ask before the
// 200 MB download: the app is the better way to see this walk there.
const handheld =
  /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)
if (handheld) Object.assign(textureLimit, { city: 1024, player: 1024, crowd: 1024 })

function fail(error: unknown) {
  document.body.classList.add('failed')
  progress.hidden = true
  status.textContent = error instanceof Error ? error.message : String(error)
  console.error(error)
}

async function walk() {
  if (!navigator.gpu || !(await navigator.gpu.requestAdapter()))
    throw new Error('WebGPU is unavailable. Try a desktop browser with hardware acceleration or open the walk in ThreeRT.')
  const release = loadStreet((ratio) => {
    progress.value = ratio
    status.textContent = ratio >= 1 ? 'Preparing the street on your GPU…' : `Loading the Old Town · ${Math.floor(100 * ratio)}%`
  })
  let started: Awaited<ReturnType<typeof Start>>
  try {
    const [{ start }, { DynamicLighting }] = await Promise.all([
      import('./start.ts'),
      import('three/addons/lighting/DynamicLighting.js'),
    ])
    started = await start({
      built: releaseGeometry,
      async prepare(renderer, view) {
        // Avoid compiling a copy of the BRDF for every lamp in every material.
        // Size the uniform arrays from the entire street, including dormant lights.
        let maxPointLights = 0, maxSpotLights = 0
        view.scene.traverse((light) => {
          if (light.type === 'PointLight') maxPointLights++
          if (light.type === 'SpotLight') maxSpotLights++
        })
        renderer.lighting = new DynamicLighting({ maxPointLights, maxSpotLights })
        // Match the pass's render targets while using the renderer's progress
        // callback. A synchronous first render can block input during compilation.
        const previous = renderer.getRenderTarget()
        const mrt = renderer.getMRT()
        const { width, height } = renderer.domElement
        view.setSize(width, height)
        renderer.setRenderTarget(view.renderTarget)
        renderer.setMRT(view.getMRT())
        progress.value = 0
        status.textContent = 'Preparing materials…'
        try {
          await renderer.compileAsync(view.scene, view.camera, null, ({ loaded, total }) => {
            if (!total) return
            progress.value = loaded / total
            status.textContent = `Preparing materials · ${Math.floor(100 * progress.value)}%`
          })
        } finally {
          renderer.setRenderTarget(previous)
          renderer.setMRT(mrt)
        }
        status.textContent = 'Drawing the first frame…'
        progress.removeAttribute('value')
      },
    })
    // Lift the poster only once the GPU has finished the first frame. Before, a
    // slow phone showed a black canvas for as long as the frame took.
    const device = (started.renderer.backend as { device?: GPUDevice }).device
    await device?.queue.onSubmittedWorkDone()
  } finally {
    release()
  }
  const { renderer, game } = started
  await new Promise(requestAnimationFrame)
  intro.classList.add('ready')
  setTimeout(() => intro.remove(), 600)
  mountHints(renderer, () => {
    game.key('KeyM')
    game.release('KeyM')
  })
}

function go() {
  choose.hidden = true
  document.getElementById('loading')!.hidden = false
  walk().catch(fail)
}

if (handheld) {
  document.getElementById('loading')!.hidden = true
  document.getElementById('funnel')!.append(funnel())
  choose.hidden = false
  document.getElementById('walk')!.addEventListener('click', go, { once: true })
} else go()
