//! The PlayStation Vita fetches four compressed key poses, a single UV
//! stream and weights per draw. All rig evaluation lives in cook/actors.mjs.
use super::*;
use crate::canopy::Canopy;
use crate::city::Vec3;
use crate::walk::Walk;

struct Key {
    stream: *const u8,
    hand: Vec3,
    feet: [Vec3; 2],
}
struct Rig {
    buffers: [(*const u8, u32); 5],
    uv: *const u8,
    clips: [Vec<Key>; 3],
    diffuse: Texture,
}

pub(super) struct Body {
    pub pos: Vec3,
    pub feet: [Vec3; 2],
    pub hand: Vec3,
    pub scale: f32,
    pub yaw: f32,
    pub tint: u32,
    pub canopy: Canopy,
    pub light: crate::lighting::ModelLight,
    pub streams: [*const u8; 4],
    pub weights: [f32; 4],
    pub shadow: (*const u8, u32),
    model: usize,
}
impl Body {
    // Resolve one detail level for every animation pose, using the
    // projected head diameter. The two closer levels sample intact UV
    // islands. Distant sub-pixel detail uses material colour per vertex.
    fn level(&self, cam: &Camera, mirrored: bool) -> Option<usize> {
        if self.model == 0 {
            return Some(if mirrored { 3 } else { 0 });
        }
        let [x, y, z] = self.pos;
        let d2 = (cam.eye[0] - x).powi(2) + (cam.eye[1] - y).powi(2);
        let cutoff = if mirrored { 152. } else { 1160. };
        if d2 > cutoff || !cam.sees([x, y, z + 1.], 1.31) {
            return None;
        }
        let screen = if mirrored { 92. } else { 272. };
        let width = (screen * 0.204 * self.scale) / cam.tan[1];
        let size = width * width / d2.max(0.01);
        Some(if size > 31. * 31. {
            0
        } else if size > 16. * 16. {
            1
        } else if size > 7. * 7. {
            2
        } else {
            3
        })
    }
    pub unsafe fn bind(&self, ctx: *mut g::SceGxmContext) {
        for (i, &stream) in self.streams.iter().enumerate() {
            g::sceGxmSetVertexStream(ctx, i as u32, stream.cast());
        }
    }
}
pub(super) struct People {
    pub bodies: Vec<Body>,
    _vs: Registered,
    _fs: Registered,
    vp: *mut g::SceGxmVertexProgram,
    fp: Fragment,
    params: [*const g::SceGxmProgramParameter; 7],
    sampler: u32,
    rigs: Vec<Rig>,
    cast: [(usize, u32); 16],
}
pub(super) unsafe fn upload(arena: &mut Arena, bytes: &[u8]) -> Result<*const u8, String> {
    let dest = arena.alloc(bytes.len().next_multiple_of(16), 16)?;
    ptr::copy_nonoverlapping(bytes.as_ptr(), dest, bytes.len());
    Ok(dest)
}
fn smooth(x: f32) -> f32 {
    let t = x.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

impl People {
    pub(super) unsafe fn new(
        p: &Patcher,
        s: &Shaders,
        ram: &mut Arena,
        vram: &mut Arena,
    ) -> Result<Self, String> {
        let (v, f) = s.pair("actor")?;
        let vs = Registered::new(p.raw, v)?;
        let fs = Registered::new(p.raw, f)?;
        let mut attrs = Vec::new();
        for (i, prefix) in ["a", "b", "c", "d"].iter().enumerate() {
            for (field, offset, format) in [("Pos", 0, S16), ("Normal", 6, program::S16N)] {
                let key = format!("{prefix}{field}");
                let reg = vs
                    .attribute_index(&key)
                    .ok_or_else(|| format!("actor: {key}"))?;
                attrs.push(Attr {
                    reg,
                    offset,
                    format,
                    count: 3,
                    stream: i as u16,
                });
            }
        }
        attrs.push(Attr {
            reg: vs.attribute_index("aUv").ok_or("actor: UV")?,
            offset: 0,
            format: S16,
            count: 2,
            stream: 4,
        });
        attrs.push(Attr {
            reg: vs.attribute_index("aPaint").ok_or("actor: albedo")?,
            offset: 4,
            format: U8N,
            count: 4,
            stream: 4,
        });
        let vp = program::vertex_program(p.raw, &vs, &attrs, &[12, 12, 12, 12, 8])?;
        let fp = Fragment::new(p, &vs, &fs, Blend::Opaque, true)?;
        let params = [
            "uMvp", "uWeights", "uRoot", "uEye", "uLight", "uAmbient", "uKey",
        ]
        .map(|k| vs.param(k));
        if params.iter().any(|p| p.is_null()) {
            return Err("Missing character uniform".into());
        }
        let sampler = fs.sampler_index("uMap").ok_or("actor: map")?;
        let meshes = asset("actors")?;
        let maps = asset("cloth")?;
        let mut a = Reader(&meshes);
        a.version(b"EAC5")?;
        let mut t = Reader(&maps);
        t.version(b"EAT1")?;
        let mut cast = [(0, 0); 16];
        for person in &mut cast {
            *person = (a.word()? as usize, a.word()?);
            if !(1..=4).contains(&person.0) {
                return Err("Invalid crowd model".into());
            }
        }
        let primary = a.0;
        let mut rigs = Vec::new();
        let mut uploader = Uploader::new(4 * 1024 * 1024)?;
        for i in 0..5 {
            // Stream one rig at a time. Each checked file stays below 16 MiB.
            let bytes;
            let mut a = Reader(if i == 0 {
                primary
            } else {
                bytes = asset(&format!("rig{i}"))?;
                &bytes
            });
            let n = a.word()? as usize;
            let count = a.word()?;
            let keys = [a.word()?, a.word()?, a.word()?];
            if !(1..=65535).contains(&n)
                || !(3..=65535).contains(&count)
                || count % 3 != 0
                || keys != if i == 0 { [16, 24, 24] } else { [0, 14, 14] }
            {
                return Err("Invalid actor mesh".into());
            }
            let mut buffers = [(ptr::null(), 0u32); 5];
            let lengths = [count, a.word()?, a.word()?, a.word()?, a.word()?];
            for (out, count) in buffers.iter_mut().zip(lengths) {
                if count < 3 || count > lengths[0] || count % 3 != 0 {
                    return Err("Bad actor LOD".into());
                }
                let raw = a.take(count as usize * 2)?;
                if raw
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .any(|p| u16::from_le_bytes(*p) as usize >= n)
                {
                    return Err("Bad actor index".into());
                }
                *out = (upload(ram, raw)?, count);
            }
            let uv = upload(ram, a.take(n * 8)?)?;
            let mut clips: [Vec<Key>; 3] = Default::default();
            for (clip, len) in clips.iter_mut().zip(keys) {
                let step = (n * 12).next_multiple_of(16);
                if len == 0 {
                    continue;
                }
                let block = ram.alloc(step * len as usize, 16)?;
                for j in 0..len {
                    let stream = block.add(step * j as usize);
                    let raw = a.take(n * 12)?;
                    ptr::copy_nonoverlapping(raw.as_ptr(), stream, raw.len());
                    clip.push(Key {
                        stream,
                        hand: a.vec3()?,
                        feet: [a.vec3()?, a.vec3()?],
                    });
                }
            }
            // Keep both frequently visible masonry buffers in CDRAM. The
            // last two 2K clothing maps share system RAM with pose streams.
            a.finish()?;
            let target = if i >= 3 { &mut *ram } else { &mut *vram };
            let mut diffuse = texture(target, &mut uploader, &mut t)?;
            if i > 0 && diffuse.mips != 4 {
                return Err("Expected four chart-safe mip levels".into());
            }
            diffuse.set_lod_bias(if i == 0 { -0.125 } else { -0.375 });
            diffuse.set_wrap(Wrap::Clamp, Wrap::Clamp);
            rigs.push(Rig {
                buffers,
                uv,
                clips,
                diffuse,
            });
        }
        t.finish()?;
        uploader.free();
        Ok(Self {
            _vs: vs,
            _fs: fs,
            vp,
            fp,
            sampler,
            params,
            rigs,
            cast,
            bodies: Vec::with_capacity(17),
        })
    }
    pub(super) fn prepare(&mut self, cam: &Camera, w: &Walk, field: &Field, sun: &Sun) {
        self.bodies.clear();
        if w.classic {
            return;
        }
        let s = &w.state;
        for i in 0..17 {
            let hero = i == 0;
            let (j, model, scale) = if hero {
                (6, 0, 1.)
            } else {
                let k = i - 1;
                (
                    48 + k * 6,
                    self.cast[k].0,
                    1. + 0.036 * (k as f32 * 13.64).sin(),
                )
            };
            let pos = [s[j], s[j + 1], s[j + 2]];
            let view = [
                cam.eye[0] - pos[0],
                cam.eye[1] - pos[1],
                cam.eye[2] - pos[2],
            ];
            let dist2 = view[0] * view[0] + view[1] * view[1];
            if !hero && (pos[2] < 70. || dist2 > 1300.) {
                continue;
            }
            let rig = &self.rigs[model];
            let yaw = s[j + 3];
            let (sin, cos) = yaw.sin_cos();
            let (from, to, blend, phase, phase2) = if !hero {
                (1, 2, smooth((s[j + 5] + 0.018) / 0.55), s[j + 4], s[j + 4])
            } else if s[10] < 1.49 {
                (0, 1, smooth(s[10] / 0.931), s[12] * 0.371, s[11])
            } else {
                (1, 2, smooth((s[10] - 1.49) / 1.02), s[11], s[11])
            };
            let mut weights = [0.; 4];
            let mut hand = [0.; 3];
            let mut feet = [[0.; 3]; 2];
            let mut streams = [ptr::null(); 4];
            for (id, factor, t, k) in [(from, 1. - blend, phase, 0), (to, blend, phase2, 2)] {
                let clip = &rig.clips[id];
                let q = (t - t.floor()) * clip.len() as f32;
                let mix = q.fract();
                for v in 0..=1 {
                    let key = &clip[(q as usize + v) % clip.len()];
                    let weight = factor * if v == 0 { 1. - mix } else { mix };
                    weights[k + v] = weight;
                    for (value, offset) in hand.iter_mut().zip(key.hand) {
                        *value += weight * offset;
                    }
                    for (dest, delta) in feet.iter_mut().zip(key.feet) {
                        for (c, part) in dest.iter_mut().zip(delta) {
                            *c += part * weight;
                        }
                    }
                    streams[k + v] = key.stream;
                }
            }
            for foot in &mut feet {
                *foot = [
                    pos[0] + scale * (cos * foot[0] - sin * foot[1]),
                    pos[1] + scale * (sin * foot[0] + cos * foot[1]),
                    foot[2] * scale,
                ];
            }
            let tint = if hero { 0 } else { self.cast[i - 1].1 };
            self.bodies.push(Body {
                pos,
                model,
                yaw,
                scale,
                streams,
                weights,
                hand,
                feet,
                tint,
                canopy: if tint == 0 {
                    Canopy::default()
                } else {
                    Canopy::at(s[j + 5])
                },
                light: field.illuminate(pos, sun),
                shadow: rig.buffers[4],
            });
        }
    }
    /// Count the actual draws separately from the work a turn or a step
    /// towards the crowd can bring into the next few frames. A guard band
    /// is for scheduling only. Draws still use Body::level's exact tests.
    pub(super) fn crowd(&self, cam: &Camera) -> (u32, u32) {
        let mut current = 0;
        let mut forecast = 0;
        let reach = 272. * 0.204 / (27. * cam.tan[1]);
        for body in self.bodies.iter().filter(|b| b.model != 0) {
            let rig = &self.rigs[body.model];
            let level = body.level(cam, false);
            let count = level.map_or(0, |i| rig.buffers[i].1 / 3);
            current += count;
            let [x, y, z] = body.pos;
            let dx = x - cam.eye[0];
            let dy = y - cam.eye[1];
            let r = reach * body.scale;
            forecast +=
                if level != Some(0) && dx * dx + dy * dy <= r * r && cam.sees([x, y, z + 1.], 2.43)
                {
                    rig.buffers[0].1 / 3
                } else {
                    count
                };
        }
        (current, forecast)
    }
    pub(super) unsafe fn draw(
        &self,
        cam: &Camera,
        w: &Walk,
        mirrored: bool,
        sun: &Sun,
        rigid: &rigid::Rigid,
    ) -> Result<(), String> {
        let ctx = g::vita2d_get_context();
        g::sceGxmSetVertexProgram(ctx, self.vp);
        self.fp.bind(ctx, !mirrored);
        let s = &w.state;
        for body in &self.bodies {
            let hero = body.model == 0;
            let pos = body.pos;
            let view = [
                cam.eye[0] - pos[0],
                cam.eye[1] - pos[1],
                cam.eye[2] - pos[2],
            ];
            let Some(lod) = body.level(cam, mirrored) else {
                continue;
            };
            let rig = &self.rigs[body.model];
            let (ib, count) = rig.buffers[lod];

            let (sin, cos) = body.yaw.sin_cos();
            let scale = body.scale;
            let weights = body.weights;
            body.bind(ctx);
            g::sceGxmSetVertexStream(ctx, 4, rig.uv.cast());
            g::sceGxmSetFragmentTexture(ctx, self.sampler, &rig.diffuse.gxm);
            let mut data = ptr::null_mut();
            if g::sceGxmReserveVertexDefaultUniformBuffer(ctx, &mut data) < 0 || data.is_null() {
                return Err("Character uniforms".into());
            }
            let set = |i: usize, value: &[f32]| program::set_uniform(data, self.params[i], value);
            set(0, &cam.matrix(pos, 1.));
            set(1, &weights);
            set(2, &[cos, sin, scale, 0.]);
            set(
                3,
                &[
                    view[0],
                    view[1],
                    view[2],
                    if hero {
                        -s[14] * 0.45 - s[13].clamp(-3., 3.) * 0.06
                    } else {
                        0.
                    },
                ],
            );
            let light = &body.light;
            let a = light.fill;
            let k = light.key;
            set(4, &light.source);
            set(
                5,
                &[
                    a[0],
                    a[1],
                    a[2],
                    if lod >= 2 { -1. } else { hero as u32 as f32 },
                ],
            );
            set(6, &[k[0], k[1], k[2], 0.]);
            let rc = g::sceGxmDraw(
                ctx,
                g::SceGxmPrimitiveType_SCE_GXM_PRIMITIVE_TRIANGLES,
                g::SceGxmIndexFormat_SCE_GXM_INDEX_FORMAT_U16,
                ib.cast(),
                count,
            );
            if rc < 0 {
                return Err(format!("Character draw {rc:08x}"));
            }
            if body.tint != 0 {
                rigid.canopy(
                    cam,
                    pos,
                    body.hand,
                    body.yaw,
                    scale,
                    body.tint,
                    body.canopy,
                    light,
                    sun,
                    mirrored,
                )?;
                g::sceGxmSetVertexProgram(ctx, self.vp);
                self.fp.bind(ctx, !mirrored);
            }
        }
        Ok(())
    }
}
