//! GXM street and planar reflection passes at fixed resolution.
#[path = "actors.rs"]
mod actors;
#[path = "effects.rs"]
mod effects;
#[path = "rigid.rs"]
mod rigid;
use crate::city::{Camera, City, Draws, MATERIALS, WET};
use crate::data::{asset, Reader};
use crate::lighting::{Field, Sun};
use crate::walk::Walk;
use pocket_vita_gxm::{
    mem::{Arena, Kind},
    patcher::Patcher,
    program::{self, Attr, Blend, Gxp, Output, Registered, F32, S16, U8N},
    target::{ColorFormat, Depth, Msaa, Target},
    texture::{Format, Texture, Uploader, Wrap},
};
use std::ptr;
use vita2d_sys as g;

// Only the main view needs sub-pixel coverage. Patch both raster
// modes against the same vertex shader when a pass is also reflected.
pub(crate) const COVERAGE: Msaa = Msaa::X2;
struct Fragment {
    single: *mut g::SceGxmFragmentProgram,
    main: *mut g::SceGxmFragmentProgram,
}
impl Fragment {
    unsafe fn new(
        p: &Patcher,
        vs: &Registered,
        fs: &Registered,
        blend: Blend,
        main: bool,
    ) -> Result<Self, String> {
        let patch = |aa: Msaa| {
            program::fragment_program(p.raw, fs, Output::Uchar4, aa.gxm(), blend, vs.program())
        };
        let single = patch(Msaa::None)?;
        let main = if main && COVERAGE != Msaa::None {
            patch(COVERAGE)?
        } else {
            single
        };
        Ok(Self { single, main })
    }
    unsafe fn bind(&self, ctx: *mut g::SceGxmContext, main: bool) {
        g::sceGxmSetFragmentProgram(ctx, if main { self.main } else { self.single });
    }
}

struct Program {
    _vs: Registered,
    _fs: Registered,
    vp: *mut g::SceGxmVertexProgram,
    fp: Fragment,
    matrix: *const g::SceGxmProgramParameter,
    sampler: u32,
    height: *const g::SceGxmProgramParameter,
    tone: *const g::SceGxmProgramParameter,
    highlight: *const g::SceGxmProgramParameter,
    project: *const g::SceGxmProgramParameter,
}

#[cfg(feature = "compiler")]
struct Shaders(pocket_vita_gxm::shacccg::Compiler);
#[cfg(not(feature = "compiler"))]
struct Shaders;

impl Shaders {
    fn load() -> Result<Self, String> {
        #[cfg(feature = "compiler")]
        return Ok(Self(pocket_vita_gxm::shacccg::Compiler::load()?));
        #[cfg(not(feature = "compiler"))]
        Ok(Self)
    }

    #[cfg(feature = "compiler")]
    fn compile(&self, name: &str, src: &str) -> Result<Gxp, String> {
        use pocket_vita_gxm::shacccg::Stage;
        let stage = if name.ends_with("_v") {
            Stage::Vertex
        } else {
            Stage::Fragment
        };
        let bytes = self
            .0
            .compile(&format!("{name}.cg"), src, stage, &[])
            .map_err(|e| format!("{name}: {e:?}"))?
            .program;
        crate::usb::save_shader(name, &bytes)?;
        Gxp::new(&bytes)
    }

    // Only the shader authoring build needs a compiler module or proxy.
    fn pair(&self, name: &str) -> Result<(Gxp, Gxp), String> {
        macro_rules! shader {
            ($id:literal) => {{
                #[cfg(feature = "compiler")]
                let code = self.compile($id, include_str!(concat!("../shaders/", $id, ".cg")))?;
                #[cfg(not(feature = "compiler"))]
                let code = Gxp::new(include_bytes!(concat!("../shaders/compiled/", $id, ".gxp")))?;
                code
            }};
        }
        Ok(match name {
            "cast" => (shader!("cast_v"), shader!("cast_f")),
            "sprite" => (shader!("sprite_v"), shader!("sprite_f")),
            "rigid" => (shader!("rigid_v"), shader!("rigid_f")),
            "actor" => (shader!("actor_v"), shader!("actor_f")),
            "sky" => (shader!("sky_v"), shader!("sky_f")),
            "wet" => (shader!("wet_v"), shader!("wet_f")),
            "street" => (shader!("street_v"), shader!("street_f")),
            _ => return Err(format!("Unknown shader {name}")),
        })
    }
}

impl Program {
    unsafe fn new(p: &Patcher, s: &Shaders, name: &str) -> Result<Self, String> {
        let sky = name == "sky";
        let (v, f) = s.pair(name)?;
        let vs = Registered::new(p.raw, v)?;
        let fs = Registered::new(p.raw, f)?;
        let attr = |key: &str, offset, format, count| -> Result<Attr, String> {
            let reg = vs
                .attribute_index(key)
                .ok_or_else(|| format!("{name}: missing {key}"))?;
            Ok(Attr {
                reg,
                offset,
                format,
                count,
                stream: 0,
            })
        };
        let (attrs, stride) = if sky {
            (vec![attr("aPos", 0, F32, 3)?, attr("aUv", 12, F32, 2)?], 20)
        } else {
            (
                vec![
                    attr("aPos", 0, S16, 3)?,
                    attr("aFlux", 6, U8N, 2)?,
                    attr("aUv", 8, program::F16, 2)?,
                    attr("aColor", 12, U8N, 4)?,
                ],
                16,
            )
        };
        let vp = program::vertex_program(p.raw, &vs, &attrs, &[stride])?;
        let fp = Fragment::new(p, &vs, &fs, Blend::Opaque, true)?;
        let matrix = vs.param("uMvp");
        if matrix.is_null() {
            return Err("MVP not found".into());
        }
        let sampler = fs.sampler_index("uMap").ok_or("texture not found")?;
        let tone = vs.param("uTone");
        if tone.is_null() {
            return Err(format!("{name}: light matrix"));
        }
        let highlight = vs.param("uHighlight");
        let project = vs.param("uProject");
        let height = vs.param("uHeight");
        if name == "wet" && height.is_null() {
            return Err("missing height".into());
        }
        Ok(Self {
            _vs: vs,
            _fs: fs,
            vp,
            fp,
            matrix,
            sampler,
            height,
            tone,
            highlight,
            project,
        })
    }

    unsafe fn bind(&self, ctx: *mut g::SceGxmContext, main: bool) {
        g::sceGxmSetVertexProgram(ctx, self.vp);
        self.fp.bind(ctx, main);
    }

    unsafe fn draw(
        &self,
        ctx: *mut g::SceGxmContext,
        matrix: &[f32; 16],
        mesh: &Mesh,
        count: u32,
        tone: &[f32; 16],
        height: Option<[f32; 4]>,
        highlight: &[f32; 4],
        project: [f32; 4],
    ) -> Result<(), String> {
        let mut data = ptr::null_mut();
        let r = g::sceGxmReserveVertexDefaultUniformBuffer(ctx, &mut data);
        if r < 0 || data.is_null() {
            return Err(format!("GXM uniform {r:08x}"));
        }
        program::set_uniform(data, self.matrix, matrix);
        program::set_uniform(data, self.tone, tone);
        if let Some(v) = height {
            program::set_uniform(data, self.highlight, highlight);
            program::set_uniform(data, self.project, &project);
            program::set_uniform(data, self.height, &v);
        }
        g::sceGxmSetVertexStream(ctx, 0, mesh.vb.cast());
        let r = g::sceGxmDraw(
            ctx,
            g::SceGxmPrimitiveType_SCE_GXM_PRIMITIVE_TRIANGLES,
            g::SceGxmIndexFormat_SCE_GXM_INDEX_FORMAT_U16,
            mesh.ib.cast(),
            count,
        );
        if r < 0 {
            return Err(format!("GXM draw {r:08x}"));
        }
        Ok(())
    }
}

struct Mesh {
    vb: *const u8,
    ib: *const u8,
}

unsafe fn dome(arena: &mut Arena) -> Result<(Mesh, u32), String> {
    const NX: u16 = 48;
    const NY: u16 = 24;
    let mut vertices = Vec::new();
    let mut indices = Vec::<u16>::new();
    for j in 0..=NY {
        let v = j as f32 / NY as f32;
        let (h, r) = ((v - 0.5) * std::f32::consts::PI).sin_cos();
        for i in 0..=NX {
            let u = i as f32 / NX as f32;
            let (s, c) = ((u - 0.5) * std::f32::consts::TAU).sin_cos();
            vertices.push([c * r, -s * r, h, u, v]);
            if j < NY && i < NX {
                let a = j * (NX + 1) + i;
                let b = a + NX + 1;
                indices.extend_from_slice(&[a, b, b + 1, a, b + 1, a + 1]);
            }
        }
    }
    let count = indices.len() as u32;
    let vb = arena.alloc(vertices.len() * 20, 16)?;
    let ib = arena.alloc(indices.len() * 2, 16)?;
    ptr::copy_nonoverlapping(vertices.as_ptr().cast(), vb, vertices.len() * 20);
    ptr::copy_nonoverlapping(indices.as_ptr().cast(), ib, indices.len() * 2);
    Ok((Mesh { vb, ib }, count))
}

// A continuous low-poly bed cut from the real paving-height grid. It lies
// below the cobbles so that subpixel gaps reveal stone, never the sky.
const GROUND: [f32; 3] = [0., 320., 86.];
const GRID_UNIT: f32 = 1. / 128.;

struct Surface {
    mesh: Mesh,
    count: u32,
}

unsafe fn surface(arena: &mut Arena, r: &mut Reader) -> Result<Surface, String> {
    let (v, i) = r.surface()?;
    let vb = arena.alloc(v.len(), 16)?;
    let ib = arena.alloc(i.len(), 16)?;
    ptr::copy_nonoverlapping(v.as_ptr(), vb, v.len());
    ptr::copy_nonoverlapping(i.as_ptr(), ib, i.len());
    Ok(Surface {
        mesh: Mesh { vb, ib },
        count: (i.len() / 2) as u32,
    })
}

unsafe fn ground(arena: &mut Arena) -> Result<(Surface, Surface, Texture), String> {
    let data = asset("ground")?;
    let mut r = Reader(&data);
    r.version(b"EGR2")?;
    let paving = surface(arena, &mut r)?;
    let interior = surface(arena, &mut r)?;
    let mut uploader = Uploader::new(4 * 1024 * 1024)?;
    let mut texture = texture(arena, &mut uploader, &mut r)?;
    texture.set_wrap(Wrap::Clamp, Wrap::Clamp);
    r.finish()?;
    uploader.free();
    Ok((paving, interior, texture))
}

unsafe fn texture(
    arena: &mut Arena,
    uploader: &mut Uploader,
    r: &mut Reader,
) -> Result<Texture, String> {
    let (w, h, levels) = (r.word()?, r.word()?, r.word()?);
    let fmt = match r.word()? {
        0 => Format::Rgba8,
        1 => Format::Bc1,
        2 => Format::Bc3,
        _ => return Err("texture format".into()),
    };
    let len = r.word()? as usize;
    if !w.is_power_of_two()
        || !h.is_power_of_two()
        || w > 4096
        || h > 4096
        || levels == 0
        || levels > 12
    {
        return Err("bad texture layout".into());
    }
    let mut tex = uploader.texture(arena, fmt, w, h, levels, r.take(len)?)?;
    tex.set_filter(true, levels > 1);
    tex.set_lod_bias(-0.35);
    Ok(tex)
}

unsafe fn textures(arena: &mut Arena) -> Result<Vec<Texture>, String> {
    let bytes = asset("textures")?;
    let mut r = Reader(&bytes);
    r.version(b"ETX1")?;
    let n = r.word()? as usize;
    if n != MATERIALS + 1 {
        return Err("material count mismatch".into());
    }
    let mut uploader = Uploader::new(4 * 1024 * 1024)?;
    let mut result = Vec::new();
    for i in 0..n {
        let mut tex = texture(arena, &mut uploader, &mut r)?;
        tex.set_wrap(
            Wrap::Repeat,
            if i == MATERIALS {
                Wrap::Clamp
            } else {
                Wrap::Repeat
            },
        );
        result.push(tex);
    }
    uploader.free();
    r.finish()?;
    Ok(result)
}

pub struct Renderer {
    _patcher: Patcher,
    _vram: Arena,
    _main: Arena,
    people: actors::People,
    rigid: rigid::Rigid,
    field: Field,
    street: Program,
    sky: Program,
    wet: Program,
    mirror_unit: u32,
    pool_unit: u32,
    weather: effects::Weather,
    reflection: Target,
    base: Surface,
    interior: Surface,
    ground_tex: Texture,
    dome: Mesh,
    dome_count: u32,
    textures: Vec<Texture>,
    geometry: Vec<Mesh>,
}

impl Renderer {
    pub unsafe fn new(city: &City, mut progress: impl FnMut(&str, f32)) -> Result<Self, String> {
        progress("shaders", 0.17);
        let shaders = Shaders::load()?;
        let patcher = Patcher::new(256 * 1024, 128 * 1024, 128 * 1024)?;
        let street = Program::new(&patcher, &shaders, "street")?;
        let sky = Program::new(&patcher, &shaders, "sky")?;
        let wet = Program::new(&patcher, &shaders, "wet")?;
        let pool_unit = wet._fs.sampler_index("uPool").ok_or("missing shadow map")?;
        let mirror_unit = wet
            ._fs
            .sampler_index("uReflection")
            .ok_or("missing reflection map")?;
        progress("textures", 0.19);
        let mut vram = Arena::new(Kind::Cdram, 2 * 1024 * 1024);
        let textures = textures(&mut vram)?;
        let (dome, dome_count) = dome(&mut vram)?;
        let mut main = Arena::new(Kind::Main, 1024 * 1024);
        let (base, interior, ground_tex) = ground(&mut vram)?;
        let reflection = Target::new(
            &mut vram,
            &mut main,
            320,
            184,
            ColorFormat::Rgba8,
            Msaa::None,
            Depth::Transient,
        )?;
        progress("travellers", 0.30);
        let people = actors::People::new(&patcher, &shaders, &mut main, &mut vram)?;
        let field = Field::load()?;
        let rigid = rigid::Rigid::new(&patcher, &shaders, &mut main)?;
        let weather = effects::Weather::new(&patcher, &shaders, &mut main, &mut vram)?;
        let hot = city.hot_parts();
        let mut bases = Vec::new();
        for i in 0..city.parts {
            progress(
                &format!("mesh {}/{}", i + 1, city.parts),
                0.34 + 0.66 * i as f32 / city.parts as f32,
            );
            let data = asset(&city.part_name(i))?;
            city.verify(i, &data)?;
            // Input is cached; write each aligned chunk once, no CPU reads
            // through a GPU mapping, including on the U16 validation path.
            let dest = if hot.contains(&i) {
                vram.alloc(data.len(), 16)
                    .or_else(|_| main.alloc(data.len(), 16))?
            } else {
                main.alloc(data.len(), 16)?
            };
            ptr::copy_nonoverlapping(data.as_ptr(), dest, data.len());
            bases.push(dest);
        }
        let geometry = city
            .indices
            .iter()
            .map(|list| {
                let b = &city.batches[list.batch];
                let vb = bases[b.part].add(b.offset);
                Mesh {
                    vb,
                    ib: bases[list.part].add(list.offset),
                }
            })
            .collect();
        Ok(Self {
            _patcher: patcher,
            _vram: vram,
            _main: main,
            people,
            rigid,
            field,
            street,
            sky,
            wet,
            reflection,
            mirror_unit,
            pool_unit,
            weather,
            base,
            interior,
            ground_tex,
            dome,
            dome_count,
            textures,
            geometry,
        })
    }

    pub fn pose(&mut self, cam: &Camera, w: &Walk) -> (u32, u32) {
        self.people.prepare(cam, w, &self.field, &Sun::new(w));
        self.people.crowd(cam)
    }
    pub unsafe fn prepare(&mut self, cam: &Camera, w: &Walk) -> Result<(), String> {
        let sun = Sun::new(w);
        self.weather.ground(cam, w, &self.people, &sun)
    }
    pub unsafe fn reflect(
        &mut self,
        cam: &Camera,
        city: &City,
        draws: &Draws,
        walk: &Walk,
    ) -> Result<(), String> {
        let ctx = g::vita2d_get_context();
        self.reflection.begin(ctx, 1.)?;
        let result = self.scene(cam, city, draws, walk, true, 0.);
        self.reflection.end(ctx, None);
        result
    }

    #[cfg(feature = "usb")]
    pub fn surface_counts(&self) -> [u32; 2] {
        [self.base.count / 3, self.interior.count / 3]
    }
    pub unsafe fn street_view(
        &mut self,
        cam: &Camera,
        city: &City,
        draws: &Draws,
        walk: &Walk,
        strength: f32,
    ) -> Result<(), String> {
        self.scene(cam, city, draws, walk, false, strength)
    }

    unsafe fn scene(
        &mut self,
        cam: &Camera,
        city: &City,
        draws: &Draws,
        walk: &Walk,
        mirror: bool,
        strength: f32,
    ) -> Result<(), String> {
        let ctx = g::vita2d_get_context();
        let (w, h) = if mirror { (160., 92.) } else { (480., 272.) };
        g::sceGxmSetViewport(ctx, w, w, h, -h, 0.5, 0.5);
        g::sceGxmSetCullMode(ctx, g::SceGxmCullMode_SCE_GXM_CULL_NONE);
        g::sceGxmSetFrontDepthFunc(ctx, g::SceGxmDepthFunc_SCE_GXM_DEPTH_FUNC_ALWAYS);
        g::sceGxmSetFrontDepthWriteEnable(ctx, g::SceGxmDepthWriteMode_SCE_GXM_DEPTH_WRITE_ENABLED);
        let sun = Sun::new(walk);
        let highlight = sun.highlight(cam);
        self.sky.bind(ctx, !mirror);
        g::sceGxmSetFragmentTexture(ctx, self.sky.sampler, &self.textures[MATERIALS].gxm);
        self.sky.draw(
            ctx,
            &cam.matrix(cam.eye, 1.),
            &self.dome,
            self.dome_count,
            &sun.sky,
            None,
            &highlight,
            [0.; 4],
        )?;
        g::sceGxmSetFrontDepthFunc(ctx, g::SceGxmDepthFunc_SCE_GXM_DEPTH_FUNC_LESS_EQUAL);
        if !mirror {
            let ground = &self.wet;
            ground.bind(ctx, !mirror);
            let mirror_tex = if strength > 0. {
                &self.reflection.texture
            } else {
                &self.textures[0].gxm
            };
            g::sceGxmSetFragmentTexture(ctx, self.mirror_unit, mirror_tex);
            g::sceGxmSetFragmentTexture(ctx, self.pool_unit, &self.weather.atlas.texture);
            g::sceGxmSetFragmentTexture(ctx, ground.sampler, &self.ground_tex.gxm);
            let height = Some([cam.eye[2] - GROUND[2], GRID_UNIT, 0.52, strength]);
            ground.draw(
                ctx,
                &cam.matrix(GROUND, GRID_UNIT),
                &self.base.mesh,
                self.base.count,
                &sun.street,
                height,
                &highlight,
                self.weather.mapping(GROUND, GRID_UNIT),
            )?;
        }
        self.street.bind(ctx, !mirror);
        let mut program = &self.street;
        // Interior faces are behind the detailed masonry. They receive
        // sky irradiance and haze but no reflections or moving lights.
        g::sceGxmSetFragmentTexture(ctx, self.street.sampler, &self.textures[0].gxm);
        self.street.draw(
            ctx,
            &cam.matrix(GROUND, GRID_UNIT),
            &self.interior.mesh,
            self.interior.count,
            &sun.street,
            None,
            &highlight,
            [0.; 4],
        )?;
        let mut material = 0;
        for &(id, n) in &draws.ranges {
            let b = &city.batches[city.indices[id].batch];
            if material != b.material {
                material = b.material;
                if !mirror && material >= WET && !ptr::eq(program, &self.wet) {
                    program = &self.wet;
                    program.bind(ctx, !mirror);
                    let mirror_tex = if strength > 0. {
                        &self.reflection.texture
                    } else {
                        &self.textures[0].gxm
                    };
                    g::sceGxmSetFragmentTexture(ctx, self.mirror_unit, mirror_tex);
                    g::sceGxmSetFragmentTexture(ctx, self.pool_unit, &self.weather.atlas.texture);
                }
                g::sceGxmSetFragmentTexture(ctx, program.sampler, &self.textures[material].gxm);
            }
            let height = (!mirror && material >= WET).then_some([
                cam.eye[2] - b.origin[2],
                b.unit,
                1.,
                strength,
            ]);
            program.draw(
                ctx,
                &cam.matrix(b.origin, b.unit),
                &self.geometry[id],
                n,
                &sun.street,
                height,
                &highlight,
                self.weather.mapping(b.origin, b.unit),
            )?;
        }
        self.people.draw(cam, walk, mirror, &sun, &self.rigid)?;
        self.rigid.vehicles(cam, walk, mirror, &self.field, &sun)?;
        if !mirror {
            self.weather.air(cam, walk, &self.field, &sun)?;
        }
        g::sceGxmSetFrontDepthFunc(ctx, g::SceGxmDepthFunc_SCE_GXM_DEPTH_FUNC_ALWAYS);
        g::sceGxmSetFrontDepthWriteEnable(
            ctx,
            g::SceGxmDepthWriteMode_SCE_GXM_DEPTH_WRITE_DISABLED,
        );
        Ok(())
    }
}
