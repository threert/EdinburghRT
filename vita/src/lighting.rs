//! Ambient visibility, two sun positions and occluded lamps. Interpolate
//! the same transfer terms for the static survey and animated meshes.
use crate::city::Vec3;
use crate::data::{asset, Reader};
use crate::walk::Walk;

#[inline]
pub fn ramp(x: f32, a: f32, b: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}
fn mix(a: Vec3, b: Vec3, t: f32) -> Vec3 {
    std::array::from_fn(|k| a[k] + (b[k] - a[k]) * t)
}
fn mul(a: Vec3, t: f32) -> Vec3 {
    a.map(|v| v * t)
}
fn add(a: Vec3, b: Vec3) -> Vec3 {
    std::array::from_fn(|k| a[k] + b[k])
}
pub struct Lamp {
    pub at: Vec3,
    pub range2: f32,
    pub cd: f32,
}
pub struct Field {
    size: [usize; 2],
    origin: [f32; 2],
    scale: f32,
    samples: Vec<[u8; 10]>,
    heights: Vec<u16>,
    pub lamps: Vec<Lamp>,
}

pub struct Sun {
    pub street: [f32; 16],
    pub sky: [f32; 16],
    pub direction: Vec3,
    pub night: f32,
    pub power: [f32; 2],
    pub rain: f32,
    pub time: f32,
    pub beams: bool,
}
pub struct ModelLight {
    pub fill: Vec3,
    pub source: [f32; 4],
    pub key: Vec3,
    pub shade: f32,
}

impl Sun {
    pub fn new(w: &Walk) -> Self {
        let s = &w.state;
        let (height, hour, wet, rain, cloud, manual, grid, direction) = if w.classic {
            (0.26, 16.44, 1., 0., 0.07, 0., 0., [0.964, 0.061, 0.26])
        } else {
            (
                s[29],
                s[16],
                s[18],
                s[17],
                s[19],
                s[21],
                s[20],
                [s[27], s[28], s[29]],
            )
        };
        let night = 1. - ramp(height, -0.158, 0.032);
        let dusk = 1. - ramp(height, 0.005, 0.323);
        let cover = cloud * (1. - 0.54 * night);
        let noon = ramp(height, 0.19, 0.57);
        let visibility = (1. - ramp(cloud, 0.02, 0.992)) * ramp(height, -0.012, 0.123);
        let late = ramp(hour, 13.36, 16.45);
        let lamps = ramp(grid, 0.045, 0.86);
        let ambient = mix([0.886, 0.942, 1.052], [0.883, 0.897, 0.978], dusk);
        let ambient = mix(ambient, [0.76, 0.814, 0.884], cover);
        let ambient = mix(ambient, [0.318, 0.396, 0.569], night);
        let sun = mul(
            mix(
                [0.59, 0.29, 0.116],
                [0.538, 0.483, 0.416],
                ramp(height, 0.065, 0.545),
            ),
            visibility,
        );
        let haze = mix([0.866, 0.728, 0.633], [0.79, 0.828, 0.892], noon);
        let haze = mix(haze, [0.878, 0.572, 0.464], dusk);
        let haze = mix(haze, [0.609, 0.666, 0.747], cover);
        let haze = mix(haze, [0.124, 0.175, 0.287], night);
        let fog = 0.0037 - 0.0015 * noon + 0.0016 * night + 0.0024 * cover + 0.0049 * rain;
        let zenith = mix([0.497, 0.62, 0.783], [0.459, 0.497, 0.607], dusk);
        let zenith = mix(zenith, [0.506, 0.584, 0.677], cover);
        let zenith = mix(zenith, [0.051, 0.085, 0.166], night);
        let horizon = mul(haze, 1.075);
        let glare = mul(
            mix([1., 0.59, 0.341], [1., 0.875, 0.742], noon),
            visibility * 0.46,
        );
        let street = [
            ambient[0],
            ambient[1],
            ambient[2],
            manual,
            sun[0],
            sun[1],
            sun[2],
            lamps,
            haze[0],
            haze[1],
            haze[2],
            fog,
            1. - late,
            late,
            wet,
            0.56 + 0.44 * night,
        ];
        let sky = [
            zenith[0],
            zenith[1],
            zenith[2],
            cover,
            horizon[0],
            horizon[1],
            horizon[2],
            visibility,
            direction[0],
            direction[1],
            direction[2],
            night,
            glare[0],
            glare[1],
            glare[2],
            dusk,
        ];
        Self {
            street,
            sky,
            direction,
            night,
            power: [manual, lamps],
            rain,
            time: s[22],
            beams: s[25] > 0.5,
        }
    }
}

impl Sun {
    // Project the reflected sun onto the wet plane. A clamped lobe gives a
    // stable footprint across mip levels and fades behind the viewer.
    pub fn highlight(&self, cam: &crate::city::Camera) -> [f32; 4] {
        let s = self.direction;
        let p = cam.axes.map(|a| a[0] * s[0] + a[1] * s[1] - a[2] * s[2]);
        let inv = 1. / p[2].max(0.12);
        let energy = ramp(p[2], 0.16, 0.67) * self.street[4] * 1.94;
        [p[0] * inv, p[1] * inv, energy, self.rain]
    }
}

impl Field {
    pub fn load() -> Result<Self, String> {
        let bytes = asset("light")?;
        let mut r = Reader(&bytes);
        r.version(b"ELT2")?;
        let size = [r.word()? as usize, r.word()? as usize];
        let origin = [r.scalar()?, r.scalar()?];
        let step = r.scalar()?;
        let count = r.word()?;
        if size != [544, 272] || !(0.1..=0.75).contains(&step) || count != 16 {
            return Err("Invalid probe field".into());
        }
        let mut lamps = Vec::new();
        for _ in 0..count {
            let at = r.vec3()?;
            let range = r.scalar()?;
            let cd = r.scalar()?;
            if !(1.0..=24.0).contains(&range) || !(1.0..=220.0).contains(&cd) {
                return Err("Invalid lamp".into());
            }
            lamps.push(Lamp {
                at,
                range2: range * range,
                cd,
            });
        }
        let n = size[0] * size[1];
        let direct = r.take(n * 6)?.as_chunks::<6>().0;
        let heights = r
            .take(n * 2)?
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&v| u16::from_le_bytes(v))
            .collect();
        let indirect = r.take(n * 4)?.as_chunks::<4>().0;
        let samples = direct
            .iter()
            .zip(indirect)
            .map(|(d, b)| {
                let mut s = [0u8; 10];
                s[..6].copy_from_slice(d);
                s[6..].copy_from_slice(b);
                s
            })
            .collect();
        r.finish()?;
        Ok(Self {
            size,
            origin,
            scale: 1. / step,
            samples,
            heights,
            lamps,
        })
    }
    pub fn at(&self, p: Vec3) -> [f32; 10] {
        let x = ((p[0] - self.origin[0]) * self.scale).clamp(0., self.size[0] as f32 - 1.001);
        let y = ((p[1] - self.origin[1]) * self.scale).clamp(0., self.size[1] as f32 - 1.001);
        let (u, v) = (x.fract(), y.fract());
        let k = y as usize * self.size[0] + x as usize;
        let (a, b, c, d) = (
            self.samples[k],
            self.samples[k + 1],
            self.samples[k + self.size[0]],
            self.samples[k + self.size[0] + 1],
        );
        std::array::from_fn(|i| {
            let p = a[i] as f32 * (1. - u) + b[i] as f32 * u;
            let q = c[i] as f32 * (1. - u) + d[i] as f32 * u;
            (p + (q - p) * v) * (1. / 255.)
        })
    }
    pub fn ground(&self, x: f32, y: f32) -> (f32, u8) {
        let j = (((x - self.origin[0]) * self.scale + 0.5) as usize).min(self.size[0] - 1);
        let k = (((y - self.origin[1]) * self.scale + 0.5) as usize).min(self.size[1] - 1)
            * self.size[0]
            + j;
        (70. + self.heights[k] as f32 * 0.001, self.samples[k][5])
    }
    pub fn illuminate(&self, pos: Vec3, sun: &Sun) -> ModelLight {
        let p = self.at(pos);
        let t = sun.street;
        let open = 0.55 + 0.53 * p[0];
        let mut fill = mul([t[0], t[1], t[2]], open);
        // First-hit diffuse return is a fill term. It never casts a
        // second shadow or invents a key when the lamp itself is occluded.
        // Values above were packed with a range of [0, 0.5].
        let bounce_sun = 0.5 * (p[6] * t[12] + p[7] * t[13]);
        let bounce_lamp = 0.5 * (p[8] * sun.power[1] + p[9] * sun.power[0]);
        fill = add(fill, mul([t[4], t[5], t[6]], bounce_sun * 1.35));
        fill = add(
            fill,
            mul([1., 0.681, 0.396], bounce_lamp * (0.86 + 0.55 * sun.night)),
        );
        let solar = (p[1] * t[12] + p[2] * t[13]).clamp(0., 1.);
        let mut key = mul([t[4], t[5], t[6]], solar);
        let mut source = [sun.direction[0], sun.direction[1], sun.direction[2], 0.];
        let lamp = (p[3] * sun.power[1] + p[4] * sun.power[0]).min(1.);
        if lamp > 0.006 {
            let warm = mul([1., 0.681, 0.396], lamp * (0.88 + 0.46 * sun.night));
            fill = add(fill, mul(warm, 0.38));
            let mut best = 0.;
            let mut light = [0., 0., 0., 1.];
            for (i, bulb) in self.lamps.iter().enumerate() {
                let power = sun.power[usize::from(i != 0)];
                let d = [
                    bulb.at[0] - pos[0],
                    bulb.at[1] - pos[1],
                    bulb.at[2] - pos[2],
                ];
                let d2 = d[0] * d[0] + d[1] * d[1] + (d[2] - 1.2) * (d[2] - 1.2);
                let energy = power * bulb.cd / (d2 + 1.3);
                if d2 < bulb.range2 + 2. && energy > best {
                    best = energy;
                    light = [d[0], d[1], d[2], 1.];
                }
            }
            if best > 0. && warm[0] > key[0] {
                fill = add(fill, mul(key, 0.29));
                key = warm;
                source = light;
            } else {
                fill = add(fill, mul(warm, 0.31));
            }
        }
        ModelLight {
            fill,
            source,
            key,
            shade: (key[0] * 1.32).min(1.),
        }
    }
}
