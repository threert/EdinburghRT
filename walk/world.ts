import * as T from 'three/webgpu'
import { buildScene } from './scene.ts'
import { rainField } from './rain.ts'
import { playable } from './humanoid.ts'
import type { Movement } from './locomotion.ts'
import { seasons, site } from './daylight.ts'
import { weatherSurfaces } from './pavement.ts'
import { district } from './district.ts'
import { skyline } from './skyline.ts'
import { clockwork } from './landmarks.ts'
import { lanterns } from './street-furniture.ts'
import { setts } from './setts.ts'
import { shopfronts } from './shops.ts'
import { refitPlate } from './plaque.ts'
import { actors, movingWalkers } from './walkers.ts'
import { traffic } from './traffic.ts'
import type { Moment } from './relight.ts'

// Both native renderers use the same geometry, rig, weather and lamps.
export async function neighbourhood(scene: T.Scene) {
  const field = await rainField()
  const street = await district(actors)
  const lighting = await buildScene(
    scene,
    field,
    seasons(site.latitude, site.declination, site.heading),
    skyline,
    shopfronts(street),
  )
  const continuation = new T.Mesh(setts(street), lighting.paving)
  continuation.name = 'Downhill setts'
  continuation.castShadow = continuation.receiveShadow = true
  lighting.city.add(continuation)
  const dial = clockwork(lighting.city)
  const lantern = lanterns(lighting.city)
  const crowd = await movingWalkers(lighting.city, street)
  refitPlate(lighting.city)
  const cars = await traffic(street, lighting.city)
  const road = await weatherSurfaces(scene, field)
  const visitor = await playable(street.elevation)
  lighting.city.add(visitor.root)
  function advance(moment: Moment, body: Movement, seconds = moment.seconds) {
    cars.update(moment, body)
    lighting.update(moment)
    dial(moment.hour)
    lantern(moment.street)
    road(moment)
    field.waves.update(moment.seconds, moment.rain)
    crowd.update(seconds, moment.rain, body)
    visitor.pose(body)
  }
  function blocked(x: number, y: number, r: number) {
    return cars.obstructed(x, y, r) || (r > 0.2 && crowd.obstructed(x, y, r))
  }
  return { street, field, lighting, advance, blocked, approach: cars.approach, vehicles: cars.vehicles }
}
