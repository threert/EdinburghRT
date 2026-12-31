// Author-side conversion. The catalog only takes the resulting files in out/place.
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import { createHash } from "node:crypto";
import * as T from "three/webgpu";
import { skyline } from "../walk/skyline.ts";
import { drapery } from "../walk/drapery.ts";
import { luminance } from "../walk/stones.ts";

const root = resolve(import.meta.dirname, "..");
const kit = name => import(pathToFileURL(resolve(process.argv[2] ?? "../Places", "kit", name + ".ts")).href);
const { producer, vertices, weld } = await kit("author"), { atlasLayer } = await kit("images");
const out = producer(root, join(root, "out/place"));
const scene = name => readFileSync(join(root, "viewer/scene", name));
const manifest = JSON.parse(readFileSync(join(root, "geometry/manifest.json"), "utf8"));
function original(name) {
  const bytes = brotliDecompressSync(readFileSync(join(root, "geometry", name + ".br")));
  if (bytes.length !== manifest[name].bytes || createHash("sha256").update(bytes).digest("hex") !== manifest[name].sha256) {
    throw Error("Check the source geometry for " + name);
  }
  return new Uint8Array(bytes).buffer;
}
const size = 512;
const tags = Object.keys(luminance);
for (let layer = 0; layer < tags.length; layer++) {
  const name = tags[layer];
  const rgba = await atlasLayer(scene(name + ".jpg"), size, undefined, true);
  out.add({ kind: "atlas", atlas: { size, first: layer, layers: 1, rgba } });
}
const grid = JSON.parse(scene("ground.json"));
const heights = new Float32Array(original("ground.bin"));
out.ground(0.25, (x,z) => {
  const i = Math.round((x-grid.ox)*grid.scale), j = Math.round((-z-grid.oy)*grid.scale);
  if (i<0 || i>=grid.width || j<0 || j>=grid.height) return;
  return heights[i+j*grid.width] || undefined;
});
const srgb = n => Math.min(255, Math.round(Math.max(0,n)**(1/2.2)*255));
const groups = new Map();
function flush(key) {
  const src = groups.get(key);
  if (!src || !src.colors.length) return;
  const n = src.colors.length / 4;
  const mesh = vertices(n, n/3);
  mesh.position.set(src.p); mesh.normal.set(src.n); mesh.uv.set(src.uv);
  mesh.color.set(src.colors); mesh.material.set(src.m);
  for (let i = 0; i < n; i++) mesh.index[i] = i;
  out.mesh(weld(mesh), src.views);
  groups.delete(key);
}
// Each corner has position, normal, linear colour and UV. The survey is Z up.
// Omit people supplied as separate characters. Static masonry stays at source resolution.
for (const part of JSON.parse(scene("city.json")).parts) {
  const bytes = original(part.name);
  let offset = 0;
  for (const [count, tag, roughness, metalness, emission] of part.groups) {
    const array = n => { const a = new Float32Array(bytes, offset, n*count); offset += n*count*4; return a; };
    const p = array(3), normals = array(3), color = array(3), uv = array(2);
    if (tag.startsWith("walker-")) continue;
    const layer = tags.indexOf(tag) + 1, glass = tag === "window" || tag === "pane";
    for (let i = 0; i < count; i += 3) {
      const x = (p[i*3]+p[i*3+3]+p[i*3+6])/3, z = -(p[i*3+1]+p[i*3+4]+p[i*3+7])/3;
      const gx = Math.floor(x/28), gz = Math.floor(z/28);
      const key = gx + "/" + gz;
      if (!groups.has(key)) {
        const views = out.place.views.filter(({ bounds: [a,b,c,d] }) =>
          gx*28 < c+21 && gx*28+28 > a-21 && gz*28 < d+19 && gz*28+28 > b-19).map(v => v.key);
        groups.set(key, { p: [], n: [], colors: [], uv: [], m: [], views });
      }
      const g = groups.get(key);
      for (let j = i; j < i+3; j++) {
        const t = j*3;
        g.p.push(p[t], p[t+2], -p[t+1]);
        g.n.push(normals[t], normals[t+2], -normals[t+1]);
        for (let k = 0; k < 3; k++) g.colors.push(srgb(color[t+k]));
        g.colors.push(layer);
        for (let k = 0; k < 2; k++) {
          const u = uv[j*2+k]-Math.floor(uv[i*2+k]);
          g.uv.push(Math.max(-4, Math.min(4, u/32)));
        }
        // Diffuse stone maps are modulated around their measured mean.
        g.m.push(Math.round(roughness*255), Math.round(metalness*127),
          glass ? 31 : Math.min(255, Math.round(emission*128)), layer ? Math.round(64/luminance[tag]) : 0);
      }
      if (g.colors.length >= 3*4*18000) flush(key);
    }
  }
  if (offset !== bytes.byteLength) throw Error("Inconsistent city geometry");
}
for (const k of groups.keys()) flush(k);

// Keep the existing surveyed blocks and their hashes intact. Bake the walk's
// architectural extension into separate data blocks, including the arcades,
// masonry, lamp standards, street signs and the adjacent roofs.
const town = new T.Group(), signs = [];
await skyline(town, signs, async name => Object.assign(new T.Texture(), { name }), drapery());
const signLayer = tags.length+1;
const fronts = await atlasLayer(readFileSync(join(root,"walk/scene/fronts.jpg")),size,undefined,true);
out.add({ kind:"atlas", atlas:{ size, first:signLayer-1, layers:1, rgba:fronts } });
town.updateMatrixWorld();
town.traverse(object => {
  if (!object.isMesh || object.material.transparent) return;
  const material = object.material, geo = object.geometry;
  const { position, normal, color, uv } = geo.attributes;
  const which = i => geo.index ? geo.index.getX(i) : i;
  const count = geo.index?.count ?? position.count;
  const tag = material.map?.name;
  const enamel = tag === "fronts";
  const layer = enamel ? signLayer : tags.indexOf(tag)+1;
  const lit = signs.find(s => s.material === material);
  const row = new T.Vector3(), frame = new T.Matrix3().getNormalMatrix(object.matrixWorld);
  for (let i=0; i<count; i+=3) {
    const a=which(i), b=which(i+1), c=which(i+2);
    const x=(position.getX(a)+position.getX(b)+position.getX(c))/3;
    const z=-(position.getY(a)+position.getY(b)+position.getY(c))/3;
    const views=out.place.views.filter(({bounds:[w,n,e,s]}) =>
      x>w-21 && x<e+21 && z>n-21 && z<s+21).map(v=>v.key);
    const key=Math.floor(x/92)+"/"+Math.floor(z/92)+"/"+views.join(",");
    if (!groups.has(key)) groups.set(key,{ p:[], n:[], colors:[], uv:[], m:[], views });
    const g=groups.get(key);
    for (const j of [a,b,c]) {
      row.fromBufferAttribute(position,j).applyMatrix4(object.matrixWorld);
      g.p.push(row.x,row.z,-row.y);
      row.fromBufferAttribute(normal,j).applyMatrix3(frame).normalize();
      g.n.push(row.x,row.z,-row.y);
      for (const k of ["r","g","b"]) {
        const tint=color.array[j*3+"rgb".indexOf(k)];
        g.colors.push(srgb(lit ? Math.max(tint,material.emissive[k]*0.13) : tint));
      }
      g.colors.push(layer);
      for (let k=0;k<2;k++) {
        const u=uv.array[j*2+k];
        g.uv.push(enamel ? u : Math.max(-4, Math.min(4, (u-Math.floor(uv.array[a*2+k]))/32)));
      }
      g.m.push(Math.round(material.roughness*255), Math.round(material.metalness*127),
        lit ? Math.min(255,Math.round(120*lit.intensity)) : 0, enamel ? 255 : layer ? Math.round(64/luminance[tag]) : 0);
    }
    if (g.colors.length>=3*4*18000) flush(key);
  }
});
for (const key of groups.keys()) flush(key);
out.finish();
