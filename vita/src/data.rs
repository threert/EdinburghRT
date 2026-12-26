//! All parsing happens in cached memory. Never read indices back from uncached GPU pages.
pub struct Reader<'a>(pub &'a [u8]);

impl<'a> Reader<'a> {
    pub fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let (bytes, rest) = self.0.split_at_checked(n).ok_or("short scene file")?;
        self.0 = rest;
        Ok(bytes)
    }

    pub fn version(&mut self, expected: &[u8; 4]) -> Result<(), String> {
        if self.take(4)? != expected {
            return Err("wrong asset version".into());
        }
        Ok(())
    }

    pub fn u16(&mut self) -> Result<u16, String> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }

    pub fn word(&mut self) -> Result<u32, String> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }

    pub fn scalar(&mut self) -> Result<f32, String> {
        let n = f32::from_bits(self.word()?);
        if n.is_finite() {
            Ok(n)
        } else {
            Err("non-finite scene data".into())
        }
    }

    pub fn vec3(&mut self) -> Result<[f32; 3], String> {
        Ok([self.scalar()?, self.scalar()?, self.scalar()?])
    }

    /// Compressed street vertices and local U16 indices. Validate in
    /// cached RAM before transferring either stream to graphics memory.
    pub fn surface(&mut self) -> Result<(&'a [u8], &'a [u8]), String> {
        let vertices = self.word()? as usize;
        let count = self.word()? as usize;
        if !(1..=65535).contains(&vertices)
            || !(3..=65535 * 6).contains(&count)
            || !count.is_multiple_of(3)
        {
            return Err("bad surface dimensions".into());
        }
        let v = self.take(vertices * 16)?;
        let i = self.take(count * 2)?;
        if i.as_chunks::<2>()
            .0
            .iter()
            .any(|&p| u16::from_le_bytes(p) as usize >= vertices)
        {
            return Err("bad surface index".into());
        }
        Ok((v, i))
    }

    pub fn finish(self) -> Result<(), String> {
        if self.0.is_empty() {
            Ok(())
        } else {
            Err("asset length mismatch".into())
        }
    }
}

pub fn asset(name: &str) -> Result<Vec<u8>, String> {
    #[cfg(all(target_os = "vita", feature = "usb"))]
    let folder = "ux0:/data/pocket-runtime";
    #[cfg(all(target_os = "vita", not(feature = "usb")))]
    let folder = "app0:/assets";
    #[cfg(not(target_os = "vita"))]
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/../out/vita");
    let path = format!("{folder}/edrt-{name}.bin");
    std::fs::read(&path).map_err(|e| format!("{path}: {e}"))
}
