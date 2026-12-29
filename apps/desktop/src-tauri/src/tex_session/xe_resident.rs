//! A disposable XeLaTeX process for the closed set of writing-paper inputs
//! checked by xe_live. It owns no project files and never produces an export.
use super::*;
use std::io::{Seek, SeekFrom};
use std::process::ChildStdout;

// TeX's DVI buffer and stdio can both retain a short page after shipout.
// Ship a separate, font-free padding page, then check its backlink. Nothing
// relies on a particular buffer size: an incomplete page is never returned.
// Only literal "1" is sent through stdin. Body text is never a TeX command
// stream on the terminal, and each job uses a fresh local input file.
//
// For a fixed preamble and line width, the preceding depth sets the
// first baseline. Keep the exact paragraph tokens and depth in each
// of the 512 clean and 512 observed slots. Replay the vertical list,
// including its outgoing depth, through the normal page builder.
const DRIVER: &str = r"\XeTeXgenerateactualtext=1\relax
\newif\ifLineaeObserved
\AddToHook{cmd/@outputpage/before}{%
  \ifLineaeObserved
    \setbox\csname @outputbox\endcsname=\vbox{%
      \special{pdf:content /LnxStart BMC EMC}%
      \box\csname @outputbox\endcsname
      \special{pdf:content /LnxStop BMC EMC}}%
  \fi}
\def\LineaePara#1#2{%
  \edef\LineaeBefore{\number\prevdepth}%
  \edef\LineaeKey{\LineaeBefore;\unexpanded{#2}}%
  \expandafter\ifx\csname LineaeKey#1\endcsname\LineaeKey
  \else
    \ifcsname LineaeBox#1\endcsname\else
      \expandafter\newbox\csname LineaeBox#1\endcsname
    \fi
    \global\expandafter\let\csname LineaeKey#1\endcsname\LineaeKey
    \global\setbox\csname LineaeBox#1\endcsname=\vbox{%
      \hsize=\linewidth
      \prevdepth=\LineaeBefore sp\relax
      #2\par
      \expandafter\xdef\csname LineaeDepth#1\endcsname{\number\prevdepth}%
    }%
  \fi
  \vskip\parskip
  \unvcopy\csname LineaeBox#1\endcsname
  \prevdepth=\csname LineaeDepth#1\endcsname sp\relax
}
\newcount\LineaeRev \newcount\LineaePad
\def\LineaeRun{%
  \typeout{LINEAE-READY-\number\LineaeRev}%
  \read-1 to\LineaeAnswer
  \ifnum\LineaeAnswer>0
    \advance\LineaeRev by1
    \begingroup
      \setcounter{page}{1}%
      \input{part-\number\LineaeRev.tex}\par\clearpage
      \count0=-314159265 \count1=\LineaeRev
      \shipout\hbox{\LineaePad=16\relax\loop\ifnum\LineaePad>0\special{lineae-flush:\LineaeZeros}\advance\LineaePad by-1 \repeat}%
    \endgroup
    \expandafter\LineaeRun
  \fi}
\LineaeRun
\end{document}
";

pub(super) struct Resident {
    preamble: String,
    engine: Arc<Session>,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    turn: u32,
    previous: i32,
    decoder: xe_stream::Decoder,
}

fn unavailable() -> NativeTexError {
    error("xe_full_layout", "A complete XeLaTeX layout is required.")
}

// DVI BOP has ten 32-bit counters followed by the previous BOP offset.
// Walk *backwards* from our padding shipout to the last turn. A byte
// inside a glyph operand can look like BOP, so never split at a byte
// pattern; only the unique padding marker starts a chain. All pages are
// subsequently decoded in forward order before any of them is published.
const MAX_PAGES: usize = 32;

fn linked_pages(bytes: &[u8], offset: usize, previous: i32, turn: u32) -> Option<(Vec<&[u8]>, i32)> {
    let mut marker = [139u8; 9];
    marker[1..5].copy_from_slice(&(-314159265i32).to_be_bytes());
    marker[5..9].copy_from_slice(&turn.to_be_bytes());
    let mut candidates = bytes.windows(marker.len()).enumerate()
        .filter_map(|(pos, data)| (data == marker).then_some(pos));
    let dummy = candidates.next()?;
    if candidates.next().is_some() { return None; }
    let back = |start: usize| -> Option<i32> {
        Some(i32::from_be_bytes(bytes.get(start + 41..start + 45)?.try_into().ok()?))
    };
    let mut pages = Vec::new();
    let mut end = dummy;
    let mut link = back(end)?;
    while link != previous {
        let start = usize::try_from(link).ok()?.checked_sub(offset)?;
        let page = bytes.get(start..end)?;
        if pages.len() >= MAX_PAGES || page.len() < 46 || page[0] != 139 || page.last() != Some(&140) {
            return None;
        }
        pages.push(page);
        end = start;
        link = back(start)?;
    }
    if pages.is_empty() { return None; }
    pages.reverse();
    for (index, page) in pages.iter().enumerate() {
        if page[1..5] != ((index + 1) as i32).to_be_bytes() { return None; }
    }
    Some((pages, i32::try_from(offset + dummy).ok()?))
}

impl Resident {
    fn open(parent: &Session, preamble: &str) -> Result<Self, NativeTexError> {
        let source = format!("{preamble}\n\\def\\LineaeZeros{{{}}}\n{DRIVER}", "0".repeat(1024));
        let snapshot = Snapshot::new(&source, "main.tex".into(), vec![])?;
        let engine = Session::create_engine_snapshot(snapshot, true)?;
        {
            // Cancellation must not need the input/output lock. The parent
            // closes the process group even while we are waiting on stdout.
            let mut child = lock(&parent.xe_process);
            parent.check()?;
            *child = Some(engine.clone());
        }
        Session::watchdog(&engine)?;
        lock(&engine.messages).command_deadline = Some(Instant::now() + Duration::from_secs(15));
        let mut command = engine.xe_tool("xelatex")?;
        // Nonstop mode forbids terminal \read, scroll mode permits it.
        command.args(["-no-pdf", "-interaction=scrollmode", "-halt-on-error",
            "-no-shell-escape", "-no-parse-first-line", "./main.tex"]).stdin(Stdio::piped());
        let (_, stdout, stderr, stdin) = engine.spawn(&mut command, true)?;
        Session::reader(&engine, stderr, false)?;
        let mut live = Self {
            preamble: preamble.to_owned(), engine,
            input: stdin.ok_or_else(unavailable)?, output: BufReader::new(stdout),
            turn: 0, previous: -1, decoder: xe_stream::Decoder::default(),
        };
        live.ready()?;
        Ok(live)
    }

    fn ready(&mut self) -> Result<(), NativeTexError> {
        let expected = format!("LINEAE-READY-{}", self.turn);
        let mut line = Vec::new();
        let mut reader = self.output.by_ref().take(512 * 1024);
        loop {
            line.clear();
            if reader.read_until(b'\n', &mut line).map_err(|_| unavailable())? == 0
                || !line.ends_with(b"\n") || line.starts_with(b"!") {
                return Err(unavailable());
            }
            if line.starts_with(b"LINEAE-READY-") {
                line.pop();
                if line.last() == Some(&b'\r') { line.pop(); }
                if line != expected.as_bytes() { return Err(unavailable()); }
                return self.engine.check();
            }
        }
    }

    fn render(&mut self, body: &str) -> Result<Vec<Vec<u8>>, NativeTexError> {
        self.engine.check()?;
        lock(&self.engine.messages).command_deadline = Some(Instant::now() + Duration::from_secs(3));
        self.turn += 1;
        let path = self.engine.root.join(format!("part-{}.tex", self.turn));
        std::fs::OpenOptions::new().write(true).create_new(true).open(&path)
            .and_then(|mut f| f.write_all(body.as_bytes())).map_err(|_| unavailable())?;
        self.input.write_all(b"1\n").and_then(|_| self.input.flush()).map_err(|_| unavailable())?;
        self.ready()?;
        std::fs::remove_file(path).map_err(|_| unavailable())?;

        // Read only the new suffix. XeTeX still holds this file open.
        let offset = self.previous.max(0) as usize;
        let mut file = std::fs::File::open(self.engine.root.join("main.xdv")).map_err(|_| unavailable())?;
        file.seek(SeekFrom::Start(offset as u64)).map_err(|_| unavailable())?;
        let mut bytes = Vec::new();
        file.take(4 * 1024 * 1024).read_to_end(&mut bytes).map_err(|_| unavailable())?;
        let (pages, dummy) = linked_pages(&bytes, offset, self.previous, self.turn).ok_or_else(unavailable)?;
        let mut output = Vec::with_capacity(pages.len());
        for page in pages {
            output.push(self.decoder.page(page)?);
        }
        self.previous = dummy;
        lock(&self.engine.messages).command_deadline = None;
        self.engine.check()?;
        Ok(output)
    }
}

pub(super) fn typeset(session: &Session, preamble: &str, body: &str) -> Result<Vec<Vec<u8>>, NativeTexError> {
    let mut slot = lock(&session.xe_resident);
    session.check()?;
    // Each turn appends to the XDV and transcript. Bound both process
    // lifetime and disk use, even during a long editing session.
    if slot.as_ref().is_some_and(|live| live.preamble != preamble || live.turn >= 512
        || live.previous >= 64 * 1024 * 1024 || live.engine.check().is_err()) {
        if let Some(child) = lock(&session.xe_process).take() { child.terminate(); }
        *slot = None;
    }
    let result = (|| {
        if slot.is_none() { *slot = Some(Resident::open(session, preamble)?); }
        let bytes = slot.as_mut().ok_or_else(unavailable)?.render(body)?;
        session.check()?;
        Ok(bytes)
    })();
    if result.is_err() {
        if let Some(child) = lock(&session.xe_process).take() { child.terminate(); }
        *slot = None;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bop(page: i32, turn: u32, previous: i32) -> [u8; 45] {
        let mut b = [0; 45];
        b[0] = 139;
        b[1..5].copy_from_slice(&page.to_be_bytes());
        b[5..9].copy_from_slice(&turn.to_be_bytes());
        b[41..].copy_from_slice(&previous.to_be_bytes());
        b
    }

    #[test]
    fn only_the_complete_linked_page_for_this_turn_is_returned() {
        let mut bytes = bop(-314159265, 1, 44).to_vec();
        bytes.extend([138, 140]);
        let start = bytes.len();
        bytes.extend(bop(1, 0, 200));
        bytes.extend([138, 140]);
        let end = bytes.len();
        bytes.extend(bop(-314159265, 2, 200 + start as i32));
        let page = linked_pages(&bytes, 200, 200, 2).unwrap();
        assert_eq!(page, (vec![&bytes[start..end]], 200 + end as i32));
        assert!(linked_pages(&bytes, 200, 200, 3).is_none());
        assert!(linked_pages(&bytes[..bytes.len() - 1], 200, 200, 2).is_none());
        // Another page between the previous dummy and this BOP.
        assert!(linked_pages(&bytes, 200, 210, 2).is_none());
        bytes[end - 1] = 138;
        assert!(linked_pages(&bytes, 200, 200, 2).is_none());
        bytes[end - 1] = 140;
        bytes.extend(bop(-314159265, 2, -1));
        assert!(linked_pages(&bytes, 200, 200, 2).is_none());
    }

    #[test]
    fn forward_pages_require_a_complete_ordered_and_bounded_bop_chain() {
        fn stream(count: usize) -> Vec<u8> {
            let mut bytes = Vec::new();
            let mut previous = -1;
            for number in 1..=count {
                let at = bytes.len() as i32;
                bytes.extend(bop(number as i32, 0, previous));
                bytes.push(140);
                previous = at;
            }
            bytes.extend(bop(-314159265, 1, previous));
            bytes
        }
        let mut two = stream(2);
        assert_eq!(linked_pages(&two, 0, -1, 1).unwrap().0, vec![&two[..46], &two[46..92]]);
        // Wrong page counter, broken EOP, an unlinked page, a self-link.
        two[50] = 3;
        assert!(linked_pages(&two, 0, -1, 1).is_none());
        two[50] = 2;
        two[45] = 138;
        assert!(linked_pages(&two, 0, -1, 1).is_none());
        two[45] = 140;
        two[87..91].copy_from_slice(&(-1i32).to_be_bytes());
        assert!(linked_pages(&two, 0, -1, 1).is_none());
        two[87..91].copy_from_slice(&46i32.to_be_bytes());
        assert!(linked_pages(&two, 0, -1, 1).is_none());
        assert!(linked_pages(&stream(0), 0, -1, 1).is_none());
        assert!(linked_pages(&stream(MAX_PAGES), 0, -1, 1).is_some());
        assert!(linked_pages(&stream(MAX_PAGES + 1), 0, -1, 1).is_none());
    }

    #[test]
    #[ignore = "requires a native XeLaTeX installation with XDV 7"]
    fn real_native_xe_resident_reuses_fonts_and_paginates() {
        let preamble = r"\documentclass{article}\begin{document}";
        let session = Session::create_engine_snapshot(
            Snapshot::new(preamble, "main.tex".into(), vec![]).unwrap(), true).unwrap();
        let first = typeset(&session, preamble, "Hello office.").unwrap();
        let engine = lock(&session.xe_process).clone().unwrap();
        let again = typeset(&session, preamble, "Hello office.").unwrap();
        assert!(Arc::ptr_eq(&engine, lock(&session.xe_process).as_ref().unwrap()));
        let fonts = xe_stream::fonts(&first[0]).unwrap();
        assert!(!fonts.is_empty());
        assert_eq!(fonts, xe_stream::fonts(&again[0]).unwrap());
        // With fonts already loaded, changing or reusing the middle box
        // must give the same single-page XDV as a complete layout.
        for text in ["ABC", "gyp", "gyp", r"new\strut{}"] {
            let flat = format!("Hello office.\n\n{text}\n\nLast paragraph.");
            let cached = format!(r"\LineaePara{{c0}}{{Hello office.}}\LineaePara{{c1}}{{{text}}}\LineaePara{{c2}}{{Last paragraph.}}");
            assert_eq!(typeset(&session, preamble, &flat).unwrap(),
                typeset(&session, preamble, &cached).unwrap());
        }
        let two = typeset(&session, preamble, r"First.\par\newpage Second.").unwrap();
        assert_eq!(two.len(), 2);
        for page in two { assert_eq!(fonts, xe_stream::fonts(&page).unwrap()); }
        // A turn outside the bound cannot teach the next one partial fonts.
        assert!(typeset(&session, preamble, &r"Page.\par\newpage ".repeat(MAX_PAGES+1)).is_err());
        assert!(lock(&session.xe_process).is_none());
        assert!(engine.closed.load(Ordering::Acquire));
        assert!(!engine.root.exists());
        assert!(typeset(&session, preamble, "Recovered.").is_ok());
        let fresh = lock(&session.xe_process).clone().unwrap();
        session.terminate();
        assert!(fresh.closed.load(Ordering::Acquire));
        assert!(!fresh.root.exists());
    }
}
