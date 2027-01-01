//! Snapshot-only XeLaTeX. The session is the trust and revision boundary.
//! Each invocation has a disposable working directory, including the aux
//! files. Never resolve executables from the staged project.
use super::*;

// The first pass of a simple document can be final. Empty references alone
// are not sufficient: \PreviousTotalPages changes the next PDF without a
// warning or a new label. Unknown macros, environments and project code
// use the ordinary convergence loop. This is not a TeX trust boundary.
// Match the literal hook and marks from folio/xe-source.mjs. Their
// low-level TeX commands are not eligible if used independently.
const PAGE_HOOK: &str = r"\ifdefined\AddToHook\AddToHook{cmd/@outputpage/before}{\setbox\csname @outputbox\endcsname=\vbox{\special{pdf:content /LnxStart BMC EMC}\box\csname @outputbox\endcsname\special{pdf:content /LnxStop BMC EMC}}}\fi";
const CJK_FALLBACK: &str = r"\ifdefined\directlua\PassOptionsToPackage{fontset=fandol}{ctex}\fi";
const MARK_END: &str = r"H\number\ht\strutbox D\number\dp\strutbox F\number\dimexpr1em\relax W\number\linewidth\space BMC EMC}";

fn simple_source(mut source: &str) -> bool {
    fn group(rest: &str) -> Option<&str> {
        let mut rest = rest.trim_start();
        if let Some(options) = rest.strip_prefix('[') {
            rest = options.split_once(']')?.1.trim_start();
        }
        Some(rest.strip_prefix('{')?.split_once('}')?.0)
    }

    if source.contains("^^") { return false; }
    let mut class = false;
    while let Some(pos) = source.find('\\') {
        let command = &source[pos..];
        if let Some(after) = command.strip_prefix(PAGE_HOOK)
            .or_else(|| command.strip_prefix(CJK_FALLBACK))
            .or_else(|| command.strip_prefix(r"\hbox{}")) {
            source = after;
            continue;
        }
        // xeProbe can trim terminal punctuation glue immediately before
        // the marker. Keep standalone commands subject to the normal gate.
        let point = command.strip_prefix(r"\unskip").unwrap_or(command);
        if let Some(mark) = point.strip_prefix(r"\special{pdf:content /Lnx") {
            let side = mark.trim_start_matches(|c: char| c.is_ascii_digit());
            if side.len() == mark.len() || !(side.starts_with('A') || side.starts_with('B')) { return false; }
            let Some(after) = side[1..].strip_prefix(MARK_END) else { return false; };
            source = after;
            continue;
        }
        source = &command[1..];
        let token = source.split('\\').next().unwrap_or_default();
        let (name, rest) = token.split_at(token.bytes().take_while(u8::is_ascii_alphabetic).count());
        match name {
            "documentclass" if !class && matches!(group(rest), Some("article" | "ctexart")) => class = true,
            "usepackage" if group(rest).is_some_and(|packages| packages.split(',').all(|p|
                matches!(p.trim(), "amsmath" | "amssymb" | "amsfonts" | "graphicx" | "booktabs"
                    | "ctex" | "geometry" | "xcolor" | "fontspec" | "xeCJK" | "indentfirst"))) => {}
            "begin" | "end" if matches!(group(rest), Some("document" | "itemize" | "enumerate"
                | "description" | "center" | "tabular" | "equation" | "equation*" | "align"
                | "align*" | "aligned" | "matrix" | "pmatrix" | "bmatrix" | "cases")) => {}
            "space" | "leavevmode" | "thispagestyle" | "null"
            | "" | "section" | "subsection" | "subsubsection" | "paragraph" | "item"
            | "textbf" | "textit" | "textsc" | "texttt" | "emph" | "underline" | "footnote"
            | "par" | "noindent" | "centering" | "pagebreak" | "newpage" | "clearpage"
            | "hline" | "toprule" | "midrule" | "bottomrule" | "includegraphics"
            | "linewidth" | "textwidth" | "vspace" | "hspace" | "medskip" | "strut"
            | "frac" | "sum" | "int" | "lim" | "sin" | "cos" | "left" | "right" | "sqrt"
            | "cdot" | "pi" | "omega" | "lambda" | "alpha" | "beta" | "theta" | "infty" => {}
            _ => return false,
        }
    }
    class
}

fn simple_aux(bytes: &[u8]) -> bool {
    let Ok(text) = std::str::from_utf8(bytes) else { return false; };
    let mut lines = text.lines();
    matches!(lines.next(), Some("\\relax" | "\\relax "))
        && lines.next().and_then(|line| line.strip_prefix("\\gdef \\@abspage@last{")?.strip_suffix('}'))
            .is_some_and(|n| !n.is_empty() && !n.starts_with('0') && n.bytes().all(|b| b.is_ascii_digit()))
        && lines.next().is_none()
}

fn simple_log(path: &Path) -> bool {
    // The transcript stays private. If it is missing, unreadable or too
    // large to inspect cheaply, let the next pass decide as before.
    const LIMIT: u64 = 512 * 1024;
    let mut log = String::new();
    std::fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.len() <= LIMIT)
        && std::fs::File::open(path).and_then(|f| f.take(LIMIT + 1).read_to_string(&mut log)).is_ok()
        && !log.is_empty() && log.len() as u64 <= LIMIT
        && !["Rerun", "rerun", "undefined", "run LaTeX again"].iter().any(|word| log.contains(*word))
}

fn simple_snapshot(snapshot: &Snapshot) -> bool {
    snapshot.files.keys().all(|path| path == &snapshot.main_file || matches!(
        Path::new(path).extension().and_then(|ext| ext.to_str()), Some("png" | "jpg" | "jpeg" | "pdf")))
        && std::str::from_utf8(&snapshot.files[&snapshot.main_file]).is_ok_and(simple_source)
}

impl Session {
    pub(super) fn xe_tool(&self, name: &str) -> Result<Command, NativeTexError> {
        let executable = format!("{name}{}", std::env::consts::EXE_SUFFIX);
        let program = if let Some(bin) = &self.tex_bin {
            Some(bin.join(&executable))
        } else {
            std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
                .filter(|dir| dir.is_absolute())
                .map(|dir| dir.join(&executable))
                .find(|path| path.is_file())
        };
        let program = program.filter(|p| p.is_absolute() && p.is_file())
            .ok_or_else(|| error("tool_missing", format!("Cannot find installed {name}.")))?;
        let mut command = Command::new(&program);
        let path = std::env::var_os("PATH").unwrap_or_default();
        let paths = program.parent().into_iter().map(Path::to_owned)
            .chain(std::env::split_paths(&path).filter(|p| p.is_absolute()));
        command.env("PATH", std::env::join_paths(paths)
            .map_err(|_| error("tool_missing", "Invalid TeX tool path."))?);
        command.env("shell_escape", "f").env("openout_any", "p").env("openin_any", "r");
        Ok(command)
    }

    // Auxiliary files can contain arbitrary source. Compare locally within a
    // fixed budget and never return their contents or the compiler transcript.
    fn xe_aux(&self) -> Result<(BTreeMap<PathBuf, Vec<u8>>, usize), NativeTexError> {
        let io = |_| error("xe_aux", "Cannot inspect XeLaTeX cross-references.");
        let mut state = BTreeMap::new();
        let mut outputs = 0;
        let mut left = FILE_LIMIT as u64;
        for entry in std::fs::read_dir(self.build_dir()).map_err(io)? {
            let entry = entry.map_err(io)?;
            outputs += 1;
            let path = entry.path();
            if !matches!(path.extension().and_then(|s| s.to_str()),
                Some("aux" | "toc" | "out" | "lof" | "lot" | "nav" | "snm")) { continue; }
            if state.len() >= FILE_COUNT_LIMIT || !entry.file_type().map_err(io)?.is_file() {
                return Err(error("xe_aux", "Invalid XeLaTeX auxiliary file."));
            }
            let mut bytes = Vec::new();
            std::fs::File::open(&path).map_err(io)?.take(left + 1)
                .read_to_end(&mut bytes).map_err(io)?;
            left = left.checked_sub(bytes.len() as u64)
                .ok_or_else(|| error("xe_aux", "XeLaTeX auxiliary data exceeds the project limit."))?;
            state.insert(path, bytes);
        }
        Ok((state, outputs))
    }

    fn xe_passes(self: &Arc<Self>, editing: bool) -> Result<Vec<u8>, NativeTexError> {
        let main = lock(&self.snapshot).main_file.clone();
        let name = Path::new(&main).file_name().unwrap();
        let build = self.build_dir();
        std::fs::create_dir(&build).map_err(|_| error("xe_output", "Cannot stage XeLaTeX output."))?;
        let aux_path = build.join(name).with_extension("aux");
        let pdf = build.join(name).with_extension("pdf");
        let mut previous = None;
        Session::watchdog(self)?;
        lock(&self.messages).layout_deadline = Some(Instant::now() + LAYOUT_TIMEOUT);
        for pass in 0..5 {
            // Prefix the filename so even a leading &, dash or backslash
            // cannot change the format, switches or input program.
            self.tool(self.xe_tool("xelatex")?.args([
                "-interaction=batchmode", "-halt-on-error", "-no-shell-escape",
                "-no-parse-first-line", "-output-directory=lineae-build",
            ]).arg(format!("./{main}")))?;
            let (aux, outputs) = self.xe_aux()?;
            // Only the primary .aux, .log and .pdf can be present.
            if editing && pass == 0 && outputs == 3 && aux.len() == 1
                && aux.get(&aux_path).is_some_and(|bytes| simple_aux(bytes))
                && pdf.is_file() && simple_snapshot(&lock(&self.snapshot))
                && simple_log(&build.join(name).with_extension("log")) {
                return self.read_pdf(&pdf);
            }
            if pass == 0 && !self.root.join(name).with_extension("bbl").exists()
                && aux.get(&aux_path).is_some_and(|bytes|
                    bytes.split(|c| *c == b'\n').any(|line| line.starts_with(b"\\bibdata{"))) {
                let inputs = if cfg!(windows) { "lineae-build;" } else { "lineae-build:" };
                self.tool(self.xe_tool("bibtex")?.env("BIBINPUTS", inputs)
                    .env("BSTINPUTS", inputs).arg(Path::new("lineae-build").join(name).with_extension("aux")))?;
            }
            if pass >= 2 && previous.as_ref() == Some(&aux) {
                return self.read_pdf(&pdf);
            }
            previous = Some(aux);
        }
        Err(error("xe_unstable", "XeLaTeX cross-references did not converge."))
    }

    fn xe_pair(self: &Arc<Self>, probe: &Arc<Self>) -> Result<Vec<u8>, NativeTexError> {
        thread::scope(|scope| {
            let observation = thread::Builder::new().name("xe-probe".into())
                .spawn_scoped(scope, || probe.xe_passes(true));
            let clean = self.xe_passes(true);
            if clean.is_err() { probe.terminate(); }
            let observed = observation.ok().and_then(|job| job.join().ok())
                .and_then(Result::ok).unwrap_or_default();
            let clean = clean?;
            self.check()?;
            // read_pdf limits each part to 64 MiB. Only a complete,
            // successful clean render may be delivered, even without hits.
            let mut pair = Vec::with_capacity(4 + clean.len() + observed.len());
            pair.extend_from_slice(&(clean.len() as u32).to_le_bytes());
            pair.extend_from_slice(&clean);
            pair.extend_from_slice(&observed);
            Ok(pair)
        })
    }

    // Never wait for commands: render_pdf holds that lock for all passes.
    // Remember a cancellation that beats the worker to registration, and
    // take only the matching editing job, never an export or the resident.
    pub(super) fn cancel_xe_edit(&self, revision: u64) {
        if !self.xe_layout { return; }
        let worker = {
            let active = lock(&self.observer);
            let mut messages = lock(&self.messages);
            if messages.revision != Some(revision) { return; }
            messages.xe_cancelled = Some(revision);
            active.as_ref().filter(|job| lock(&job.messages).revision == Some(revision)).cloned()
        };
        if let Some(job) = worker { job.terminate(); }
    }

    pub(super) fn xe_pdf(&self, revision: u64, editing: bool, probe: Option<XeProbe>) -> Result<Vec<u8>, NativeTexError> {
        self.check()?;
        if lock(&self.messages).revision != Some(revision) {
            return Err(error("revision_mismatch", "The XeLaTeX snapshot changed."));
        }
        let snapshot = lock(&self.snapshot);
        let observation = if let Some(projection) = probe.filter(|_| editing) {
            let mut projected = snapshot.clone();
            let source = match projection {
                XeProbe::Main(source) => source,
                XeProbe::Chapter { entry_source, path, source } => {
                    validate_source(&source)?;
                    if path == snapshot.main_file || !path.to_ascii_lowercase().ends_with(".tex")
                        || !snapshot.files.contains_key(&path) {
                        return Err(error("project_main", "Unknown XeLaTeX chapter."));
                    }
                    projected.files.insert(path, source.into_bytes());
                    entry_source
                }
            };
            validate_source(&source)?;
            let size = projected.files.values().map(Vec::len).sum::<usize>()
                - projected.files[&projected.main_file].len() + source.len();
            if size > PROJECT_LIMIT {
                return Err(error("project_limit", "XeLaTeX observation exceeds the project snapshot limit."));
            }
            projected.files.insert(projected.main_file.clone(), source.into_bytes());
            Some(Session::create_engine_snapshot(projected, true)?)
        } else { None };
        let job = Session::create_engine_snapshot(snapshot.clone(), true)?;
        drop(snapshot);
        // Closing the trusted session terminates both process trees. No
        // probe files, diagnostics or commands mutate the clean snapshot.
        if editing { lock(&job.messages).revision = Some(revision); }
        *lock(&job.observer) = observation.clone();
        {
            let mut observer = lock(&self.observer);
            self.check()?;
            if editing && lock(&self.messages).xe_cancelled == Some(revision) {
                return Err(error("revision_mismatch", "Superseded XeLaTeX editing revision."));
            }
            *observer = Some(job.clone());
        }
        let result = match &observation {
            Some(probe) => job.xe_pair(probe),
            None => job.xe_passes(editing),
        };
        job.terminate();
        lock(&self.observer).take();
        self.check()?;
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancelling_an_edit_only_stops_its_own_pair() {
        let create = || Session::create_engine_snapshot(
            Snapshot::new("text", "main.tex".into(), vec![]).unwrap(), true).unwrap();
        let owner = create();
        let clean = create();
        let probe = create();
        lock(&owner.messages).revision = Some(2);
        *lock(&owner.observer) = Some(clean.clone());
        *lock(&clean.observer) = Some(probe.clone());
        owner.cancel_xe_edit(2); // no editing revision on an export
        assert!(clean.check().is_ok());
        lock(&clean.messages).revision = Some(2);
        owner.cancel_xe_edit(1);
        assert!(clean.check().is_ok() && probe.check().is_ok());
        owner.cancel_xe_edit(2);
        assert!(clean.check().is_err() && probe.check().is_err());
        assert!(owner.check().is_ok());
        lock(&owner.observer).take();
        lock(&owner.messages).revision = Some(3);
        owner.cancel_xe_edit(3); // arrived before worker registration
        assert_eq!(owner.render_pdf(3, true, None).unwrap_err().code, "revision_mismatch");
        assert!(lock(&owner.observer).is_none());
    }

    #[test]
    fn xe_single_pass_requires_inert_inputs_and_outputs() {
        let simple = "\\documentclass[fontset=fandol]{ctexart}\n\\usepackage{amsmath,graphicx}\n\\begin{document}文字 $\\int x$\\end{document}";
        assert!(simple_source(simple));
        let base = include_str!("../default-writing-paper.tex");
        assert!(simple_source(base));
        let observed = format!(r"{PAGE_HOOK}\begin{{document}}\leavevmode\special{{pdf:content /Lnx0A{MARK_END}\hbox{{}}\special{{pdf:content /Lnx0B{MARK_END}");
        assert!(simple_source(&base.replace(r"\begin{document}", &observed)));
        let cjk = observed.replace(r"\hbox{}", r"正文。\unskip");
        assert!(simple_source(&base.replace(r"\begin{document}", &cjk)));
        assert!(!simple_source(&base.replace(r"\begin{document}", r"\begin{document}正文。\unskip")));
        assert!(!simple_source(&base.replace(r"\begin{document}", &observed.replace("dimexpr", "csname"))));
        assert!(simple_source(r"\documentclass{article}\begin{document}Hello\end{document}"));
        assert!(simple_aux(b"\\relax \r\n\\gdef \\@abspage@last{3}\r\n"));
        for extra in [r"\PreviousTotalPages", r"\ref{here}", r"\usepackage{local}", r"\input{chapter}", r"\csname", "^^5c"] {
            assert!(!simple_source(&simple.replace("文字", extra)), "{extra}");
        }
        for aux in [r"\relax", "\\relax\n\\gdef \\@abspage@last{x}", "\\relax\n\\newlabel{here}{}\n\\gdef \\@abspage@last{1}"] {
            assert!(!simple_aux(aux.as_bytes()));
        }
        let extra = NativeTexFile { path: "article.cls".into(), bytes: vec![] };
        assert!(!simple_snapshot(&Snapshot::new(simple, "main.tex".into(), vec![extra]).unwrap()));
    }
}
