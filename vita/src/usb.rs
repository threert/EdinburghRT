//! Development-only integration with the unmodified Pocket Devkit host.
use crate::walk::{Pad, Walk};
use crate::{
    dev,
    dev_protocol::{self, Op},
    devmenu::Action,
};
use serde::Deserialize;
use serde_json::json;
#[cfg(feature = "compiler")]
use std::ptr;

pub const APP: &str = "EdinburghRT";

#[cfg(feature = "compiler")]
#[repr(C)]
struct Proxy {
    op: u32,
    path: *const u8,
    path_len: u32,
    write: *const u8,
    len: u32,
    read: *mut u8,
    cap: u32,
    dest: *const u8,
    dest_len: u32,
    timeout_ms: u32,
}

// Export the exact device-compiled programs for the driver-free VPK.
#[cfg(feature = "compiler")]
pub fn save_shader(name: &str, bytes: &[u8]) -> Result<(), String> {
    extern "C" {
        fn pocketUsbProxyExchange(call: *const Proxy, actual: *mut u32) -> i32;
    }
    let path = format!("edinburgh/{}-{name}.gxp", dev::NATIVE_BUILD);
    let call = Proxy {
        op: 2,
        path: path.as_ptr(),
        path_len: path.len() as u32,
        write: bytes.as_ptr(),
        len: bytes.len() as u32,
        read: ptr::null_mut(),
        cap: 0,
        dest: ptr::null(),
        dest_len: 0,
        timeout_ms: 1500,
    };
    let mut actual = 0;
    let rc = unsafe { pocketUsbProxyExchange(&call, &mut actual) };
    if rc < 0 {
        return Err(format!("Shader export {name}: {rc:08x}"));
    }
    Ok(())
}

#[derive(Deserialize)]
struct Segment(f32, u32, [f32; 4]);

#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Control {
    view: usize,
    stop: u32,
    pub budget: Option<u32>,
    nursery: Option<u32>,
    pub detail: Option<f32>,
    buttons: u32,
    axes: [f32; 4],
    seconds: f32,
    repeat: u32,
    // The whole route is loaded once. Leave display timing and the detail
    // controller running across every weather change and camera cut.
    sequence: Vec<Segment>,
    #[serde(skip)]
    pub step: usize,
    #[serde(skip)]
    into_step: f32,
    /// Follow a real pedestrian at a repeatable camera distance for mesh QA.
    portrait: usize,
    /// Frame a title-screen photograph without the LiveArea gate covering the player.
    side: f32,
    range: f32,
    orbit: f32,
    #[serde(skip)]
    idle: f32,
    #[serde(skip)]
    pub elapsed: f32,
    record: usize,
    pub after: f32,
    #[serde(skip)]
    pub clip: Option<crate::record::Clip>,
    pub tag: String,
    pub help: bool,
}

impl Control {
    pub fn input(&mut self, dt: f32, pad: Pad, tour: f32) -> Pad {
        self.elapsed += dt;
        if !self.sequence.is_empty() {
            self.into_step += dt;
            while let Some(&Segment(duration, buttons, axes)) = self.sequence.get(self.step) {
                if self.into_step < duration {
                    return Pad { axes, buttons };
                }
                self.into_step -= duration;
                self.step += 1;
            }
            return pad;
        }
        if self.repeat > 0 && self.elapsed > self.seconds {
            self.idle = if tour < 0. { self.idle + dt } else { 0. };
            if self.idle >= 1.15 {
                self.idle = 0.;
                self.repeat -= 1;
                // Same rising edge as the physical Cross button.
                return Pad {
                    buttons: 16384,
                    axes: [0.; 4],
                };
            }
        }
        if self.elapsed <= self.seconds {
            Pad {
                axes: self.axes,
                buttons: self.buttons,
            }
        } else {
            pad
        }
    }

    pub fn review(&self, w: &mut Walk) {
        if self.side != 0. {
            let (y, x) = w.pose.yaw.sin_cos();
            w.pose.eye[0] += self.side * y;
            w.pose.eye[1] -= self.side * x;
        }
        if self.portrait == 0 || w.classic {
            return;
        }
        let i = self.portrait - 1;
        let k = 48 + 6 * i;
        let s = &w.state[k..];
        let d = if self.range > 0. { self.range } else { 1.05 };
        let scale = 1. + 0.036 * (i as f32 * 13.64).sin();
        let yaw = s[3] + self.orbit;
        let (y, x) = yaw.sin_cos();
        w.pose.eye = [s[0] + d * x, s[1] + d * y, s[2] + 1.59 * scale];
        w.pose.yaw = yaw + std::f32::consts::PI;
        w.pose.pitch = -0.052;
        w.pose.fov = 37.;
    }

    fn parse(path: &str) -> Result<Self, String> {
        let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
        let c: Control = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        if c.view > 12
            || c.stop > 9
            || (c.stop > 0 && c.view > 0)
            || c.portrait > 16
            || c.side.abs() > 2.5
            || (c.side != 0. && c.portrait != 0)
            || !(0.0..=40.).contains(&c.range)
            || c.orbit.abs() > 6.3
            || c.sequence.len() > 400
            // Capture and playback can run together. A recorded sequence
            // has a live clip and is always excluded by timing.py.
            || (!c.sequence.is_empty() && (c.repeat > 0 || c.buttons != 0))
            || c.sequence.iter().any(|Segment(t, buttons, axes)| {
                !(0.1..=120.).contains(t) || *buttons > 65535 || axes.iter().any(|a| a.abs() > 1.)
            })
            || c.repeat > 32
            || !(0.0..=570.0).contains(&c.after)
            || c.record > crate::record::MAX
            || c.axes.iter().any(|a| a.abs() > 1.)
            || !(0.0..=600.).contains(&c.seconds)
            || c.tag.len() > 48
            || c.nursery.is_some_and(|k| !(128..=16384).contains(&k))
            || c.budget.is_some_and(|b| !(1000..=700000).contains(&b))
            || c.detail.is_some_and(|d| !(0.05..=4.).contains(&d))
        {
            return Err("invalid test control".into());
        }
        Ok(c)
    }
}

pub fn phase(host: &mut dev::Host, name: &str) {
    host.engine["stage"] = json!(name);
    host.publish(0, APP);
}

pub unsafe fn service(
    host: &mut dev::Host,
    frame: u32,
    action: Action,
    walk: Option<&mut Walk>,
    control: &mut Control,
) -> bool {
    let Some(req) = host.poll() else {
        match action {
            Action::Capture => host.capture_from_menu(frame),
            Action::Reset => {
                let _ = dev::exec_native("app0:/eboot.bin");
            }
            Action::Reload => {
                if let Some(w) = walk {
                    if w.classic {
                        w.jump(0);
                    } else {
                        w.stop = 1;
                    }
                }
            }
            Action::None => {}
        }
        return false;
    };
    let mut reset = false;
    match req.command.op {
        Op::Status => req.finish(Ok(host.status(frame, APP))),
        Op::Menu => {
            host.menu.visible = !host.menu.visible;
            req.finish(Ok(json!({"menu":host.menu.visible})));
        }
        Op::Capture => {
            vita2d_sys::sceGxmDisplayQueueFinish();
            let _ = req.reply.try_send(host.capture(frame));
        }
        Op::Stage => {
            let path = dev_protocol::stage_path(&req.command, dev::TITLE_ID);
            if req.command.name == "edrt-grab.json" {
                let read = || -> Result<dev::Reply, String> {
                    let clip = control.clip.as_ref().ok_or("no clip")?;
                    let data = std::fs::read(&path).map_err(|e| e.to_string())?;
                    let group = serde_json::from_slice(&data).map_err(|e| e.to_string())?;
                    clip.read(group)
                };
                match read() {
                    Ok(reply) => {
                        let _ = req.reply.try_send(reply);
                    }
                    Err(e) => req.finish(Err(e)),
                }
                return false;
            }
            if req.command.name == "edrt-test.json" {
                if let Some(w) = walk {
                    match Control::parse(&path) {
                        Ok(c) => {
                            *control = c;
                            crate::controller::set_nursery(control.nursery);
                            if control.record != 0 {
                                match crate::record::Clip::new(control.record) {
                                    Ok(clip) => control.clip = Some(clip),
                                    Err(error) => {
                                        req.finish(Err(error));
                                        return false;
                                    }
                                }
                            }
                            if control.view != 0 {
                                w.reset_edges();
                                w.classic = true;
                                w.collision = false;
                                w.jump(control.view - 1);
                            }
                            if control.stop > 0 {
                                w.classic = false;
                                w.stop = control.stop;
                                w.reset_edges();
                            }
                            w.help = control.help;
                            reset = true;
                        }
                        Err(error) => {
                            req.finish(Err(error));
                            return false;
                        }
                    }
                }
            }
            req.finish(Ok(json!({"path":path,"frame":frame})));
        }
        Op::Native | Op::Reset => {
            let result = dev::exec_native(req.native_path.as_deref().unwrap_or("app0:/eboot.bin"));
            req.finish(result.map(|_| json!({})));
        }
        Op::Reload => {
            if let Some(w) = walk {
                if w.classic {
                    w.jump(0);
                } else {
                    w.stop = 1;
                }
            }
            *control = Control::default();
            reset = true;
            req.finish(Ok(json!({"frame":frame,"nativeBuild":dev::NATIVE_BUILD})));
        }
        Op::Push => req.finish(Err("EdinburghRT accepts native updates".into())),
    }
    reset
}
