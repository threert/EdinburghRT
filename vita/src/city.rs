//! View-frustum and potential-visibility tests. LOD is selected by projected
//! size, sharing one vertex buffer and up to 16 index prefixes per draw.
use crate::data::{asset, Reader};
use crate::walk::Pose;

pub const LEVELS: usize = 16;
pub const MATERIALS: usize = 13;
pub const WET: usize = 9;
pub const WALK_BUDGET: u32 = 98_000;
pub const AIR_BUDGET: u32 = 99_000;
pub const MIRROR_BUDGET: u32 = 21_000;
pub const DETAIL: f32 = 1.5;
pub type Vec3 = [f32; 3];

fn dot(a: Vec3, b: Vec3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn mul(a: Vec3, b: f32) -> Vec3 {
    [a[0] * b, a[1] * b, a[2] * b]
}

pub struct Camera {
    pub eye: Vec3,
    pub axes: [Vec3; 3],
    pub tan: [f32; 2],
    planes: [Vec3; 5],
}

impl Camera {
    pub fn new(p: Pose) -> Self {
        let (sy, cy) = p.yaw.sin_cos();
        let (sp, cp) = p.pitch.sin_cos();
        let x = [sy, -cy, 0.];
        let y = [-sp * cy, -sp * sy, cp];
        let f = [cp * cy, cp * sy, sp];
        let ty = (p.fov.to_radians() * 0.5).tan();
        let tx = ty * 960. / 544.;
        let axes = [mul(x, 1. / tx), mul(y, 1. / ty), f];
        let planes = [
            f,
            sub(f, axes[0]),
            sub(f, mul(axes[0], -1.)),
            sub(f, axes[1]),
            sub(f, mul(axes[1], -1.)),
        ];
        Self {
            eye: p.eye,
            axes,
            tan: [tx, ty],
            planes,
        }
    }

    pub fn mirror(&self, [sx, sy, z]: Vec3) -> Self {
        let n = [-sx, -sy, 1.];
        let k = 2. / dot(n, n);
        let reflect = |a: Vec3| sub(a, mul(n, k * dot(a, n)));
        let eye = sub(self.eye, mul(n, k * (self.eye[2] - z)));
        Self {
            eye,
            axes: self.axes.map(reflect),
            planes: self.planes.map(reflect),
            tan: self.tan,
        }
    }

    // Fold the millimetre decode into the matrix. Subtract the eye from
    // the batch origin before applying projection to keep small details stable.
    pub fn matrix(&self, origin: Vec3, unit: f32) -> [f32; 16] {
        let offset = sub(origin, self.eye);
        let [x, y, f] = self.axes;
        let (near, far) = (0.125, 790.);
        let a = (far + near) / (far - near);
        let b = -2. * near * far / (far - near);
        let depth = dot(f, offset);
        [
            x[0] * unit,
            x[1] * unit,
            x[2] * unit,
            dot(x, offset),
            y[0] * unit,
            y[1] * unit,
            y[2] * unit,
            dot(y, offset),
            f[0] * unit * a,
            f[1] * unit * a,
            f[2] * unit * a,
            depth * a + b,
            f[0] * unit,
            f[1] * unit,
            f[2] * unit,
            depth,
        ]
    }

    pub fn sees(&self, center: Vec3, radius: f32) -> bool {
        let d = sub(center, self.eye);
        self.planes
            .iter()
            .all(|&n| dot(n, d) >= -radius * dot(n, n).sqrt())
    }

    fn distance2(&self, b: &Batch) -> Option<f32> {
        let d = sub(b.center, self.eye);
        let h = b.half;
        for n in self.planes {
            let radius = n[0].abs() * h[0] + n[1].abs() * h[1] + n[2].abs() * h[2];
            if dot(n, d) < -radius {
                return None;
            }
        }
        let q = [
            (d[0].abs() - h[0]).max(0.),
            (d[1].abs() - h[1]).max(0.),
            (d[2].abs() - h[2]).max(0.),
        ];
        Some(dot(q, q))
    }
}

pub struct Batch {
    center: Vec3,
    half: Vec3,
    pub origin: Vec3,
    pub unit: f32,
    pub material: usize,
    pub part: usize,
    pub offset: usize,
    pub vertices: usize,
}

impl Batch {
    // Near the ground, keep the separate geometry of the paving slabs.
    // Beyond that, spend the budget on the silhouettes above the street.
    fn paving_lod(&self, d2: f32) -> i32 {
        if !matches!(self.material, 10 | 11)
            || self.center[0].abs() + self.half[0] > 92.
            || (self.center[1] - 328.).abs() + self.half[1] > 46.
            || self.half[2] > 0.8
        {
            return 0;
        }
        (((d2.to_bits() >> 23) as i32 - 134) * 2).clamp(0, 12)
    }
}

pub struct IndexList {
    pub batch: usize,
    pub part: usize,
    pub offset: usize,
    counts: [u16; LEVELS],
}

impl IndexList {
    fn count(&self, bias: i32, level: usize) -> u32 {
        if level > LEVELS {
            return 0;
        }
        let i = (level as i32 - bias).max(0) as usize;
        self.counts[i.min(LEVELS - 1)] as u32
    }
}

pub struct City {
    pub batches: Vec<Batch>,
    pub indices: Vec<IndexList>,
    pub parts: usize,
    mesh_parts: usize,
    air_parts: usize,
    airborne: Vec<(Vec3, f32)>,
    pub total: u32,
    origin: Vec3,
    size: [i32; 2],
    heights: Vec<f32>,
    bits: Vec<u8>,
    sectors: Vec<Vec<(u16, i16)>>,
}

#[derive(Default)]
pub struct Draws {
    // (index list, element count), in material order
    pub ranges: Vec<(usize, u32)>,
    pub triangles: u32,
    pub potential: u32,
    pub budget: u32,
    pub shift: usize,
    pub cell: Option<usize>,
    pub sector: bool,
    pub air: Option<usize>,
    scratch: Vec<(usize, i32)>,
}

impl Draws {
    /// Frustum survivors before detail selection. This count stays fixed
    /// as index prefixes change, so it cannot feed back into its own limit.
    pub fn street_candidates(&self) -> usize {
        if self.cell.is_some() && self.sector {
            self.scratch.len()
        } else {
            0
        }
    }
}

impl City {
    pub fn load() -> Result<Self, String> {
        let mut city = Self::base(&asset("city")?)?;
        if city.total == 0 {
            return Err("empty city".into());
        }
        city.views(&asset("views")?, false)?;
        city.views(&asset("air")?, true)?;
        Ok(city)
    }

    fn base(bytes: &[u8]) -> Result<Self, String> {
        let mut r = Reader(bytes);
        r.version(b"ECT2")?;
        let n = r.word()? as usize;
        let parts = r.word()? as usize;
        if n == 0 || n > 32768 || parts == 0 || parts > 16 {
            return Err("invalid batch count".into());
        }
        let mut batches = Vec::with_capacity(n);
        let mut indices = Vec::with_capacity(n);
        let mut total = 0;
        for batch in 0..n {
            let center = r.vec3()?;
            let half = r.vec3()?;
            let origin = r.vec3()?;
            let unit = r.scalar()?;
            let material = r.word()? as usize;
            let part = r.word()? as usize;
            let offset = r.word()? as usize;
            let vertices = r.word()? as usize;
            let counts = Self::counts(&mut r)?;
            if part >= parts
                || material >= MATERIALS
                || !offset.is_multiple_of(16)
                || vertices == 0
                || vertices > 65535
                || unit <= 0.
                || half.iter().any(|&a| a < 0.)
            {
                return Err("invalid draw range".into());
            }
            total += counts[0] as u32;
            batches.push(Batch {
                center,
                half,
                origin,
                unit,
                material,
                part,
                offset,
                vertices,
            });
            let start = offset
                .checked_add(vertices * 16)
                .ok_or("bad vertex offset")?;
            indices.push(IndexList {
                batch,
                part,
                offset: start,
                counts,
            });
        }
        let (w, h) = (r.word()?, r.word()?);
        let origin = r.vec3()?;
        if w > 512 || h > 512 || origin[2] <= 0. {
            return Err("invalid visibility table".into());
        }
        let mut heights = Vec::with_capacity((w * h) as usize);
        for _ in 0..w * h {
            heights.push(r.scalar()?);
        }
        let bits = r.take(heights.len() * n.div_ceil(8))?.to_vec();
        r.finish()?;
        Ok(Self {
            batches,
            parts,
            mesh_parts: parts,
            air_parts: parts,
            airborne: Vec::new(),
            indices,
            total,
            origin,
            size: [w as i32, h as i32],
            heights,
            bits,
            sectors: Vec::new(),
        })
    }

    fn counts(r: &mut Reader) -> Result<[u16; LEVELS], String> {
        let mut counts = [0; LEVELS];
        for c in &mut counts {
            *c = r.u16()?;
        }
        if counts[0] == 0 || !counts.windows(2).all(|p| p[0] >= p[1]) {
            return Err("invalid index count".into());
        }
        Ok(counts)
    }

    fn views(&mut self, bytes: &[u8], air: bool) -> Result<(), String> {
        let mut r = Reader(bytes);
        r.version(if air { b"EAV1" } else { b"EVW1" })?;
        let n = r.word()? as usize;
        let parts = r.word()? as usize;
        let cells = r.word()? as usize;
        let first = self.indices.len();
        let part_base = self.parts;
        if n > 65535 - first
            || parts == 0
            || parts > 16
            || cells > 16384
            || (!air && cells != self.heights.len())
        {
            return Err("invalid view list".into());
        }
        if air {
            self.air_parts = part_base;
            for _ in 0..cells {
                let p = r.vec3()?;
                let spacing = r.scalar()?;
                if !(1.0..=100.).contains(&spacing) {
                    return Err("invalid flight probe".into());
                }
                self.airborne.push((p, spacing * spacing * 1.96));
            }
        }
        let base = self.batches.len();
        self.parts += parts;
        self.indices.reserve(n);
        for _ in 0..n {
            let batch = r.u16()? as usize;
            let part = r.u16()? as usize + part_base;
            let offset = r.word()? as usize;
            let counts = Self::counts(&mut r)?;
            if batch >= base
                || part >= self.parts
                || !offset.is_multiple_of(16)
                || counts[0] > self.indices[batch].counts[0]
            {
                return Err("invalid sector range".into());
            }
            self.indices.push(IndexList {
                batch,
                part,
                offset,
                counts,
            });
        }
        self.sectors.reserve(cells);
        for _ in 0..cells {
            let len = r.u16()? as usize;
            if len > base {
                return Err("bad sector length".into());
            }
            let mut list = Vec::with_capacity(len);
            let mut next = 0;
            for _ in 0..len {
                let id = r.u16()? as usize + first;
                let bias = r.u16()? as i32 - 16;
                if id >= self.indices.len() || self.indices[id].batch < next || bias.abs() > 15 {
                    return Err("invalid sector".into());
                }
                next = self.indices[id].batch + 1;
                list.push((id as u16, bias as i16));
            }
            self.sectors.push(list);
        }
        r.finish()
    }

    // The most frequently referenced vertex block and the street indices
    // benefit most from scarce fast memory. The rest can use mapped LPDDR.
    pub fn hot_parts(&self) -> [usize; 2] {
        let mut frequent = vec![0u64; self.mesh_parts];
        for list in &self.sectors[..self.heights.len()] {
            for &(id, _) in list {
                let idx = &self.indices[id as usize];
                frequent[self.batches[idx.batch].part] += idx.counts[0] as u64;
            }
        }
        let hot = (0..self.mesh_parts).max_by_key(|&i| frequent[i]).unwrap();
        [hot, self.mesh_parts]
    }

    pub fn part_name(&self, part: usize) -> String {
        if part < self.mesh_parts {
            format!("mesh{part}")
        } else if part < self.air_parts {
            format!("index{}", part - self.mesh_parts)
        } else {
            format!("aerial{}", part - self.air_parts)
        }
    }

    pub fn verify(&self, part: usize, data: &[u8]) -> Result<(), String> {
        for list in self.indices.iter().filter(|b| b.part == part) {
            let b = &self.batches[list.batch];
            let size = list.counts[0] as usize * 6;
            let indices = data
                .get(list.offset..)
                .and_then(|s| s.get(..size))
                .ok_or("bad mesh offset")?;
            if indices
                .as_chunks::<2>()
                .0
                .iter()
                .any(|&p| u16::from_le_bytes(p) as usize >= b.vertices)
            {
                return Err("index outside batch".into());
            }
        }
        Ok(())
    }

    fn cell(&self, eye: Vec3) -> Option<usize> {
        let [x, y, step] = self.origin;
        let i = ((eye[0] - x) / step).round() as i32;
        let j = ((eye[1] - y) / step).round() as i32;
        if i < 0 || j < 0 || i >= self.size[0] || j >= self.size[1] {
            return None;
        }
        let cell = (i + j * self.size[0]) as usize;
        let z = self.heights[cell];
        (z > 0. && (eye[2] - z).abs() < 2.2).then_some(cell)
    }

    fn flight(&self, eye: Vec3) -> Option<usize> {
        if eye[2] < 87. {
            return None;
        }
        let mut result = None;
        let mut best = f32::MAX;
        for (id, &(center, r2)) in self.airborne.iter().enumerate() {
            let v = sub(center, eye);
            let d2 = dot(v, v);
            if d2 < best && d2 < r2 && self.sectors[self.heights.len() + id].len() > 50 {
                result = Some(self.heights.len() + id);
                best = d2;
            }
        }
        result
    }

    pub fn select(&self, cam: &Camera, draws: &mut Draws, budget: u32, detail: f32) {
        self.choose(cam, draws, budget, detail, self.cell(cam.eye), false)
    }

    pub fn reflections(&self, cam: &Camera, draws: &mut Draws, budget: u32, cell: Option<usize>) {
        self.choose(cam, draws, budget, 0.48, cell, true)
    }

    fn choose(
        &self,
        cam: &Camera,
        draws: &mut Draws,
        budget: u32,
        detail: f32,
        cell: Option<usize>,
        reflection: bool,
    ) {
        draws.ranges.clear();
        draws.scratch.clear();
        draws.cell = cell;
        let mut tris = [0u32; LEVELS + 2];
        let mut consider = |id: usize, bias: i32| {
            let list = &self.indices[id];
            if reflection && self.batches[list.batch].material >= WET {
                return;
            }
            if list.count(bias, 0) == 0 {
                return;
            }
            draws.scratch.push((id, bias));
            for (level, sum) in tris.iter_mut().enumerate() {
                let count = list.count(bias, level);
                if count == 0 {
                    break;
                }
                *sum += count;
            }
        };
        draws.air = if cell.is_none() {
            self.flight(cam.eye)
        } else {
            None
        };
        let sector = cell
            .or(draws.air)
            .map(|cell| self.sectors[cell].as_slice())
            .filter(|s| !s.is_empty());
        draws.sector = sector.is_some();
        if let Some(lists) = sector {
            for &(id, bias) in lists {
                let (id, bias) = (id as usize, bias as i32);
                let b = &self.batches[self.indices[id].batch];
                if let Some(d) = cam.distance2(b) {
                    consider(id, bias - b.paving_lod(d));
                }
            }
        } else {
            // Flying or outside the surveyed streets: projected area only,
            // with the conservative street-level visibility union where valid.
            let stride = self.batches.len().div_ceil(8);
            let mask = draws.cell.map(|cell| &self.bits[cell * stride..][..stride]);
            let scale = cam.tan[1] / (0.6494076 * detail);
            for (i, b) in self.batches.iter().enumerate() {
                let Some(dist2) = cam.distance2(b) else {
                    continue;
                };
                if dist2 > 100. && mask.is_some_and(|bits| bits[i / 8] & (1 << (i % 8)) == 0) {
                    continue;
                }
                let d = dist2 * scale * scale;
                let level = ((d.to_bits() >> 23) as i32 - 128).clamp(0, LEVELS as i32 - 1);
                consider(i, -level - b.paving_lod(dist2));
            }
        }
        // Without a visibility list, one distant view can span nearly two
        // thousand batches. Reserve time for their draw commands even when
        // their triangle count is low. Only adjust the fallback, continuously
        // with candidate count, so a turn does not trigger a whole LOD step.
        let budget = if sector.is_none() && !reflection {
            let extra = draws.scratch.len().saturating_sub(1100) as u32;
            budget.min(WALK_BUDGET - (extra * 36).min(40_000))
        } else {
            budget
        };
        draws.budget = budget;
        draws.potential = tris[0];
        let shift = tris.iter().position(|&n| n <= budget).unwrap();
        draws.shift = shift;
        // Interpolate between adjacent prefixes to avoid a whole LOD jump
        // across every building when one new batch enters the frustum.
        let finer = shift.saturating_sub(1);
        let factor = if shift == 0 {
            0
        } else {
            (((budget - tris[shift]) as u64) << 16) / (tris[finer] - tris[shift]) as u64
        } as u32;
        draws.triangles = 0;
        let mut carry = 0;
        for &(id, bias) in &draws.scratch {
            let list = &self.indices[id];
            let low = list.count(bias, shift);
            let extra = (list.count(bias, finer) - low) * factor + carry;
            let n = low + (extra >> 16);
            carry = extra & 65535;
            if n > 0 {
                draws.ranges.push((id, n * 3));
                draws.triangles += n;
            }
        }
    }
}
