use super::{error, NativeTexError};
use serde::Deserialize;
use serde_json::{json, value::RawValue, Map, Value};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::ops::Range;
use std::path::{Path, PathBuf};

// An ordinary event remains a single IPC message. Long manuscripts can send
// hundreds of pages on one protocol line. Keep only byte ranges in memory
// between the receipt of that line and the renderer's acknowledgement.
pub(super) const MAX_LAYOUT: usize = 256 * 1024 * 1024;
const MAX_PENDING: usize = 512 * 1024 * 1024;
const PART: usize = 512 * 1024;

#[derive(Deserialize)]
struct Layout<'a> {
    event: &'a str,
    #[serde(borrow)]
    pages_changed: Vec<&'a RawValue>,
    #[serde(flatten)]
    header: Map<String, Value>,
}

#[derive(Deserialize)]
struct PageFonts {
    dl: Fonts,
}
#[derive(Deserialize)]
struct Fonts {
    #[serde(default)]
    fonts: Value,
}

struct Packet {
    file: File,
    path: PathBuf,
    groups: Vec<Range<usize>>,
    size: usize,
}

#[derive(Default)]
pub(super) struct LayoutPackets {
    packets: HashMap<u64, Packet>,
    bytes: usize,
}

fn io_error(e: std::io::Error) -> NativeTexError {
    error("engine_io", format!("Cannot stage native layout pages: {e}"))
}

impl LayoutPackets {
    pub(super) fn stage(&mut self, root: &Path, id: u64, raw: &[u8], resources: &mut Vec<Value>)
        -> Result<(Value, usize), NativeTexError> {
        let layout: Layout<'_> = serde_json::from_slice(raw)
            .map_err(|_| error("protocol_limit", "Only layout packets can exceed the ordinary rtex message limit."))?;
        if layout.event != "LayoutUpdate" || layout.pages_changed.is_empty() || self.packets.contains_key(&id)
            || self.bytes.saturating_add(raw.len()) > MAX_PENDING {
            return Err(error("protocol_limit", "Native layout exceeds the pending page packet limit."));
        }
        let mut groups = Vec::<Range<usize>>::new();
        for page in layout.pages_changed {
            let bytes = page.get().as_bytes();
            let start = bytes.as_ptr() as usize - raw.as_ptr() as usize;
            let end = start + bytes.len();
            if let Some(group) = groups.last_mut().filter(|group| end - group.start <= PART) {
                group.end = end;
            } else {
                groups.push(start..end);
            }
            let page: PageFonts = serde_json::from_slice(bytes)
                .map_err(|_| error("protocol", "Invalid native layout page."))?;
            resources.push(json!({"fonts":page.dl.fonts}));
        }
        let mut message = Value::Object(layout.header);
        message["event"] = json!("LayoutUpdate");
        message["pages_changed"] = json!([]);
        message["lineaePageGroups"] = json!(groups.iter().map(|range| range.len()).collect::<Vec<_>>());
        // Retain command replies, placements and version metadata under the
        // same bound as a normal event. Never expose the backing file path.
        let header_size = serde_json::to_vec(&message).map_err(|_| error("protocol", "Invalid native layout metadata."))?.len();
        if header_size > super::LINE_LIMIT {
            return Err(error("protocol_limit", "Native layout metadata exceeds the message limit."));
        }
        std::fs::create_dir_all(root).map_err(io_error)?;
        let path = root.join(format!("lineae-layout-{id}.json"));
        let mut file = File::options().create_new(true).read(true).write(true).open(&path).map_err(io_error)?;
        if let Err(problem) = file.write_all(raw) {
            drop(file);
            let _ = std::fs::remove_file(&path);
            return Err(io_error(problem));
        }
        self.bytes += raw.len();
        self.packets.insert(id, Packet {file, path, groups, size:raw.len()});
        Ok((message, header_size))
    }

    pub(super) fn read(&mut self, id: u64, group: usize, offset: usize) -> Result<Vec<u8>, NativeTexError> {
        let packet = self.packets.get_mut(&id).ok_or_else(|| error("layout_expired", "Native layout packet expired."))?;
        let range = packet.groups.get(group).filter(|range| offset < range.len())
            .ok_or_else(|| error("protocol", "Invalid native layout group or offset."))?;
        let mut data = vec![0; PART.min(range.len() - offset)];
        packet.file.seek(SeekFrom::Start((range.start + offset) as u64)).map_err(io_error)?;
        packet.file.read_exact(&mut data).map_err(io_error)?;
        Ok(data)
    }

    pub(super) fn release(&mut self, id: u64) {
        if let Some(packet) = self.packets.remove(&id) {
            self.bytes -= packet.size;
            drop(packet.file);
            let _ = std::fs::remove_file(packet.path);
        }
    }

    // Semantic observations consume the same protocol inside Rust. Decode
    // one group at a time there too, without forwarding it through the UI.
    pub(super) fn take_pages(&mut self, id: u64, mut visit: impl FnMut(Value) -> Result<(), NativeTexError>)
        -> Result<(), NativeTexError> {
        let result = (|| {
            let packet = self.packets.get_mut(&id).ok_or_else(|| error("layout_expired", "Native layout packet expired."))?;
            for range in &packet.groups {
                let mut data = Vec::with_capacity(range.len() + 2);
                data.push(b'[');
                packet.file.seek(SeekFrom::Start(range.start as u64)).map_err(io_error)?;
                Read::by_ref(&mut packet.file).take(range.len() as u64).read_to_end(&mut data).map_err(io_error)?;
                data.push(b']');
                let pages: Vec<Value> = serde_json::from_slice(&data).map_err(|_| error("protocol", "Invalid native layout pages."))?;
                for page in pages { visit(page)?; }
            }
            Ok(())
        })();
        self.release(id);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tex_session::Session;

    #[test]
    fn oversized_layout_keeps_every_page_and_only_charges_the_header_to_bootstrap() {
        let session = Session::create("").unwrap();
        let mut packets = LayoutPackets::default();
        let group_text = "甲".repeat(super::super::LINE_LIMIT / 6 + 12);
        let pages = json!([
            {"page":1,"dl":{"fonts":{"1":{"filename":"a.otf"}},"text":group_text}},
            {"page":2,"dl":{"fonts":{},"text":group_text}}
        ]);
        let frame = json!({"event":"LayoutUpdate","pages_changed":pages,"versions":{"source_revision":9,"layout_version":3},
            "pdf_fallback":"test.pdf","placements":{"p":42}});
        let raw = serde_json::to_vec(&frame).unwrap();
        assert!(raw.len() > super::super::LINE_LIMIT);
        let mut resources = vec![];
        let (header, cost) = packets.stage(&session.root.join("build"), 17, &raw, &mut resources).unwrap();
        assert!(cost < 1024);
        assert_eq!(header["versions"], frame["versions"]);
        assert_eq!(header["placements"], frame["placements"]);
        assert_eq!(header["pdf_fallback"], frame["pdf_fallback"]);
        assert_eq!(resources[0]["fonts"]["1"]["filename"], "a.otf");
        for (group, size) in header["lineaePageGroups"].as_array().unwrap().iter().enumerate() {
            let mut data = Vec::new();
            while data.len() < size.as_u64().unwrap() as usize {
                let chunk = packets.read(17, group, data.len()).unwrap();
                assert!(!chunk.is_empty() && chunk.len() <= PART);
                data.extend(chunk);
            }
            assert_eq!(serde_json::from_slice::<Value>(&data).unwrap(), pages[group]);
        }
        assert!(packets.read(18, 0, 0).is_err());
        assert!(packets.read(17, 2, 0).is_err());
        let mut observed = vec![];
        packets.take_pages(17, |page| { observed.push(page); Ok(()) }).unwrap();
        assert_eq!(Value::Array(observed), pages);
        assert!(packets.read(17, 0, 0).is_err());
        assert!(!session.root.join("build/lineae-layout-17.json").exists());
    }
}
