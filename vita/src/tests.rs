use super::{city::*, data::asset, walk::*};
#[test]
fn ordered_mesh_ranges_and_all_twelve_cameras() {
    let mut w = Walk::load().unwrap();
    let c = City::load().unwrap();
    assert!(c.total > 3_000_000 && c.total <= 3_950_000);
    let hot = c.hot_parts();
    assert!(hot[0] != hot[1] && hot.iter().all(|&p| p < c.parts));
    for i in 0..c.parts {
        let data = asset(&c.part_name(i)).unwrap();
        c.verify(i, &data).unwrap();
        for b in c.batches.iter().filter(|b| b.part == i) {
            assert!(b.offset + b.vertices * 16 <= data.len());
        }
        assert!(c.verify(i, &[]).is_err());
    }
    let mut draws = Draws::default();
    for i in 0..12 {
        w.jump(i);
        let cam = Camera::new(w.pose);
        c.select(&cam, &mut draws, WALK_BUDGET, DETAIL);
        let mut reflected = Draws::default();
        let mirror = cam.mirror(w.plane());
        c.reflections(&mirror, &mut reflected, MIRROR_BUDGET, draws.cell);
        assert!(reflected.triangles <= MIRROR_BUDGET);
        assert!(reflected
            .ranges
            .iter()
            .all(|&(id, _)| c.batches[c.indices[id].batch].material < WET));
        if let Some(&[x, y, yaw, pitch]) = SPAWNS.get(i) {
            assert!(w.walkable(x, y));
            assert_eq!(
                [w.pose.eye[0], w.pose.eye[1], w.pose.yaw, w.pose.pitch],
                [x, y, yaw, pitch]
            );
            assert_eq!(w.pose.fov, 66.);
        }
        for &(id, n) in &draws.ranges {
            let b = &c.batches[c.indices[id].batch];
            assert_eq!(n % 3, 0);
            assert!(cam.matrix(b.origin, b.unit).iter().all(|x| x.is_finite()));
        }
        println!(
            "view {:2} {:?} eye {:?} tri {} of {}, shift {} draws {}",
            i + 1,
            draws.cell,
            w.pose.eye,
            draws.triangles,
            draws.potential,
            draws.shift,
            draws.ranges.len()
        );
        assert!((1..=WALK_BUDGET).contains(&draws.triangles));
    }
}
#[test]
fn sprint_obstacles_flight_and_reset() {
    let mut w = Walk::load().unwrap();
    for collision in [false, true] {
        w.jump(4);
        let start = w.pose.eye;
        w.collision = collision;
        for _ in 0..15 {
            w.step(
                Pad {
                    axes: [0., 1., 0., 0.],
                    buttons: R,
                },
                1. / 30.,
            );
        }
        let d = (w.pose.eye[0] - start[0]).hypot(w.pose.eye[1] - start[1]);
        if collision {
            assert!(d < 1.2);
        } else {
            assert!((d - 3.1).abs() < 0.0001);
        }
    }
    w.jump(0);
    let start = w.pose.eye[2];
    w.step(
        Pad {
            buttons: TRIANGLE,
            ..Pad::default()
        },
        1. / 30.,
    );
    for _ in 0..10 {
        w.step(
            Pad {
                buttons: CROSS,
                ..Pad::default()
            },
            1. / 30.,
        );
    }
    assert!(w.flying && w.pose.eye[2] > start + 1.9);
    w.step(
        Pad {
            buttons: START,
            ..Pad::default()
        },
        1. / 30.,
    );
    assert!(!w.flying && w.pose.eye[2] == start);
}

#[test]
fn pad_filter_and_view_buttons_are_edge_triggered() {
    let idle = Pad::read(0, [130, 112, 123, 141]);
    assert_eq!(idle.axes, [0.; 4]);
    assert_eq!(Pad::read(R, [0, 255, 255, 0]).axes, [-1., 1., 1., -1.]);
    let mut w = Walk::load().unwrap();
    let mut press = |button| {
        w.step(idle, 1. / 30.);
        let pad = Pad {
            buttons: button,
            ..idle
        };
        w.step(pad, 1. / 30.);
        w.step(pad, 1. / 30.);
        (w.view, w.flying, w.help)
    };
    assert_eq!(press(LEFT), (6, false, false));
    assert_eq!(press(RIGHT), (0, false, false));
    assert_eq!(press(UP), (7, true, false));
    assert_eq!(press(DOWN), (11, true, false));
    assert_eq!(press(SELECT), (11, true, true));
    assert_eq!(press(SELECT), (11, true, false));
    assert_eq!(press(RIGHT), (0, false, false));
}

#[test]
fn street_plane_keeps_reflected_pixels_aligned() {
    let pose = Pose {
        eye: [-32., 312., 89.],
        yaw: 0.74,
        pitch: -0.21,
        fov: 66.,
    };
    let main = Camera::new(pose);
    let mirror = main.mirror([0.023, -0.014, 87.3]);
    for [x, y] in [[-30., 316.], [-12., 320.], [-22., 352.]] {
        let origin = [x, y, 87.3 + (x + 32.) * 0.023 - (y - 312.) * 0.014];
        let a = main.matrix(origin, 1.);
        let b = mirror.matrix(origin, 1.);
        for i in [3, 7, 11, 15] {
            assert!((a[i] - b[i]).abs() < 0.0001);
        }
    }
}

#[test]
fn flight_and_off_grid_fallback_stay_within_budget() {
    let city = City::load().unwrap();
    let mut draws = Draws::default();
    for (eye, air) in [([0., 328., 116.], true), ([175., 328., 90.], false)] {
        let mut minimum = AIR_BUDGET;
        for heading in 0..16 {
            let camera = Camera::new(Pose {
                eye,
                yaw: heading as f32 * std::f32::consts::FRAC_PI_8,
                pitch: -0.28,
                fov: 66.,
            });
            city.select(&camera, &mut draws, AIR_BUDGET, DETAIL);
            assert_eq!(draws.air.is_some(), air);
            assert!(draws.triangles <= draws.budget && draws.budget <= AIR_BUDGET);
            minimum = minimum.min(draws.budget);
            assert_eq!(
                draws.ranges.iter().map(|r| r.1 / 3).sum::<u32>(),
                draws.triangles
            );
        }
        assert_eq!(minimum < AIR_BUDGET, !air);
    }
}

#[test]
fn rejects_bad_binary_values() {
    use crate::data::Reader;
    assert!(Reader(&[0, 0]).word().is_err());
    assert!(Reader(&f32::INFINITY.to_le_bytes()).scalar().is_err());
    assert!(Reader(b"ECT2").version(b"ECT1").is_err());
    assert!(Reader(b"pad").finish().is_err());
}

#[test]
fn walking_sun_probes_and_switches_are_independent() {
    use crate::lighting::{Field, Sun};
    let field = Field::load().unwrap();
    let mut walk = Walk::load().unwrap();
    walk.classic = false;
    walk.state[16] = 11.;
    walk.state[29] = 0.64;
    let day = Sun::new(&walk);
    walk.state[16] = 23.;
    walk.state[29] = -0.3;
    let dark = Sun::new(&walk);
    assert!(day.night < 0.01 && day.street[4] > 0.4);
    assert!(dark.night > 0.99 && dark.street[4] == 0.);
    assert_eq!(dark.power, [0., 0.]);
    walk.state[21] = 1.;
    let solo = Sun::new(&walk);
    assert_eq!(solo.power, [1., 0.]);
    walk.state[20] = 1.;
    let lit = Sun::new(&walk);
    assert_eq!(lit.power, [1., 1.]);
    let mut local = 0;
    let mut street = 0;
    for lamp in &field.lamps {
        let p = lamp.at;
        let base = field.illuminate(p, &dark);
        let a = field.illuminate(p, &solo);
        let b = field.illuminate(p, &lit);
        local += usize::from(a.fill[0] > base.fill[0] + 0.01);
        street += usize::from(b.fill[0] > a.fill[0] + 0.01);
        for value in b.fill.into_iter().chain(b.key) {
            assert!(value.is_finite() && value >= 0.);
        }
    }
    assert!(
        local >= 1 && street >= 10,
        "active lamp pools {local}, {street}"
    );
    for pos in [
        [-1000., -1000., 0.],
        [2000., 470., 90.],
        [-45.26, 352.3, 83.18],
    ] {
        assert!(field.at(pos).iter().all(|c| (0.0..=1.0).contains(c)));
        assert!(field.ground(pos[0], pos[1]).0.is_finite());
    }
}

#[test]
fn a_hidden_lamp_can_light_a_wall_without_creating_a_new_key() {
    use crate::lighting::{Field, Sun};
    let field = Field::load().unwrap();
    let mut walk = Walk::load().unwrap();
    walk.classic = false;
    walk.state[16] = 21.;
    walk.state[29] = -0.2;
    let off = Sun::new(&walk);
    walk.state[21] = 1.;
    let on = Sun::new(&walk);
    let mut indirect_only = 0;
    for x in -180..-80 {
        for y in 1160..1260 {
            let pos = [x as f32 * 0.25, y as f32 * 0.25, 85.];
            let samples = field.at(pos);
            if samples[4] < 0.005 && samples[9] > 0.005 {
                let dark = field.illuminate(pos, &off);
                let warm = field.illuminate(pos, &on);
                assert_eq!(warm.key, dark.key);
                assert!(warm.fill[0] > dark.fill[0]);
                assert!(warm.fill[0] - dark.fill[0] > warm.fill[2] - dark.fill[2]);
                indirect_only += 1;
            }
        }
    }
    assert!(indirect_only > 0);
}

#[test]
fn baked_faces_keep_their_uv_islands_through_both_walk_cycles() {
    use crate::data::Reader;
    let bytes = asset("actors").unwrap();
    let mut r = Reader(&bytes);
    r.version(b"EAC5").unwrap();
    let mut seen = [0; 4];
    for _ in 0..16 {
        let role = r.word().unwrap();
        seen[role as usize - 1] += 1;
        r.word().unwrap();
    }
    assert!(seen.iter().all(|n| *n > 0));
    let primary = r.0;
    for role in 0..5 {
        let bytes;
        let mut r = Reader(if role == 0 {
            primary
        } else {
            bytes = asset(&format!("rig{role}")).unwrap();
            &bytes
        });
        let n = r.word().unwrap() as usize;
        let near = r.word().unwrap();
        let clips = [(); 3].map(|_| r.word().unwrap());
        assert_eq!(clips, if role == 0 { [16, 24, 24] } else { [0, 14, 14] });
        assert!((10000..=65535).contains(&n) && near >= 14000 * 3);
        let mut counts = [near; 5];
        for len in &mut counts[1..] {
            *len = r.word().unwrap();
        }
        assert!(counts.windows(2).all(|c| c[0] > c[1] && c[1] % 3 == 0));
        let mut face = Vec::new();
        for (level, count) in counts.into_iter().enumerate() {
            for _ in 0..count / 3 {
                let tri = [(); 3].map(|_| r.u16().unwrap() as usize);
                assert!(tri.iter().all(|idx| *idx < n));
                if level < 2 {
                    face.push(tri);
                }
            }
        }
        let uv = r.take(n * 8).unwrap();
        let coord =
            |data: &[u8], i: usize| i16::from_le_bytes([data[i], data[i + 1]]) as f32 / 8192.;
        // Include the full border of every head in the closest view.
        // The camera can approach from any direction. Its near corners,
        // even at a 64 degree vertical FOV, are within 202 mm of the eye.
        let mut border = vec![false; n];
        for t in &face[..near as usize / 3] {
            if t.iter().any(|&i| uv[8 * i + 7] >= 179) {
                for &i in t {
                    border[i] = true;
                }
            }
        }
        let mut tested = 0;
        for _ in 0..clips.iter().sum::<u32>() {
            let frame = r.take(n * 12).unwrap();
            let _hand = r.vec3().unwrap();
            let _feet = [(); 2].map(|_| r.vec3().unwrap());
            if role == 0 {
                continue;
            }
            for (i, &head) in border.iter().enumerate() {
                if head {
                    let [x, y, z] = [0, 2, 4].map(|j| coord(frame, 12 * i + j) * 1.036);
                    assert!(x.hypot(y) + 0.202 + 0.002 < 0.53);
                    assert!(z + 0.202 + 0.002 < 2.07);
                }
            }
            for &[a, b, c] in &face {
                if coord(frame, 12 * a + 4) < 1.42 {
                    continue;
                }
                tested += 1;
                for (i, j) in [(a, b), (b, c), (c, a)] {
                    let du = (coord(uv, i * 8) - coord(uv, j * 8))
                        .hypot(coord(uv, i * 8 + 2) - coord(uv, j * 8 + 2));
                    if du < 0.07 {
                        continue;
                    }
                    let d = [0, 2, 4]
                        .map(|off| coord(frame, i * 12 + off) - coord(frame, j * 12 + off));
                    let length = d[0].hypot(d[1]).hypot(d[2]);
                    assert!(
                        du <= 4. * (length + 0.002),
                        "role {role} skin edge {length} m spans {du} UV"
                    );
                }
            }
        }
        if role != 0 {
            assert!(tested > 1000 && border.iter().filter(|&&v| v).count() > 1000);
        }
        r.finish().unwrap();
    }
}

#[test]
fn switching_views_consumes_both_buttons_until_release() {
    for last in [SELECT, TRIANGLE, 0] {
        let mut w = Walk::load().unwrap();
        w.classic = false;
        let apply = |w: &mut Walk, raw| {
            if let Some(buttons) = w.route_buttons(raw) {
                if w.classic {
                    w.step(
                        Pad {
                            buttons,
                            ..Pad::default()
                        },
                        1. / 40.,
                    );
                } else {
                    assert_eq!(buttons & (SELECT | TRIANGLE), 0);
                }
            }
        };
        for next in [true, false] {
            for b in [SELECT, SELECT | TRIANGLE, SELECT | TRIANGLE, last, 0] {
                apply(&mut w, b);
                assert!(!w.help);
            }
            assert_eq!(w.classic, next);
            assert!(!w.flying && !w.help);
        }
        assert_eq!(w.stop, 1);
        assert_eq!(w.route_buttons(TRIANGLE), Some(TRIANGLE));
    }
}

#[test]
fn only_release_of_a_single_select_toggles_the_map() {
    for classic in [false, true] {
        let mut w = Walk::load().unwrap();
        w.classic = classic;
        for next in [true, false] {
            for raw in [SELECT, SELECT, 0, 0] {
                let buttons = w.route_buttons(raw).unwrap();
                if classic {
                    w.step(
                        Pad {
                            buttons,
                            ..Pad::default()
                        },
                        1. / 40.,
                    );
                }
                assert_eq!(w.help, if raw == 0 { next } else { !next });
            }
        }
    }
}

#[test]
fn shoulder_combinations_do_not_emit_their_single_actions() {
    for last in [L, CIRCLE, 0] {
        let mut w = Walk::load().unwrap();
        w.classic = false;
        let presses = [L, L | CIRCLE, L | CIRCLE, last, 0].map(|b| w.route_buttons(b).unwrap());
        assert_eq!(presses, [0, 131072, 0, 0, 0]);
        assert_eq!(
            [L, L, 0, 0].map(|b| w.route_buttons(b).unwrap()),
            [0, 0, L, 0]
        );
        assert_eq!(
            [R, R | L, L, 0].map(|b| w.route_buttons(b).unwrap()),
            [R, R | L, 0, 0]
        );
        let reset = [R, R | START, START, 0].map(|b| w.route_buttons(b).unwrap());
        assert_eq!(reset, [R, R | 65536, 0, 0]);
        for mode in [true, false] {
            w.classic = mode;
            for b in [R, R | SELECT, SELECT, 0] {
                let buttons = w.route_buttons(b).unwrap();
                assert_eq!(buttons & SELECT, 0);
                if mode {
                    w.step(
                        Pad {
                            buttons,
                            ..Pad::default()
                        },
                        1. / 40.,
                    );
                }
            }
            assert_eq!(w.rate, mode);
            assert!(!w.help);
        }
    }
}

#[test]
fn interior_panels_and_paving_have_independent_indices() {
    use crate::data::Reader;
    let bytes = asset("ground").unwrap();
    let mut r = Reader(&bytes);
    r.version(b"EGR2").unwrap();
    let (_, paving) = r.surface().unwrap();
    assert!(paving.len() >= 60000);
    let (inside, faces) = r.surface().unwrap();
    assert_eq!(inside.len() % 64, 0);
    assert!((32..=1600).contains(&(inside.len() / 64)));
    assert_eq!(faces.len(), inside.len() / 64 * 12);
    for (id, q) in inside.chunks_exact(64).enumerate() {
        let xyz = |k: usize, j: usize| {
            let off = k * 16 + 2 * j;
            i16::from_le_bytes([q[off], q[off + 1]])
        };
        let dims = (0..3)
            .filter(|&j| (1..4).any(|k| xyz(k, j) != xyz(0, j)))
            .count();
        assert_eq!(dims, 2);
        for (i, &expected) in [0, 1, 2, 2, 3, 0].iter().enumerate() {
            let off = id * 12 + i * 2;
            let index = u16::from_le_bytes([faces[off], faces[off + 1]]);
            assert_eq!(index as usize, id * 4 + expected);
        }
        assert!(q
            .chunks_exact(16)
            .all(|v| v[6..8] == [0, 0] && v[15] == 128));
    }
    assert_eq!(r.word().unwrap(), 4096);
    assert_eq!(r.word().unwrap(), 2048);

    // Truncated or invalid local geometry must fail before GXM upload.
    let mut scratch = Vec::from([1, 0, 0, 0, 3, 0, 0, 0]);
    scratch.resize(8 + 16 + 6, 0);
    assert!(Reader(&scratch).surface().is_ok());
    assert!(Reader(&scratch[..scratch.len() - 1]).surface().is_err());
    scratch[24] = 1;
    assert!(Reader(&scratch).surface().is_err());
    scratch[4] = 0;
    assert!(Reader(&scratch).surface().is_err());
}
