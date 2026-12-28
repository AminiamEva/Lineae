//! One independent, bounded XeTeX context for ordinary writing paper.
//! The full source, files and cold PDF revision stay owned by Session.
use super::*;

const BEGIN: &str = r"\begin{document}";
const END: &str = r"\end{document}";
const MARK: &str = r"H\number\ht\strutbox D\number\dp\strutbox F\number\dimexpr1em\relax W\number\linewidth\space BMC EMC}";
const EMPTY: &str = r"\leavevmode\hbox{}";

fn unsupported() -> NativeTexError {
    error("xe_full_layout", "This document requires the full XeLaTeX pass.")
}

// No project macros, files, conditionals, catcode changes or counters
// may enter the long-lived process. Inspect actual TeX, not parsed runs.
fn paper(source: &str) -> Option<(&str, &str)> {
    let (header, rest) = source.split_once(BEGIN)?;
    let body = rest.trim_end_matches([' ', '\t', '\n']).strip_suffix(END)?.trim_matches('\n');
    let mut lines = header.trim().lines().map(str::trim).filter(|s| !s.is_empty());
    match lines.next()? {
        r"\documentclass{article}" | r"\documentclass[a4paper]{article}"
        | r"\documentclass{ctexart}" | r"\documentclass[fontset=fandol]{ctexart}" => {}
        _ => return None,
    }
    if !lines.all(|l| matches!(l,
        r"\usepackage[margin=2.2cm]{geometry}" | r"\usepackage{amsmath}" |
        r"\ifdefined\directlua\PassOptionsToPackage{fontset=fandol}{ctex}\fi" |
        r"\usepackage[UTF8]{ctex}" | r"\usepackage{ctex}" | r"\usepackage{indentfirst}")) {
        return None;
    }
    Some((&source[..header.len()+BEGIN.len()], body))
}

fn bodies(body: &str) -> Option<(String, String)> {
    if body.len() > 24 * 1024 { return None; }
    let blank = body.is_empty() || body == EMPTY;
    let mut clean = String::new();
    let mut probe = String::new();
    for (id, text) in (if blank { EMPTY } else { body }).split("\n\n").enumerate() {
        // A slot is generated here, never supplied by the document. The
        // argument must be one complete paragraph without active TeX.
        if id >= 100 || text.trim() != text || text.split('\n').any(|s| s.trim().is_empty()) {
            return None;
        }
        if !blank {
            let mut rest = text;
            while !rest.is_empty() {
                if let Some(tail) = rest.strip_prefix(r"\space{}").or_else(|| rest.strip_prefix(r"\strut{}")) {
                    rest = tail;
                } else {
                    let c = rest.chars().next()?;
                    if matches!(c, '\\' | '{' | '}' | '%' | '#' | '$' | '&' | '^' | '~' | '_')
                        || c.is_control() && c != '\n' { return None; }
                    rest = &rest[c.len_utf8()..];
                }
            }
        }
        if id != 0 { clean.push('\n'); probe.push('\n'); }
        clean.push_str(&format!(r"\LineaePara{{c{id}}}{{{text}}}"));
        probe.push_str(&format!(r"\LineaePara{{p{id}}}{{\leavevmode\special{{pdf:content /Lnx{id}A{MARK}"));
        probe.push_str(if blank { r"\hbox{}" } else { text });
        probe.push_str(&format!(r"\special{{pdf:content /Lnx{id}B{MARK}"));
        probe.push('}');
    }
    Some((clean, probe))
}

pub(super) fn page(session: &Session, main: &str, source: &str) -> Result<Vec<u8>, NativeTexError> {
    if !session.xe_layout || source.len() > 32768 { return Err(unsupported()); }
    validate_source(source)?;
    let source = source.replace("\r\n", "\n");
    let (preamble, body) = paper(&source).ok_or_else(unsupported)?;
    let (clean, probe) = bodies(body).ok_or_else(unsupported)?;
    let _one = session.observation_commands.try_lock().map_err(|_| unsupported())?;
    session.check()?;
    let compatible = || {
        let snapshot = lock(&session.snapshot);
        if main != snapshot.main_file || snapshot.files.len() != 1 { return false; }
        let bytes = &snapshot.files[main];
        if bytes.len() > 32768 { return false; }
        std::str::from_utf8(bytes).is_ok_and(|s|
            paper(&s.replace("\r\n", "\n")).is_some_and(|(p, _)| p == preamble))
    };
    if !compatible() { return Err(unsupported()); }
    let page = xe_resident::typeset(session, preamble, &clean)?;
    let observed = xe_resident::typeset(session, preamble, &probe)?;
    if !compatible() { return Err(unsupported()); }
    session.check()?;
    // Only the engine's own native font definitions can authorize outlines.
    // Never resolve a path or name supplied by the browser.
    let mut resources = HashMap::new();
    for filename in xe_stream::fonts(&page)? {
        let path = Path::new(&filename);
        if !path.is_absolute() { return Err(unsupported()); }
        let name = path.file_name().and_then(|s| s.to_str()).ok_or_else(unsupported)?;
        if !matches!(name.to_ascii_lowercase().as_str(),
            "lmroman10-regular.otf" | "lmroman12-regular.otf" | "simsun.ttc" |
            "fandolsong-regular.otf" | "songti.ttc") { return Err(unsupported()); }
        resources.insert(format!("file:{name}#0"), filename);
    }
    let mut messages = lock(&session.messages);
    for (key, path) in &resources {
        if messages.fonts.get(key).is_some_and(|old| old != path) { return Err(unsupported()); }
    }
    messages.fonts.extend(resources);
    drop(messages);
    let mut bytes = Vec::with_capacity(4 + page.len() + observed.len());
    bytes.extend_from_slice(&(page.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&page);
    bytes.extend_from_slice(&observed);
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resident_input_is_restricted_to_plain_writing_paper() {
        let default = include_str!("../default-writing-paper.tex");
        let (preamble, _) = paper(default).unwrap();
        assert!(preamble.ends_with(BEGIN));
        assert!(paper(&default.replace("amsmath", "unknown")).is_none());
        assert!(paper(&default.replace(BEGIN, r"\input{local}\begin{document}")).is_none());
        for invalid in [r"\input{local}", "Hello%comment", "^^5c", "$x$", r"\strut{\end}", r"\def\cmd{}", "A{b}", "　a", "a　"] {
            assert!(bodies(invalid).is_none(), "{invalid}");
        }
        let (clean, probe) = bodies("First paragraph.\n\n第二段。").unwrap();
        assert_eq!(clean, "\\LineaePara{c0}{First paragraph.}\n\\LineaePara{c1}{第二段。}");
        assert!(probe.starts_with(r"\LineaePara{p0}{\leavevmode\special{pdf:content /Lnx0A"));
        assert!(probe.contains("\n\\LineaePara{p1}{") && probe.ends_with(" BMC EMC}}"));
        assert_eq!(bodies("").unwrap().0, r"\LineaePara{c0}{\leavevmode\hbox{}}");
        assert_eq!(bodies(""), bodies(EMPTY));
        assert_eq!(bodies(r"\strut{}Hello\space{}office").unwrap().0,
            r"\LineaePara{c0}{\strut{}Hello\space{}office}");
        for bad in ["A\n \nB", "A\n\n B", "a ", " a", r"\st\space{}rut{}", r"\LineaePara{c1}{x}"] {
            assert!(bodies(bad).is_none(), "{bad}");
        }
        let limit = vec!["Hello"; 100].join("\n\n");
        assert!(bodies(&limit).unwrap().0.ends_with(r"\LineaePara{c99}{Hello}"));
        assert!(bodies(&format!("{limit}\n\nExtra")).is_none());
    }
}
