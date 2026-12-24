//! A small light map follows the camera on the ground. It contains the
//! animated silhouette, separate boot contacts and both moving headlamps.
//! World-space rain uses the main depth buffer, including the player.
use super::*;
use crate::city::Vec3;
use crate::lighting::ramp;
use std::mem::size_of;

const EDGE: u32 = 384;
const SIDE: f32 = 21.;
const MAX: usize = 3072;
const DROPS: usize = 2560;

#[derive(Clone, Copy)]
#[repr(C)]
struct Vertex {
    clip: [f32; 4],
    uv: [f32; 2],
    rgba: [u8; 4],
}

struct Layer {
    _vs: Registered,
    _fs: Registered,
    vp: *mut g::SceGxmVertexProgram,
    fp: Fragment,
}
impl Layer {
    unsafe fn new(p: &Patcher, s: &Shaders, cast: bool) -> Result<Self, String> {
        let (v, f) = s.pair(if cast { "cast" } else { "sprite" })?;
        let vs = Registered::new(p.raw, v)?;
        let fs = Registered::new(p.raw, f)?;
        let mut attrs = Vec::new();
        let mut attribute = |key: &str, stream, offset, format, count| -> Result<(), String> {
            let reg = vs
                .attribute_index(key)
                .ok_or_else(|| format!("Missing effect {key}"))?;
            attrs.push(Attr {
                reg,
                offset,
                format,
                count,
                stream,
            });
            Ok(())
        };
        let vp = if cast {
            for (n, key) in ["aPos", "bPos", "cPos", "dPos"].into_iter().enumerate() {
                attribute(key, n as u16, 0, S16, 3)?
            }
            program::vertex_program(p.raw, &vs, &attrs, &[12; 4])?
        } else {
            attribute("aClip", 0, 0, F32, 4)?;
            attribute("aUv", 0, 16, F32, 2)?;
            attribute("aColor", 0, 24, U8N, 4)?;
            program::vertex_program(p.raw, &vs, &attrs, &[size_of::<Vertex>() as u16])?
        };
        let blend = if cast { Blend::Opaque } else { Blend::Alpha };
        let fp = Fragment::new(p, &vs, &fs, blend, !cast)?;
        Ok(Self {
            _vs: vs,
            _fs: fs,
            vp,
            fp,
        })
    }
    unsafe fn bind(&self, ctx: *mut g::SceGxmContext, main: bool) {
        g::sceGxmSetVertexProgram(ctx, self.vp);
        self.fp.bind(ctx, main);
    }
}

pub(super) struct Weather {
    sprites: Layer,
    cast: Layer,
    shadow: [*const g::SceGxmProgramParameter; 3],
    pub atlas: Target,
    center: [f32; 2],
    vertices: Vec<Vertex>,
    drops: Vec<[f32; 4]>,
    ib: *const u8,
    vb: *mut u8,
    base: usize,
    slot: usize,
}

fn project(cam: &Camera, d: Vec3) -> [f32; 4] {
    let [x, y, z] = cam.axes.map(|a| a[0] * d[0] + a[1] * d[1] + a[2] * d[2]);
    [x, y, z * 1.0003165 - 0.2500396, z]
}
fn inside(q: [f32; 4]) -> bool {
    q[3] > 0.19 && q[0].abs() < q[3] * 1.16 && q[1].abs() < q[3] * 1.24
}
fn emit(
    vertices: &mut Vec<Vertex>,
    p: [f32; 4],
    a: [f32; 2],
    b: [f32; 2],
    rgba: [u8; 4],
    clear: bool,
) {
    for uv in [[-1., -1.], [1., -1.], [-1., 1.], [1., 1.]] {
        let clip = [
            p[0] + a[0] * uv[0] + b[0] * uv[1],
            p[1] + a[1] * uv[0] + b[1] * uv[1],
            p[2],
            p[3],
        ];
        vertices.push(Vertex {
            clip,
            uv: if clear { [0.; 2] } else { uv },
            rgba,
        });
    }
}

impl Weather {
    pub(super) unsafe fn new(
        p: &Patcher,
        s: &Shaders,
        ram: &mut Arena,
        vram: &mut Arena,
    ) -> Result<Self, String> {
        let sprites = Layer::new(p, s, false)?;
        let cast = Layer::new(p, s, true)?;
        let shadow = ["uWeights", "uPlane", "uWarp"].map(|name| cast._vs.param(name));
        if shadow.iter().any(|v| v.is_null()) {
            return Err("Silhouette projection parameters".into());
        }
        let atlas = Target::new(
            vram,
            ram,
            EDGE,
            EDGE,
            ColorFormat::Rgba8,
            Msaa::None,
            Depth::None,
        )?;
        let faces: Vec<u16> = (0..MAX as u16)
            .flat_map(|i| [0, 1, 2, 2, 1, 3].map(|x| x + i * 4))
            .collect();
        let ib = ram.alloc(faces.len() * 2, 16)?;
        ptr::copy_nonoverlapping(faces.as_ptr().cast(), ib, faces.len() * 2);
        // Keep the previous frame alive while the GPU is still reading it.
        let vb = ram.alloc(2 * MAX * 4 * size_of::<Vertex>(), 16)?;
        let mut seed = 19793u32;
        let mut uniform = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            ((seed >> 8) as f32) * (1. / 16777216.)
        };
        let drops = (0..DROPS)
            .map(|_| [uniform(), uniform(), uniform(), uniform()])
            .collect();
        Ok(Self {
            sprites,
            cast,
            shadow,
            atlas,
            center: [0.; 2],
            vertices: Vec::with_capacity(MAX * 4),
            drops,
            ib,
            vb,
            base: 0,
            slot: 0,
        })
    }
    unsafe fn submit(&mut self, ctx: *mut g::SceGxmContext, main: bool) -> Result<(), String> {
        let n = self.vertices.len();
        if n == 0 {
            return Ok(());
        }
        if n + self.base > MAX * 4 {
            return Err("Too many effects".into());
        }
        let dest = self
            .vb
            .add((self.slot * MAX * 4 + self.base) * size_of::<Vertex>());
        ptr::copy_nonoverlapping(self.vertices.as_ptr().cast(), dest, n * size_of::<Vertex>());
        self.sprites.bind(ctx, main);
        g::sceGxmSetVertexStream(ctx, 0, dest.cast());
        let rc = g::sceGxmDraw(
            ctx,
            g::SceGxmPrimitiveType_SCE_GXM_PRIMITIVE_TRIANGLES,
            g::SceGxmIndexFormat_SCE_GXM_INDEX_FORMAT_U16,
            self.ib.cast(),
            (n / 4 * 6) as u32,
        );
        self.vertices.clear();
        self.base += n;
        if rc < 0 {
            return Err(format!("Particle draw {rc:08x}"));
        }
        Ok(())
    }
    pub(super) fn mapping(&self, p: Vec3, step: f32) -> [f32; 4] {
        [
            (p[0] - self.center[0]) / SIDE + 0.5,
            (p[1] - self.center[1]) / SIDE + 0.5,
            step / SIDE,
            0.,
        ]
    }
    fn point(&self, x: f32, y: f32) -> [f32; 4] {
        [
            (x - self.center[0]) * (2. / SIDE),
            (self.center[1] - y) * (2. / SIDE),
            0.,
            1.,
        ]
    }
    fn patch(&mut self, x: f32, y: f32, len: f32, r: f32, axis: (f32, f32), rgba: [u8; 4]) {
        let (s, c) = axis;
        let k = 2. / SIDE;
        let center = self.point(x, y);
        emit(
            &mut self.vertices,
            center,
            [k * len * c, -k * len * s],
            [k * r * s, k * r * c],
            rgba,
            false,
        )
    }
    unsafe fn lights(
        &mut self,
        ctx: *mut g::SceGxmContext,
        w: &Walk,
        crowd: &actors::People,
        sun: &Sun,
    ) -> Result<(), String> {
        let half = EDGE as f32 * 0.5;
        g::sceGxmSetViewport(ctx, half, half, half, -half, 0.5, 0.5);
        g::sceGxmSetCullMode(ctx, g::SceGxmCullMode_SCE_GXM_CULL_NONE);
        g::sceGxmSetFrontDepthFunc(ctx, g::SceGxmDepthFunc_SCE_GXM_DEPTH_FUNC_ALWAYS);
        g::sceGxmSetFrontDepthWriteEnable(
            ctx,
            g::SceGxmDepthWriteMode_SCE_GXM_DEPTH_WRITE_DISABLED,
        );
        emit(
            &mut self.vertices,
            [0., 0., 0., 1.],
            [1., 0.],
            [0., 1.],
            [0, 0, 0, 255],
            true,
        );
        self.submit(ctx, false)?;
        self.cast.bind(ctx, false);
        for body in &crowd.bodies {
            let [x, y, _] = body.pos;
            let center = self.point(x, y);
            let edge = center[0].abs().max(center[1].abs());
            if edge > 1.08 {
                continue;
            }
            let fade = 1. - ramp(edge, 0.74, 1.06);
            let axis = body.yaw.sin_cos();
            let light = &body.light;
            if light.shade > 0.026 {
                let [lx, ly, lz, local] = light.source;
                let vertical = (lz - 0.86 * local).max(0.29);
                let reach = (1. / vertical).min(2.12 / (lx * lx + ly * ly + 0.01).sqrt());
                let mut data = ptr::null_mut();
                if g::sceGxmReserveVertexDefaultUniformBuffer(ctx, &mut data) < 0 || data.is_null()
                {
                    return Err("Silhouette uniforms".into());
                }
                program::set_uniform(data, self.shadow[0], &body.weights);
                program::set_uniform(
                    data,
                    self.shadow[1],
                    &[
                        center[0],
                        center[1],
                        fade * light.shade * 0.53,
                        body.scale * 2. / (SIDE * 8192.),
                    ],
                );
                program::set_uniform(
                    data,
                    self.shadow[2],
                    &[axis.1, axis.0, -lx * reach, -ly * reach],
                );
                body.bind(ctx);
                let rc = g::sceGxmDraw(
                    ctx,
                    g::SceGxmPrimitiveType_SCE_GXM_PRIMITIVE_TRIANGLES,
                    g::SceGxmIndexFormat_SCE_GXM_INDEX_FORMAT_U16,
                    body.shadow.0.cast(),
                    body.shadow.1,
                );
                if rc < 0 {
                    return Err(format!("Shadow draw {rc:08x}"));
                }
            }
            self.patch(x, y, 0.83, 0.68, axis, [222, 0, 0, (79. * fade) as u8]);
            for foot in body.feet {
                let weight = 1. - ramp(foot[2], 0.12, 0.48);
                self.patch(
                    foot[0],
                    foot[1],
                    0.31,
                    0.183,
                    axis,
                    [236, 0, 0, (181. * weight * fade) as u8],
                );
            }
            let coverage = body.canopy.spread;
            if coverage > 0.05 {
                self.patch(
                    x,
                    y,
                    0.6 + 0.46 * coverage,
                    0.6 + 0.48 * coverage,
                    axis,
                    [185, 0, 0, (46. * fade * coverage) as u8],
                );
            }
        }
        if !w.classic {
            for k in [32, 40] {
                let (x, y) = (w.state[k], w.state[k + 1]);
                let (s, c) = w.state[k + 3].sin_cos();
                let q = self.point(x, y);
                if q[0].abs().max(q[1].abs()) > 2.4 {
                    continue;
                }
                self.patch(x, y, 3.61, 1.68, (s, c), [245, 0, 0, 196]);
                for side in [-1., 1.] {
                    if sun.beams {
                        self.patch(
                            x + c * 7.2 - s * side * 0.91,
                            y + s * 7.2 + c * side * 0.91,
                            5.34,
                            1.87,
                            (s, c),
                            [0, 171, 0, 194],
                        );
                        self.patch(
                            x + c * 5.45 - s * side * 0.78,
                            y + s * 5.45 + c * side * 0.78,
                            3.31,
                            0.65,
                            (s, c),
                            [0, 206, 0, 85],
                        );
                    }
                    for axle in [-1.42, 1.48] {
                        self.patch(
                            x + c * axle - s * side * 0.8,
                            y + s * axle + c * side * 0.8,
                            0.54,
                            0.32,
                            (s, c),
                            [250, 0, 0, 161],
                        );
                    }
                }
            }
        }
        self.submit(ctx, false)
    }
    pub(super) unsafe fn ground(
        &mut self,
        cam: &Camera,
        w: &Walk,
        crowd: &actors::People,
        sun: &Sun,
    ) -> Result<(), String> {
        let ctx = g::vita2d_get_context();
        let scale = EDGE as f32 / SIDE;
        // Snap to whole texels so a stationary shadow cannot crawl as the
        // camera moves through a sub-pixel distance.
        self.center =
            [0, 1].map(|i| ((cam.eye[i] + cam.axes[2][i] * 4.95) * scale).round() / scale);
        self.base = 0;
        self.slot ^= 1;
        self.atlas.begin(ctx, 1.)?;
        let result = self.lights(ctx, w, crowd, sun);
        self.atlas.end(ctx, None);
        result
    }

    pub(super) unsafe fn air(
        &mut self,
        cam: &Camera,
        w: &Walk,
        field: &Field,
        sun: &Sun,
    ) -> Result<(), String> {
        if w.classic {
            return Ok(());
        }
        let ctx = g::vita2d_get_context();
        g::sceGxmSetFrontDepthWriteEnable(
            ctx,
            g::SceGxmDepthWriteMode_SCE_GXM_DEPTH_WRITE_DISABLED,
        );
        // Each world-space segment gets an independent phase and a bounded
        // pixel width. The occlusion field prevents rain under the vaults.
        if sun.rain > 0.002 {
            let t = sun.time;
            let wind = (t * 0.37).sin() * 0.16;
            let tail = project(cam, [-0.013 + wind * 0.009, 0.004, 0.104]);
            let count = (DROPS as f32 * sun.rain) as usize;
            let u = (t * 0.91 - cam.eye[0]) / 18.;
            let v = (-t * 0.284 - cam.eye[1]) / 18.;
            let (u, v) = (u - u.floor(), v - v.floor());
            for &[x, y, z, r] in self.drops.iter().take(count) {
                let dx = x + u;
                let dx = (dx - (dx as u32) as f32 - 0.5) * 18.;
                let dy = y + v;
                let dy = (dy - (dy as u32) as f32 - 0.5) * 18.;
                let along = dx * cam.axes[2][0] + dy * cam.axes[2][1];
                if along < -1. || along > 10. {
                    continue;
                }
                let (floor, clear) = field.ground(cam.eye[0] + dx, cam.eye[1] + dy);
                if clear < 91 {
                    continue;
                }
                let fall = t * (1.13 + 0.22 * r) + 1. - z;
                let h = (1. - (fall - (fall as u32) as f32)) * 6.7;
                let q = project(cam, [dx, dy, floor + h - cam.eye[2]]);
                if !inside(q) || q[3] < 0.43 {
                    continue;
                }
                let strength =
                    ramp(q[3], 0.48, 1.46) * (1. - ramp(q[3], 6., 10.)) * (clear as f32 / 255.);
                let width = q[3] * 0.0021 + 0.00126;
                let length = 0.56 + r * 0.59;
                emit(
                    &mut self.vertices,
                    q,
                    [width, 0.],
                    [tail[0] * length, tail[1] * length],
                    [193, 210, 229, ((74. + r * 54.) * strength) as u8],
                    false,
                );
            }
        }
        for (i, bulb) in field.lamps.iter().enumerate() {
            let intensity = sun.power[usize::from(i != 0)];
            if intensity < 0.01 {
                continue;
            }
            let d = [0, 1, 2].map(|k| bulb.at[k] - cam.eye[k]);
            let q = project(cam, d);
            if !inside(q) {
                continue;
            }
            let mut center = q;
            center[2] -= 0.25 * 0.34 / (q[3] - 0.34).max(0.125);
            let radius = 0.48 + 0.017 * q[3];
            let power = intensity * (1. - ramp(q[3], 18., 42.));
            for (factor, color) in [
                (2.4, [255, 156, 74, 39]),
                (0.9, [255, 213, 137, 94]),
                (0.34, [255, 246, 213, 210]),
            ] {
                let r = radius * factor;
                let [a, b, c, alpha] = color;
                emit(
                    &mut self.vertices,
                    center,
                    [r, 0.],
                    [0., r * 1.76],
                    [a, b, c, (alpha as f32 * power) as u8],
                    false,
                );
            }
        }
        if sun.beams {
            self.headlamps(cam, w);
        }
        self.submit(ctx, true)
    }
    /// A small flare in front of each lens, brightest when it points at the eye.
    fn headlamps(&mut self, cam: &Camera, w: &Walk) {
        for k in [32, 40] {
            let car = &w.state[k..k + 6];
            let (s, c) = car[3].sin_cos();
            let (climb, _) = car[4].sin_cos();
            for side in [-0.71, 0.71] {
                let at = [
                    car[0] + c * 2.17 - s * side,
                    car[1] + s * 2.17 + c * side,
                    car[2] + 0.64 - climb * 2.17,
                ];
                let d = [0, 1, 2].map(|i| at[i] - cam.eye[i]);
                let range = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
                let facing = -(d[0] * c + d[1] * s) / range.max(0.1);
                let q = project(cam, d);
                if facing < 0.12 || range > 70. || !inside(q) {
                    continue;
                }
                let mut center = q;
                center[2] -= 0.25 * 0.42 / (q[3] - 0.42).max(0.125);
                let power = ramp(facing, 0.12, 0.96) * (1. - ramp(range, 40., 70.));
                let radius = 0.13 + 0.011 * q[3];
                for (factor, [r, g, b], alpha) in [
                    (3.1, [176, 206, 255], 46.),
                    (1.15, [214, 230, 255], 128.),
                    (0.5, [255, 255, 255], 235.),
                ] {
                    let r0 = radius * factor;
                    emit(
                        &mut self.vertices,
                        center,
                        [r0, 0.],
                        [0., r0 * 1.76],
                        [r, g, b, (alpha * power) as u8],
                        false,
                    );
                }
            }
        }
    }
}
