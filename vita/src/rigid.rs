//! The two Model Y cars, their glazing and drivers, and umbrella morphs.
use super::*;
use crate::city::Vec3;
use crate::lighting::ModelLight;

struct Part {
    vb: *const u8,
    /// Near, middle and distant lists over one vertex buffer.
    indices: [(*const u8, u32); 3],
}
pub(super) struct Rigid {
    _vs: Registered,
    _fs: Registered,
    vp: *mut g::SceGxmVertexProgram,
    opaque: Fragment,
    glass: Fragment,
    params: [*const g::SceGxmProgramParameter; 8],
    parts: Vec<Part>,
}

fn axes(yaw: f32, pitch: f32, roll: f32, scale: f32, cloth: Vec3, motion: [f32; 4]) -> [f32; 16] {
    let (s, c) = yaw.sin_cos();
    let (u, v) = pitch.sin_cos();
    let (a, b) = roll.sin_cos();
    [
        c * v * scale,
        (c * u * a - s * b) * scale,
        (c * u * b + s * a) * scale,
        cloth[0],
        s * v * scale,
        (s * u * a + c * b) * scale,
        (s * u * b - c * a) * scale,
        cloth[1],
        -u * scale,
        v * a * scale,
        v * b * scale,
        cloth[2],
        motion[0],
        motion[1],
        motion[2],
        motion[3],
    ]
}

impl Rigid {
    pub(super) unsafe fn new(p: &Patcher, s: &Shaders, ram: &mut Arena) -> Result<Self, String> {
        let (v, f) = s.pair("rigid")?;
        let vs = Registered::new(p.raw, v)?;
        let fs = Registered::new(p.raw, f)?;
        let mut attrs = Vec::new();
        for (key, offset, format, count) in [
            ("aPos", 0, S16, 3),
            ("aNormal", 6, program::S16N, 3),
            ("aDelta", 12, S16, 3),
            ("aSurface", 18, U8N, 2),
            ("aColor", 20, U8N, 4),
        ] {
            let reg = vs
                .attribute_index(key)
                .ok_or_else(|| format!("Rigid: {key}"))?;
            attrs.push(Attr {
                reg,
                offset,
                format,
                count,
                stream: 0,
            });
        }
        let vp = program::vertex_program(p.raw, &vs, &attrs, &[24])?;
        let fragment = |b| Fragment::new(p, &vs, &fs, b, true);
        let opaque = fragment(Blend::Opaque)?;
        let glass = fragment(Blend::Alpha)?;
        let params = [
            "uMvp", "uFrame", "uEye", "uLight", "uAmbient", "uKey", "uHaze", "uFinish",
        ]
        .map(|k| vs.param(k));
        if params.iter().any(|p| p.is_null()) {
            return Err("Missing rigid uniforms".into());
        }
        let raw = asset("rigid")?;
        let mut r = Reader(&raw);
        r.version(b"ERG3")?;
        let mut parts = Vec::new();
        for _ in 0..5 {
            let n = r.word()? as usize;
            let sizes = [r.word()?, r.word()?, r.word()?];
            if n == 0
                || n > 65535
                || !sizes.is_sorted_by(|a, b| a >= b)
                || sizes.iter().any(|&m| m == 0 || m % 3 != 0 || m > 65535)
            {
                return Err("Invalid vehicle mesh".into());
            }
            let vb = actors::upload(ram, r.take(n * 24)?)?;
            let mut indices = [(ptr::null(), 0); 3];
            for (size, index) in sizes.into_iter().zip(&mut indices) {
                let data = r.take(size as usize * 2)?;
                if data
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .any(|p| u16::from_le_bytes(*p) as usize >= n)
                {
                    return Err("Bad rigid index".into());
                }
                *index = (actors::upload(ram, data)?, size);
            }
            parts.push(Part { vb, indices });
        }
        r.finish()?;
        Ok(Self {
            _vs: vs,
            _fs: fs,
            vp,
            opaque,
            glass,
            parts,
            params,
        })
    }
    unsafe fn submit(
        &self,
        id: usize,
        cam: &Camera,
        pos: Vec3,
        frame: &[f32; 16],
        l: &ModelLight,
        sun: &Sun,
        braking: bool,
        steer: f32,
        mirror: bool,
    ) -> Result<(), String> {
        let ctx = g::vita2d_get_context();
        let part = &self.parts[id];
        g::sceGxmSetVertexProgram(ctx, self.vp);
        let glazing = id % 2 == 1;
        let fragment = if glazing { &self.glass } else { &self.opaque };
        fragment.bind(ctx, !mirror);
        let mut data = ptr::null_mut();
        if g::sceGxmReserveVertexDefaultUniformBuffer(ctx, &mut data) < 0 || data.is_null() {
            return Err("Car uniforms".into());
        }
        let set = |i: usize, v: &[f32]| program::set_uniform(data, self.params[i], v);
        set(0, &cam.matrix(pos, 1.));
        set(1, frame);
        set(
            2,
            &[
                cam.eye[0] - pos[0],
                cam.eye[1] - pos[1],
                cam.eye[2] - pos[2],
                0.,
            ],
        );
        set(3, &l.source);
        set(
            4,
            &[l.fill[0], l.fill[1], l.fill[2], u8::from(sun.beams) as f32],
        );
        set(
            5,
            &[
                l.key[0],
                l.key[1],
                l.key[2],
                if braking {
                    1.
                } else if sun.beams {
                    0.57
                } else {
                    0.
                },
            ],
        );
        set(6, &sun.street[8..12]);
        let (s, c) = steer.sin_cos();
        set(7, &[u8::from(glazing) as f32, s, c - 1., 0.]);
        let dx = cam.eye[0] - pos[0];
        let dy = cam.eye[1] - pos[1];
        let radius2 = (dx * dx + dy * dy) * cam.tan[1] * cam.tan[1];
        let half_height = if mirror { 92. } else { 272. };
        // Projected size in pixels per metre at which each coarser list starts.
        let steps = if id == 4 { [57., 57.] } else { [76., 33.] };
        let level = steps
            .iter()
            .filter(|&&n| radius2 * n * n > half_height * half_height)
            .count();
        let (ib, count) = part.indices[level];
        g::sceGxmSetVertexStream(ctx, 0, part.vb.cast());
        let rc = g::sceGxmDraw(
            ctx,
            g::SceGxmPrimitiveType_SCE_GXM_PRIMITIVE_TRIANGLES,
            g::SceGxmIndexFormat_SCE_GXM_INDEX_FORMAT_U16,
            ib.cast(),
            count,
        );
        if rc < 0 {
            return Err(format!("Rigid draw {rc:08x}"));
        }
        Ok(())
    }

    pub(super) unsafe fn vehicles(
        &self,
        cam: &Camera,
        w: &Walk,
        mirror: bool,
        field: &Field,
        sun: &Sun,
    ) -> Result<(), String> {
        if w.classic {
            return Ok(());
        }
        for (i, k) in [32, 40].into_iter().enumerate() {
            let s = &w.state[k..k + 8];
            let steer = w.state[crate::walk::STEERING + i];
            let p = [s[0], s[1], s[2]];
            let d2 = (cam.eye[0] - p[0]).powi(2) + (cam.eye[1] - p[1]).powi(2);
            if p[2] < 70.
                || d2 > if mirror { 484. } else { 4900. }
                || !cam.sees([p[0], p[1], p[2] + 1.], 2.95)
            {
                continue;
            }
            let (si, co) = s[6].sin_cos();
            let frame = axes(s[3], s[4], s[5], 1., [1.; 3], [co - 1., si, 0., 0.]);
            let l = field.illuminate(p, sun);
            self.submit(i * 2, cam, p, &frame, &l, sun, s[7] > 0., steer, mirror)?;
            let ctx = g::vita2d_get_context();
            g::sceGxmSetFrontDepthWriteEnable(
                ctx,
                g::SceGxmDepthWriteMode_SCE_GXM_DEPTH_WRITE_DISABLED,
            );
            self.submit(i * 2 + 1, cam, p, &frame, &l, sun, s[7] > 0., steer, mirror)?;
            g::sceGxmSetFrontDepthWriteEnable(
                ctx,
                g::SceGxmDepthWriteMode_SCE_GXM_DEPTH_WRITE_ENABLED,
            );
        }
        Ok(())
    }

    pub(super) unsafe fn canopy(
        &self,
        cam: &Camera,
        pos: Vec3,
        hand: Vec3,
        yaw: f32,
        scale: f32,
        tint: u32,
        cloth: crate::canopy::Canopy,
        light: &ModelLight,
        sun: &Sun,
        mirror: bool,
    ) -> Result<(), String> {
        let (s, c) = yaw.sin_cos();
        let p = [
            pos[0] + (hand[0] * c - hand[1] * s) * scale,
            pos[1] + (hand[0] * s + hand[1] * c) * scale,
            pos[2] + (hand[2] - 0.055) * scale,
        ];
        let color = [16, 8, 0].map(|n| ((tint >> n) & 255) as f32 / 255.);
        let frame = axes(
            yaw,
            cloth.pitch,
            cloth.roll,
            scale,
            color,
            [0., 0., cloth.spread, 1.],
        );
        self.submit(4, cam, p, &frame, light, sun, false, 0., mirror)
    }
}
