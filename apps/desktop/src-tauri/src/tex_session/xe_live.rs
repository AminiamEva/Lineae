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

const MAX_SOURCE: usize = 96 * 1024;

fn class(line: &str) -> bool {
    let Some(args) = line.strip_prefix(r"\documentclass") else { return false };
    let (options, name) = if let Some(rest) = args.strip_prefix('[') {
        let Some(pair) = rest.split_once(']') else { return false };
        pair
    } else { ("", args) };
    matches!(name, "{article}" | "{ctexart}") && (options.is_empty() ||
        options.split(',').all(|option| match option.trim() {
            "a4paper" | "a5paper" | "letterpaper" | "10pt" | "11pt" | "12pt" => true,
            "UTF8" | "fontset=fandol" => name == "{ctexart}",
            _ => false,
        }))
}

fn package(line: &str) -> bool {
    if matches!(line, r"\ifdefined\directlua\PassOptionsToPackage{fontset=fandol}{ctex}\fi"
        | r"\usepackage[UTF8]{ctex}" | r"\usepackage[fontset=fandol]{ctex}"
        | r"\usepackage[UTF8,fontset=fandol]{ctex}") {
        return true;
    }
    if let Some(margin) = line.strip_prefix(r"\usepackage[margin=").and_then(|s| s.strip_suffix("]{geometry}")) {
        return matches!(margin, "1.27cm" | "2cm" | "2.2cm" | "2.5cm" | "2.54cm" | "3cm" | "1in");
    }
    let Some(names) = line.strip_prefix(r"\usepackage{").and_then(|s| s.strip_suffix('}')) else { return false };
    names.split(',').all(|s| matches!(s.trim(),
        "ctex" | "amsmath" | "amssymb" | "amsfonts" | "amsthm" | "geometry" |
        "indentfirst" | "graphicx" | "array" | "booktabs" | "enumitem"))
}

// Only these balanced, local text arguments may appear in a cached box.
// Consume whole tokens. Replacing recognized strings before validation
// could hide a stray brace or splice fragments into a control sequence.
fn prose(mut rest: &str, gaps: &mut Vec<usize>) -> bool {
    let length = rest.len();
    let mut space_end = None;
    let mut depth = 0;
    while let Some(c) = rest.chars().next() {
        let start = length - rest.len();
        rest = &rest[c.len_utf8()..];
        match c {
            '\\' => {
                let letters = rest.bytes().take_while(u8::is_ascii_alphabetic).count();
                let name = &rest[..letters];
                rest = &rest[letters..];
                let space = name == "space" || name.is_empty() && rest.starts_with(' ');
                match name {
                    "" if rest.starts_with(['%', '#', '$', '&', '_', '{', '}', ' ']) => rest = &rest[1..],
                    "space" | "strut" | "textbackslash" | "textasciitilde" | "textasciicircum"
                    | "textbar" | "textless" | "textgreater" if rest.starts_with("{}") => rest = &rest[2..],
                    "textbf" | "emph" | "textit" | "textrm" | "texttt" | "textsf" | "textsc"
                    if depth < 16 && rest.starts_with('{') => {
                        depth += 1;
                        rest = &rest[1..];
                    }
                    _ => return false,
                }
                if space {
                    if space_end == Some(start) { gaps.push(start); }
                    space_end = Some(length - rest.len());
                }
            }
            '}' if depth > 0 => depth -= 1,
            '{' | '}' | '%' | '#' | '$' | '&' | '^' | '~' | '_' => return false,
            _ if c.is_control() && c != '\n' => return false,
            _ => {}
        }
    }
    depth == 0
}

// No project macros, files, conditionals, catcode changes or counters
// may enter the long-lived process. Inspect actual TeX, not parsed runs.
fn paper(source: &str) -> Option<(&str, &str)> {
    let (header, rest) = source.split_once(BEGIN)?;
    let body = rest.trim_end_matches([' ', '\t', '\n']).strip_suffix(END)?.trim_matches('\n');
    let mut lines = header.trim().lines().map(str::trim).filter(|s| !s.is_empty());
    if !class(lines.next()?) || !lines.all(package) { return None; }
    Some((&source[..header.len()+BEGIN.len()], body))
}

fn bodies(body: &str) -> Option<(String, String)> {
    if body.len() > 88 * 1024 { return None; }
    let blank = body.is_empty() || body == EMPTY;
    let mut clean = String::new();
    let mut probe = String::from("\\LineaeObservedtrue\n");
    let paragraphs = (if blank { EMPTY } else { body }).split("\n\n");
    // Match xeRanges. Paragraph ids stay stable across space edits.
    let mut gap = paragraphs.clone().count();
    for (id, text) in paragraphs.enumerate() {
        // A slot is generated here, never supplied by the document. The
        // argument must be one complete paragraph without active TeX.
        if id >= 512 || text.trim() != text || text.split('\n').any(|s| s.trim().is_empty()) {
            return None;
        }
        let mut gaps = Vec::new();
        if !blank && !prose(text, &mut gaps) { return None; }
        if gap + gaps.len() > 8000 { return None; }
        if id != 0 { clean.push('\n'); probe.push('\n'); }
        clean.push_str(&format!(r"\LineaePara{{c{id}}}{{{text}}}"));
        probe.push_str(&format!(r"\LineaePara{{p{id}}}{{\leavevmode\special{{pdf:content /Lnx{id}A{MARK}"));
        let mut offset = 0;
        for boundary in gaps {
            probe.push_str(&text[offset..boundary]);
            for side in ['A', 'B'] {
                probe.push_str(&format!(r"\special{{pdf:content /Lnx{gap}{side}{MARK}"));
            }
            offset = boundary;
            gap += 1;
        }
        probe.push_str(if blank { r"\hbox{}" } else { &text[offset..] });
        // Match xeProbe: do not trap terminal CJK glue before the marker.
        if text.ends_with(|c| matches!(c, '\u{3000}'..='\u{303f}' | '\u{ff01}'..='\u{ff65}')) {
            probe.push_str(r"\unskip");
        }
        probe.push_str(&format!(r"\special{{pdf:content /Lnx{id}B{MARK}"));
        probe.push('}');
    }
    Some((clean, probe))
}

pub(super) fn page(session: &Session, main: &str, source: &str) -> Result<Vec<u8>, NativeTexError> {
    if !session.xe_layout || source.len() > MAX_SOURCE { return Err(unsupported()); }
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
        if bytes.len() > MAX_SOURCE { return false; }
        std::str::from_utf8(bytes).is_ok_and(|s|
            paper(&s.replace("\r\n", "\n")).is_some_and(|(p, _)| p == preamble))
    };
    if !compatible() { return Err(unsupported()); }
    let pages = xe_resident::typeset(session, preamble, &clean)?;
    let observations = xe_resident::typeset(session, preamble, &probe)?;
    if !compatible() || pages.len() != observations.len() { return Err(unsupported()); }
    session.check()?;
    // Only the engine's own native font definitions can authorize outlines.
    // Never resolve a path or name supplied by the browser.
    let mut resources = HashMap::new();
    for page in &pages {
        for filename in xe_stream::fonts(page)? {
            let path = Path::new(&filename);
            if !path.is_absolute() { return Err(unsupported()); }
            let name = path.file_name().and_then(|s| s.to_str()).ok_or_else(unsupported)?;
            if !matches!(name.to_ascii_lowercase().as_str(),
                "lmroman10-regular.otf" | "lmroman10-bold.otf" | "lmroman10-italic.otf" |
                "lmroman10-bolditalic.otf" | "lmroman12-regular.otf" | "lmroman12-bold.otf" |
                "lmroman12-italic.otf" | "lmromancaps10-regular.otf" | "lmromancaps10-oblique.otf" |
                "lmsans10-regular.otf" | "lmsans10-oblique.otf" | "lmsans10-bold.otf" |
                "lmsans10-boldoblique.otf" | "lmsans12-regular.otf" | "lmsans12-oblique.otf" |
                "lmmono10-regular.otf" | "lmmono10-italic.otf" | "lmmono12-regular.otf" |
                "simsun.ttc" | "simhei.ttf" | "simkai.ttf" | "simfang.ttf" | "songti.ttc" |
                "fandolsong-regular.otf" | "fandolsong-bold.otf" | "fandolkai-regular.otf" |
                "fandolhei-regular.otf" | "fandolhei-bold.otf" | "fandolfang-regular.otf") {
                return Err(unsupported());
            }
            let key = format!("file:{name}#0");
            if resources.get(&key).is_some_and(|old| old != &filename) { return Err(unsupported()); }
            resources.insert(key, filename);
        }
    }
    let mut messages = lock(&session.messages);
    for (key, path) in &resources {
        if messages.fonts.get(key).is_some_and(|old| old != path) { return Err(unsupported()); }
    }
    messages.fonts.extend(resources);
    drop(messages);
    // Keep the original one-sheet packet. Zero (never a page length)
    // introduces a page count and a pair of explicit lengths per sheet.
    let multiple = pages.len() > 1;
    let mut bytes = Vec::new();
    if multiple {
        bytes.extend_from_slice(&0u32.to_le_bytes());
        bytes.extend_from_slice(&(pages.len() as u32).to_le_bytes());
    }
    for (page, observed) in pages.into_iter().zip(observations) {
        bytes.extend_from_slice(&(page.len() as u32).to_le_bytes());
        if multiple { bytes.extend_from_slice(&(observed.len() as u32).to_le_bytes()); }
        bytes.extend_from_slice(&page);
        bytes.extend_from_slice(&observed);
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resident_space_observations_preserve_the_clean_slots() {
        let (clean, probe) = bodies("中\\ \\ 文\n\nA\\space{}\\space{}B").unwrap();
        assert_eq!(clean, "\\LineaePara{c0}{中\\ \\ 文}\n\\LineaePara{c1}{A\\space{}\\space{}B}");
        let ids: Vec<_> = probe.split("/Lnx").skip(1).map(|s| &s[..2]).collect();
        assert_eq!(ids, ["0A", "2A", "2B", "0B", "1A", "3A", "3B", "1B"]);
        assert!(bodies(r"\ \ \input{bad}").is_none());
    }

    #[test]
    fn resident_styles_are_local_balanced_and_cannot_smuggle_commands() {
        for text in [r"\textbf{A \emph{nested \textit{word}}}", r"\textsc{Small Caps}",
            r"\textrm{one} \textsf{two} \texttt{three}", r"\# \% \& \$ \_ \{ \} \textbackslash{}"] {
            let (clean, probe) = bodies(text).unwrap();
            assert!(clean.contains(text) && probe.contains(text));
            assert!(!clean.contains("Observed") && probe.starts_with(r"\LineaeObservedtrue"));
        }
        for text in [r"\textbf{open", r"\textbf{abc\}", r"\textbf{word}}", r"\emph{\input{secret}}",
            r"\textbf{\csname bad\endcsname}", r"\textbf{^^5cinput}", r"\textbf{#1}",
            r"\textbf{a}\LineaeObservedtrue", r"\textit{\space{no}}", r"\textsf{x}\\"] {
            assert!(bodies(text).is_none(), "{text}");
        }
        assert!(bodies(&format!("{}x{}", r"\emph{".repeat(17), "}".repeat(17))).is_none());
        assert!(class(r"\documentclass[a4paper,11pt]{article}"));
        assert!(class(r"\documentclass[UTF8,fontset=fandol]{ctexart}"));
        assert!(package(r"\usepackage{amsmath, amssymb}"));
        assert!(package(r"\usepackage[margin=1in]{geometry}"));
        assert!(!class(r"\documentclass[\input{local}]{article}"));
        assert!(!package(r"\usepackage{amsmath, ../unsafe}"));
        assert!(!package(r"\usepackage[margin=1in,\input{secret}]{geometry}"));
    }

    #[test]
    fn resident_input_is_restricted_to_writing_paper() {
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
        assert!(probe.contains(r"\LineaePara{p0}{\leavevmode\special{pdf:content /Lnx0A"));
        assert!(probe.contains(r"第二段。\unskip\special{pdf:content /Lnx1B"));
        assert!(probe.contains("\n\\LineaePara{p1}{") && probe.ends_with(" BMC EMC}}"));
        assert_eq!(bodies("").unwrap().0, r"\LineaePara{c0}{\leavevmode\hbox{}}");
        assert_eq!(bodies(""), bodies(EMPTY));
        assert_eq!(bodies(r"\strut{}Hello\space{}office").unwrap().0,
            r"\LineaePara{c0}{\strut{}Hello\space{}office}");
        for bad in ["A\n \nB", "A\n\n B", "a ", " a", r"\st\space{}rut{}", r"\LineaePara{c1}{x}"] {
            assert!(bodies(bad).is_none(), "{bad}");
        }
        let limit = vec!["Hello"; 512].join("\n\n");
        assert!(bodies(&limit).unwrap().0.ends_with(r"\LineaePara{c511}{Hello}"));
        assert!(bodies(&format!("{limit}\n\nExtra")).is_none());
    }
}
