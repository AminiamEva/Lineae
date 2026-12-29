//! Decode one XDV v7 shipout from a live XeTeX process, before its POST exists.
//! Operands can contain any byte, including BOP and EOP. Follow the lengths
//! of native-text instructions and reject everything outside that subset.
use super::{error, NativeTexError};
use std::collections::{BTreeMap, BTreeSet};

const BOP_LEN: usize = 45;
const MAX_PAGE: usize = 1024 * 1024;
const MAX_FONTS: usize = 64;

fn unsupported() -> NativeTexError {
    error("xe_full_layout", "This page requires the full XeLaTeX pass.")
}

struct Input<'a>(&'a [u8]);

impl<'a> Input<'a> {
    fn take(&mut self, len: usize) -> Result<&'a [u8], NativeTexError> {
        let bytes = self.0.get(..len).ok_or_else(unsupported)?;
        self.0 = &self.0[len..];
        Ok(bytes)
    }

    fn number(&mut self, len: usize) -> Result<u32, NativeTexError> {
        Ok(self.take(len)?.iter().fold(0, |n, &b| (n << 8) | u32::from(b)))
    }
}

#[derive(Default)]
pub(super) struct Decoder {
    // The process defines a font only on its first use, possibly many edits ago.
    definitions: BTreeMap<u32, Vec<u8>>,
}

#[derive(Default)]
struct Page<'a> {
    local: BTreeMap<u32, &'a [u8]>,
    inherited: BTreeSet<u32>,
    drawn: BTreeSet<u32>,
}

impl Decoder {
    fn scan<'a>(&self, bytes: &'a [u8]) -> Result<Page<'a>, NativeTexError> {
        let mut input = Input(bytes);
        if bytes.len() > MAX_PAGE || input.take(BOP_LEN)?[0] != 139 {
            return Err(unsupported());
        }
        let mut page = Page::default();
        let mut depth = 0u16;
        let mut selected = None;
        loop {
            let before = input.0;
            let op = input.number(1)?;
            match op {
                138 | 147 | 152 | 161 | 166 => {}
                140 if depth == 0 && input.0.is_empty() => return Ok(page),
                141 if depth < 1024 => depth += 1,
                142 => depth = depth.checked_sub(1).ok_or_else(unsupported)?,
                // Movement operands for right, w, x, down, y and z.
                143..=146 => { input.take((op - 142) as usize)?; }
                148..=151 => { input.take((op - 147) as usize)?; }
                153..=156 => { input.take((op - 152) as usize)?; }
                157..=160 => { input.take((op - 156) as usize)?; }
                162..=165 => { input.take((op - 161) as usize)?; }
                167..=170 => { input.take((op - 166) as usize)?; }
                171..=238 => {
                    let id = if op < 235 { op - 171 } else { input.number((op - 234) as usize)? };
                    if !page.local.contains_key(&id) {
                        if !self.definitions.contains_key(&id) { return Err(unsupported()); }
                        page.inherited.insert(id);
                    }
                    selected = Some(id);
                }
                239..=242 => {
                    let len = input.number((op - 238) as usize)?;
                    let special = input.take(len as usize)?;
                    if !special.starts_with(b"pdf:pagesize ") &&
                       !(special.starts_with(b"pdf:content /Lnx") && special.ends_with(b" BMC EMC")) {
                        return Err(unsupported());
                    }
                }
                252 => {
                    // Native font: number, scaled size, flags, path and face.
                    // Only unmodified face zero is supported by this renderer.
                    let id = input.number(4)?;
                    let size = input.number(4)? as i32;
                    if size <= 0 || input.number(2)? != 0 { return Err(unsupported()); }
                    let len = input.number(1)?;
                    let name = input.take(len as usize)?;
                    if name.is_empty() || name.contains(&0) || std::str::from_utf8(name).is_err() ||
                       input.number(4)? != 0 {
                        return Err(unsupported());
                    }
                    let def = &before[..before.len() - input.0.len()];
                    if self.definitions.len() + page.local.len() >= MAX_FONTS ||
                       self.definitions.contains_key(&id) || page.local.insert(id, def).is_some() {
                        return Err(unsupported());
                    }
                }
                // Glyphs without ActualText (253) cannot identify editable text.
                254 => {
                    page.drawn.insert(selected.ok_or_else(unsupported)?);
                    // A ligature can have more UTF-16 code units than glyphs.
                    let units = input.number(2)?;
                    let text = input.take(units as usize * 2)?;
                    let utf16 = text.chunks_exact(2).map(|p| u16::from_be_bytes([p[0], p[1]]));
                    if units == 0 || char::decode_utf16(utf16).any(|c| c.is_err()) { return Err(unsupported()); }
                    let advance = input.number(4)? as i32;
                    let glyphs = input.number(2)?;
                    if advance <= 0 || glyphs == 0 { return Err(unsupported()); }
                    input.take(glyphs as usize * 10)?; // positions then glyph IDs
                }
                _ => return Err(unsupported()),
            }
        }
    }

    pub(super) fn page(&mut self, bytes: &[u8]) -> Result<Vec<u8>, NativeTexError> {
        let page = self.scan(bytes)?;
        let size = bytes.len() + page.inherited.iter().map(|id| self.definitions[id].len()).sum::<usize>();
        if size > MAX_PAGE { return Err(unsupported()); }
        let mut output = Vec::with_capacity(size);
        output.extend_from_slice(&bytes[..BOP_LEN - 4]);
        output.extend_from_slice(&(-1i32).to_be_bytes());
        for id in &page.inherited {
            output.extend_from_slice(&self.definitions[id]);
        }
        output.extend_from_slice(&bytes[BOP_LEN..]);
        // Do not let a partial or rejected shipout teach us font definitions.
        for (id, def) in page.local {
            self.definitions.insert(id, def.to_vec());
        }
        Ok(output)
    }
}

// Inspect only a validated, independent single page. The caller owns file
// permissions and checks the paths against its renderer-specific allowlist.
pub(super) fn fonts(bytes: &[u8]) -> Result<Vec<String>, NativeTexError> {
    let page = Decoder::default().scan(bytes)?;
    page.drawn.iter().map(|id| {
        let def = page.local[id];
        let path = &def[12..12 + usize::from(def[11])];
        std::str::from_utf8(path).map(str::to_owned).map_err(|_| unsupported())
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn packet(body: &[u8]) -> Vec<u8> {
        let mut page = vec![0; BOP_LEN];
        page[0] = 139;
        page[4] = 1;
        page[41..45].copy_from_slice(&(-1i32).to_be_bytes());
        page.extend_from_slice(body);
        page.push(140);
        page
    }

    // Native font 46. Recreate the default page-number run's
    // metrics with a test path. The UTF-16 and glyph arrays are independent.
    fn definition() -> Vec<u8> {
        let name = b"/fonts/lmroman10-regular.otf";
        let mut bytes = vec![252, 0, 0, 0, 46, 0, 10, 138, 20, 0, 0, name.len() as u8];
        bytes.extend_from_slice(name);
        bytes.extend_from_slice(&[0; 4]);
        bytes
    }

    const FOOTER: &[u8] = &[
        217, 254, 0, 1, 0, 49, 0, 5, 69, 10, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 82,
    ];

    #[test]
    fn resident_pages_retain_their_own_fonts_and_reset_back_links() {
        let mut decoder = Decoder::default();
        let mut bytes = definition();
        bytes.extend_from_slice(FOOTER);
        let first = packet(&bytes);
        assert_eq!(decoder.page(&first).unwrap(), first);
        let mut reused = packet(FOOTER);
        reused[41..45].copy_from_slice(&445i32.to_be_bytes());
        let standalone = decoder.page(&reused).unwrap();
        assert_eq!(standalone, first);
        assert_eq!(fonts(&standalone).unwrap(), vec!["/fonts/lmroman10-regular.otf"]);
        assert!(fonts(&reused).is_err());
        assert!(decoder.page(&first).is_err());
        assert_eq!(decoder.page(&packet(&[])).unwrap(), packet(&[]));
    }

    #[test]
    fn native_operands_are_not_instructions() {
        let mut body = definition();
        // Special, push, right, long font selection and UTF-16 "ffi" -> one glyph.
        let mark = b"pdf:content /LnxStart BMC EMC";
        body.extend_from_slice(&[239, mark.len() as u8]);
        body.extend_from_slice(mark);
        body.extend_from_slice(&[141, 145, 139, 140, 252, 236, 0, 46, 254, 0, 3, 0, 102, 0, 102, 0, 105]);
        body.extend_from_slice(&[0, 5, 69, 10, 0, 1, 0, 0, 0, 140, 0, 0, 0, 139, 0, 123, 142]);
        let input = packet(&body);
        let mut decoder = Decoder::default();
        for end in 0..input.len() {
            assert!(decoder.page(&input[..end]).is_err(), "accepted prefix {end}");
        }
        assert_eq!(decoder.page(&input).unwrap(), input);
    }

    #[test]
    fn chinese_uses_a_second_font_and_only_drawn_paths_are_returned() {
        let name = b"C:/Windows/Fonts/simsun.ttc";
        let mut body = definition();
        body.extend_from_slice(&[252, 0, 0, 0, 55, 0, 10, 138, 20, 0, 0, name.len() as u8]);
        body.extend_from_slice(name);
        body.extend_from_slice(&[0; 4]);
        // U+4E2D from a native Song run, glyph 1117.
        let mut run = vec![226, 254, 0, 1, 78, 45, 0, 10, 138, 20, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 4, 93];
        body.extend_from_slice(&run);
        let mut decoder = Decoder::default();
        let first = decoder.page(&packet(&body)).unwrap();
        assert_eq!(fonts(&first).unwrap(), vec!["C:/Windows/Fonts/simsun.ttc"]);
        let second = decoder.page(&packet(&run)).unwrap();
        assert_eq!(second, packet(&body[definition().len()..]));
        run[4] = 0xD8; // lone high surrogate
        assert!(decoder.page(&packet(&run)).is_err());
    }

    #[test]
    fn rejects_bad_boundaries_and_unsupported_ink() {
        let mut decoder = Decoder::default();
        let invalid: &[&[u8]] = &[&[142], &[141], &[242, 255, 255, 255, 255], &[255], &[243], &[139], &[217], &[253]];
        for body in invalid {
            assert!(decoder.page(&packet(body)).is_err());
        }
        let mut first = packet(&definition());
        first.extend_from_slice(&packet(FOOTER));
        assert!(decoder.page(&first).is_err());
        assert!(decoder.page(&packet(FOOTER)).is_err());
        assert!(decoder.page(&vec![139; MAX_PAGE + 1]).is_err());
    }
}
