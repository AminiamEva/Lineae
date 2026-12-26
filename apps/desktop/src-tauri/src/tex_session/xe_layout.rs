//! Snapshot-only XeLaTeX. The session is the trust and revision boundary.
//! Each invocation has a disposable working directory, including the aux
//! files. Never resolve executables from the staged project.
use super::*;

impl Session {
    fn xe_tool(&self, name: &str) -> Result<Command, NativeTexError> {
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
    fn xe_aux(&self) -> Result<BTreeMap<PathBuf, Vec<u8>>, NativeTexError> {
        let io = |_| error("xe_aux", "Cannot inspect XeLaTeX cross-references.");
        let mut state = BTreeMap::new();
        let mut left = FILE_LIMIT as u64;
        for entry in std::fs::read_dir(self.build_dir()).map_err(io)? {
            let entry = entry.map_err(io)?;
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
        Ok(state)
    }

    fn xe_passes(self: &Arc<Self>) -> Result<Vec<u8>, NativeTexError> {
        let main = lock(&self.snapshot).main_file.clone();
        let name = Path::new(&main).file_name().unwrap();
        let build = self.build_dir();
        std::fs::create_dir(&build).map_err(|_| error("xe_output", "Cannot stage XeLaTeX output."))?;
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
            let aux = self.xe_aux()?;
            if pass == 0 && !self.root.join(name).with_extension("bbl").exists()
                && aux.get(&build.join(name).with_extension("aux")).is_some_and(|bytes|
                    bytes.split(|c| *c == b'\n').any(|line| line.starts_with(b"\\bibdata{"))) {
                let inputs = if cfg!(windows) { "lineae-build;" } else { "lineae-build:" };
                self.tool(self.xe_tool("bibtex")?.env("BIBINPUTS", inputs)
                    .env("BSTINPUTS", inputs).arg(Path::new("lineae-build").join(name).with_extension("aux")))?;
            }
            if pass >= 2 && previous.as_ref() == Some(&aux) {
                return self.read_pdf(&build.join(name).with_extension("pdf"));
            }
            previous = Some(aux);
        }
        Err(error("xe_unstable", "XeLaTeX cross-references did not converge."))
    }

    pub(super) fn xe_pdf(&self, revision: u64) -> Result<Vec<u8>, NativeTexError> {
        self.check()?;
        if lock(&self.messages).revision != Some(revision) {
            return Err(error("revision_mismatch", "The XeLaTeX snapshot changed."));
        }
        let job = Session::create_engine_snapshot(lock(&self.snapshot).clone(), true)?;
        {
            let mut observer = lock(&self.observer);
            self.check()?;
            *observer = Some(job.clone());
        }
        let result = job.xe_passes();
        job.terminate();
        lock(&self.observer).take();
        self.check()?;
        result
    }
}
