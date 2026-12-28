import * as T from 'three/webgpu'
import { buildScene } from './scene.ts'
import { origin, site } from './site.ts'
import { rainField } from './rain.ts'
import { playable } from './humanoid.ts'
import { seasons } from './daylight.ts'
import { weatherSurfaces } from './pavement.ts'
import { district } from './district.ts'
import { skyline } from './skyline.ts'
import { clockwork } from './landmarks.ts'
import { lanterns } from './street-furniture.ts'
import { setts } from './setts.ts'
import { shopfronts } from './shops.ts'
import { refitPlate } from './plaque.ts'
import { actors, movingWalkers } from './walkers.ts'
import { loadCars } from './vehicle.ts'
import { levels, lightCar, lightPeople, street as street_ } from './light.ts'
import type { Movement } from './locomotion.ts'
import type { State } from './simulation.ts'

// The street as three.js objects, and what shows the state of the simulation in it. Both native renderers use the same
// geometry, rig, weather and lamps.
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
  refitPlate(lighting.city, !!lighting.light)
  const vehicles = await loadCars()
  for (const car of vehicles) lighting.city.add(car.root)
  lighting.light?.built()
  const light = lighting.light
  const road = await weatherSurfaces(scene, field)
  const known = street_.known ? light?.still?.traced(lighting.lamps) : undefined
  const visitor = await playable(street.elevation)
  lighting.city.add(visitor.root)
  const chosen = light && levels(
    [...light.draws, ...(await lightCar(vehicles.map((car) => car.root), light.car)), ...(await lightPeople(lighting.city, light.people))],
    (at, radians) => light.seen?.(at.x + origin[0], origin[1] - at.z, radians),
  )
  const detail = chosen && ((...[camera, height, pixels, traced, sun, moving]: Parameters<typeof chosen>) => {
    light.still?.scene.choose(camera as never, height, pixels, sun && { reach: sun.shadow.camera.right * Math.SQRT2 })
    chosen(camera, height, pixels, traced, sun, moving)
  })
  function show({ weather, player, cars, people }: Pick<State, 'weather' | 'cars' | 'people'> & { player: Movement }, seconds = weather.seconds) {
    vehicles.forEach((car, i) => car.update(cars[i]!, weather.headlights))
    lighting.update(weather)
    dial(weather.hour)
    lantern(weather.street)
    road.update(weather)
    field.waves.update(weather.seconds, weather.rain)
    crowd.show(people, seconds, player)
    visitor.pose(player)
  }
  return { street, field, lighting, show, crowd, detail, known, visitor: visitor.root, damp: road.damp, vehicles }
}
