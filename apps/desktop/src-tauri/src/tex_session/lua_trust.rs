//! Recognise ordinary typesetting input, never try to evaluate arbitrary TeX.
//! This is prompt policy, not a sandbox. Unknown macros, executable dependencies,
//! dynamic names and file access outside the supplied snapshot need consent.
use std::collections::BTreeMap;

const CTEX_PROBE: &str = r"\ifdefined\directlua\PassOptionsToPackage{fontset=fandol}{ctex}\fi";
// withEmptyWritingPaper inserts this guard into otherwise empty manuscripts.
const EMPTY_SHEET: &str = concat!(r"\ifnum\ReadonlyShipoutCounter=0\relax\ifdim\pagetotal=0pt\relax",
    r"\ifvmode\thispagestyle{empty}\null\fi\fi\fi");

fn literal<'a>(s: &mut &'a str) -> Option<&'a str> {
    let (name, rest) = s.trim_start_matches([' ', '\t', '\r', '\n']).strip_prefix('{')?.split_once('}')?;
    *s = rest;
    Some(name)
}

fn options(s: &mut &str) -> bool {
    if let Some(args) = s.trim_start_matches([' ', '\t', '\r', '\n']).strip_prefix('[') {
        let Some((opts, rest)) = args.split_once(']') else { return false };
        if !opts.split(',').all(|arg| {
            let prefix = match arg.split_once('\\') {
                Some((prefix, "linewidth" | "columnwidth" | "textwidth" | "textheight")) => prefix,
                None => arg,
                _ => return false,
            };
            prefix.bytes().all(|c| c.is_ascii_alphanumeric() || b" =.-".contains(&c))
        }) {
            return false;
        }
        *s = rest;
    }
    true
}

// The fallback inserted by cjk-fallback.mjs has literal font names and
// Unicode scalars. Do not allow arbitrary font files or loading options.
fn installed_fallback(s: &mut &str) -> bool {
    matches!(literal(s), Some("SimSun" | "Songti SC" | "Noto Serif CJK SC" |
        "SimSun-ExtB" | "HanaMinB" | "Hiragino Mincho ProN"))
}

fn fallback_range(s: &mut &str) -> bool {
    let Some((list, rest)) = s.strip_prefix("[CharRange={").and_then(|l| l.split_once("}]")) else { return false };
    *s = rest;
    list.split(',').all(|part| part.strip_prefix('"')
        .and_then(|hex| u32::from_str_radix(hex, 16).ok()).and_then(char::from_u32).is_some())
        && installed_fallback(s)
}

fn package(name: &str) -> bool {
    matches!(name.trim(), "ctex" | "geometry" | "indentfirst" | "amsmath" | "amsfonts" |
        "amssymb" | "amsthm" | "mathtools" | "mathrsfs" | "esint" | "bm" | "array" |
        "booktabs" | "longtable" | "tabularx" | "multirow" | "graphicx" | "xcolor" |
        "color" | "ulem" | "soul" | "multicol" | "enumitem" | "fontenc" | "inputenc" |
        "lmodern" | "setspace" | "caption" | "subcaption" | "float" | "url" | "hyperref" |
        "microtype" | "fancyhdr")
}

fn theorem(name: &str) -> bool {
    matches!(name, "theorem" | "definition" | "lemma" | "example" | "corollary" |
        "statement" | "proposition" | "remark" | "claim")
}

fn environment(name: &str) -> bool {
    theorem(name) || matches!(name, "document" | "abstract" | "titlepage" | "itemize" | "enumerate" |
        "description" | "center" | "flushleft" | "flushright" | "quote" | "quotation" |
        "verse" | "verbatim" | "figure" | "figure*" | "table" | "table*" | "tabular" | "tabular*" |
        "tabularx" | "longtable" | "minipage" | "multicols" | "multicols*" |
        "thebibliography" | "proof" | "math" | "displaymath" | "equation" | "equation*" |
        "align" | "align*" | "aligned" | "split" | "gather" | "gather*" | "gathered" |
        "multline" | "multline*" | "cases" | "array" | "matrix" | "pmatrix" | "bmatrix" |
        "Bmatrix" | "vmatrix" | "Vmatrix" | "smallmatrix" | "subfigure" | "subtable")
}

fn typesetting(name: &str) -> bool {
    matches!(name,
        "definecolor" | "colorlet" | "ctexset" | "chinese" | "theoremstyle" | "qedhere" |
        "arabic" | "roman" | "Roman" | "alph" | "Alph" | "setcounter" | "pagenumbering" |
        "thepage" | "fancyhf" | "fancyhead" | "fancyfoot" | "leftmark" | "rightmark" |
        "lhead" | "chead" | "rhead" | "lfoot" | "cfoot" | "rfoot" | "headheight" |
        "geometry" | "leftmargini" | "addlinespace" | "xrightarrow" | "xleftarrow" |
        "textbullet" | "textsuperscript" | "textsubscript" | "circ" | "zhnumber" |
        "tabcolsep" | "extracolsep" | "arrayrulewidth" | "belowcaptionskip" | "abovecaptionskip" |
        "columnsep" | "columnseprule" | "itemsep" | "linespread" | "raggedbottom" | "raggedcolumns" |
        "hrule" | "dimexpr" | "fboxsep" | "fboxrule" | "fill" | "dotfill" | "phantom" |
        "bigl" | "bigr" | "Bigl" | "Bigr" | "det" | "ell" | "mid" | "lVert" | "rVert" |
        "Longleftrightarrow" | "setminus" | "pmod" | "bigcup" | "bigcap" | "boxed" |
        "lceil" | "rceil" | "lfloor" | "rfloor" | "addcontentsline" |
        "title" | "author" | "date" | "today" | "and" | "maketitle" | "thanks" |
        "part" | "chapter" | "section" | "subsection" | "subsubsection" | "paragraph" |
        "subparagraph" | "appendix" | "tableofcontents" | "frontmatter" | "mainmatter" |
        "backmatter" | "label" | "ref" | "pageref" | "eqref" | "cite" | "bibitem" |
        "footnote" | "caption" | "centering" | "raggedright" | "raggedleft" | "arraybackslash" |
        "hline" | "cline" | "toprule" | "midrule" | "bottomrule" | "cmidrule" |
        "multicolumn" | "multirow" | "columnbreak" | "newpage" | "clearpage" | "pagebreak" |
        "par" | "newline" | "linebreak" | "indent" | "noindent" | "null" | "strut" |
        "relax" | "space" | "quad" | "qquad" | "enspace" | "hspace" | "vspace" |
        "hfill" | "vfill" | "smallskip" | "medskip" | "bigskip" | "textwidth" | "linewidth" |
        "columnwidth" | "textheight" | "baselineskip" | "parindent" | "parskip" |
        "setlength" | "rule" | "mbox" | "fbox" | "framebox" | "makebox" | "resizebox" |
        "raisebox" | "parbox" | "color" | "textcolor" | "colorbox" | "fcolorbox" |
        "textbf" | "textit" | "textmd" | "textup" | "textsc" | "textrm" | "textsf" |
        "texttt" | "emph" | "em" | "bfseries" | "mdseries" | "itshape" | "upshape" |
        "scshape" | "rmfamily" | "ttfamily" | "sffamily" | "normalfont" | "underline" |
        "uline" | "uuline" | "uwave" | "sout" | "hl" | "sethlcolor" | "tiny" | "scriptsize" |
        "footnotesize" | "small" | "normalsize" | "large" | "Large" | "LARGE" | "huge" |
        "Huge" | "fontsize" | "selectfont" | "zihao" | "songti" | "heiti" | "kaishu" |
        "fangsong" | "textbackslash" | "textasciitilde" | "textasciicircum" | "ldots" |
        "textemdash" | "textendash" | "TeX" | "LaTeX" | "item" | "begingroup" | "endgroup" |
        "frac" | "tfrac" | "dfrac" | "binom" | "sqrt" | "left" | "right" | "middle" |
        "displaystyle" | "textstyle" | "scriptstyle" | "scriptscriptstyle" | "text" |
        "mathrm" | "mathit" | "mathbf" | "mathbb" | "mathcal" | "mathfrak" | "mathscr" |
        "mathsf" | "mathtt" | "operatorname" | "boldsymbol" | "bm" | "sum" | "prod" |
        "int" | "iint" | "iiint" | "oint" | "oiint" | "limits" | "nolimits" | "lim" |
        "log" | "ln" | "exp" | "sin" | "cos" | "tan" | "min" | "max" | "sup" | "inf" |
        "alpha" | "beta" | "gamma" | "delta" | "epsilon" | "varepsilon" | "zeta" | "eta" |
        "theta" | "iota" | "kappa" | "lambda" | "mu" | "nu" | "xi" | "pi" | "rho" |
        "sigma" | "tau" | "upsilon" | "phi" | "varphi" | "chi" | "psi" | "omega" |
        "Gamma" | "Delta" | "Theta" | "Lambda" | "Xi" | "Pi" | "Sigma" | "Upsilon" |
        "Phi" | "Psi" | "Omega" | "partial" | "nabla" | "infty" | "times" | "cdot" |
        "cdots" | "vdots" | "ddots" | "dots" | "pm" | "mp" | "div" | "ne" | "neq" |
        "le" | "leq" | "ge" | "geq" | "approx" | "sim" | "equiv" | "to" | "mapsto" |
        "rightarrow" | "leftarrow" | "Rightarrow" | "Leftrightarrow" | "in" | "notin" |
        "forall" | "exists" | "subset" | "subseteq" | "cup" | "cap" | "emptyset" |
        "langle" | "rangle" | "lbrace" | "rbrace" | "lbrack" | "rbrack" | "vert" |
        "Vert" | "bar" | "hat" | "vec" | "dot" | "ddot" | "overline" | "widehat" |
        "tilde" | "widetilde" | "tag" | "notag" | "nonumber")
}

// Only literal names can reference a staged resource. A TeX input cannot
// name an image or an arbitrary file from the engine's search path.
fn resource(path: &str, image: bool, files: &BTreeMap<&str, &[u8]>) -> bool {
    if path.is_empty() || path.starts_with('/') || path.contains("..") ||
        !path.chars().all(|c| c.is_alphanumeric() || "_-./".contains(c)) { return false; }
    let extensions: &[&str] = if image { &["png","jpg","jpeg","pdf"] } else { &["tex"] };
    extensions.iter().any(|ext| {
        let suffix = format!(".{ext}");
        if path.ends_with(&suffix) { files.contains_key(path) }
        else { !path.contains('.') && files.contains_key(format!("{path}{suffix}").as_str()) }
    })
}

fn ordinary(mut s: &str, files: &BTreeMap<&str, &[u8]>) -> bool {
    if s.contains("^^") || s.contains('\0') || s.trim_start_matches('\u{feff}').starts_with("%&") { return false; }
    let source = s;
    while let Some(i) = s.find(['\\','%']) {
        s = &s[i..];
        if s.starts_with('%') {
            s = &s[s.find(['\r','\n']).unwrap_or(s.len())..];
            continue;
        }
        if let Some(rest) = s.strip_prefix(EMPTY_SHEET) { s = rest; continue; }
        // Lineae asks if Lua is defined here. It never executes Lua.
        if let Some(rest) = s.strip_prefix(CTEX_PROBE) {
            if !source[..source.len()-s.len()].ends_with(['\r','\n']) && source.len() != s.len() { return false; }
            if !rest.is_empty() && !rest.starts_with(['\r','\n']) { return false; }
            s = rest;
            continue;
        }
        s = &s[1..];
        let n = s.bytes().take_while(u8::is_ascii_alphabetic).count();
        if n == 0 {
            let Some(c) = s.chars().next() else { break };
            if !r"\%&$#_{}[]() ,;:!|/-~'".contains(c) { return false; }
            s = &s[1..];
            continue;
        }
        let name = &s[..n];
        s = &s[n..];
        let allowed = match name {
            "documentclass" => options(&mut s) && matches!(literal(&mut s), Some("article" |
                "book" | "report" | "letter" | "ctexart" | "ctexbook" | "ctexrep")),
            "usepackage" => options(&mut s) && literal(&mut s).is_some_and(|p| p.split(',').all(package)),
            "IfFontExistsTF" => installed_fallback(&mut s),
            "setCJKmainfont" | "setCJKsansfont" | "setCJKmonofont" => fallback_range(&mut s),
            "begin" | "end" => literal(&mut s).is_some_and(environment),
            "pagestyle" | "thispagestyle" => matches!(literal(&mut s), Some("plain" | "empty" | "headings" | "fancy")),
            "newtheorem" => {
                s = s.strip_prefix('*').unwrap_or(s);
                literal(&mut s).is_some_and(theorem)
            }
            // URL arguments can change how TeX reads %, so consume the
            // literal argument before looking for comments again.
            "href" | "url" | "nolinkurl" => literal(&mut s).is_some_and(|url|
                ["https://", "http://", "mailto:"].iter().any(|prefix| url.starts_with(prefix))
                && !url.contains(['\\', '{', '\n', '\r'])),
            // Only presentation hooks. Keep scanning the replacement body.
            "renewcommand" => matches!(literal(&mut s), Some(r"\arraystretch" | r"\proofname" |
                r"\headrulewidth" | r"\footrulewidth" | r"\labelenumi" | r"\labelenumii" |
                r"\labelenumiii" | r"\labelenumiv" | r"\labelitemi" | r"\labelitemii" |
                r"\labelitemiii" | r"\labelitemiv")),
            "input" | "include" => literal(&mut s).is_some_and(|path| resource(path, false, files)),
            "includegraphics" => options(&mut s) && literal(&mut s).is_some_and(|path| resource(path, true, files)),
            "attribute" | "mathsurround" => s.as_bytes().first().is_some_and(|c| c.is_ascii_digit() || *c == b'='),
            _ => typesetting(name),
        };
        if !allowed { return false; }
    }
    true
}

// A source-only update cannot change the already checked dependencies.
pub(super) fn ordinary_update<'a>(source: &str, files: impl Iterator<Item=(&'a str,&'a [u8])>) -> bool {
    ordinary(source, &files.collect())
}

pub(super) fn automatic<'a>(source: &str, files: impl Iterator<Item=(&'a str,&'a [u8])>) -> bool {
    let files: BTreeMap<_, _> = files.collect();
    ordinary(source, &files) && files.iter().all(|(path, bytes)| match path.rsplit_once('.').map(|(_, ext)| ext) {
        Some("tex") => std::str::from_utf8(bytes).is_ok_and(|s| ordinary(s, &files)),
        Some("png" | "jpg" | "jpeg" | "pdf") => true,
        _ => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn single(source: &str) -> bool { automatic(source, std::iter::empty()) }

    #[test]
    fn ordinary_lua_paper_and_edits_require_no_dialog() {
        let blank = include_str!("../default-writing-paper.tex");
        assert!(single(blank));
        assert!(single(&blank.replace(r"\thispagestyle{empty}\null", EMPTY_SHEET)));
        let typed = blank.replace(r"\null", r"\section{题目}
          \begin{enumerate}\item 费用 50\% % \directlua in a comment
          \item $\sqrt{\frac{\pi}{2}}$ \end{enumerate}
          \begin{tabular}{lr}A&B\\C&D\end{tabular}");
        assert!(single(&typed));
        assert!(single(r#"\IfFontExistsTF{SimSun}{\setCJKmainfont[CharRange={"3400,"9F98}]{SimSun}}{}"#));
        assert!(single(r"\begingroup\mathsurround=0pt\attribute123=8 $x$\endgroup"));
        assert!(single(r"\newtheorem*{lemma}{引理}\begin{lemma}正文\end{lemma}
            \renewcommand{\arraystretch}{1.2}\definecolor{leaf}{HTML}{447722}
            \url{https://example.org/abc%20test}\textcolor{leaf}{Link}"));
    }

    #[test]
    fn script_or_unresolved_input_needs_consent_even_after_a_clean_start() {
        for input in [r"\directlua{}", r"\latelua{}", r"\write18{}", r"\csname unknown\endcsname",
            r"\input{../other}", r"\input{no-file.tex}", r"\usepackage{custom}", r"\begin{luacode}",
            r"\section{Title \directlua{}}", r"\% \directlua{}", "% ignored\r\\directlua{}",
            r"\url{https://example.org/abc%20test}\directlua{}",
            r"\renewcommand{\arraystretch}{\directlua{}}", r"\renewcommand{\input}{x}",
            "^^", r"\documentclass{custom}", r"\usepackage[\directlua{}]{ctex}",
            r"\IfFontExistsTF{SimSun}{}{\directlua{}}", r"\setCJKmainfont{local.otf}"] {
            assert!(!single(input), "{input}");
            assert!(!ordinary_update(input, std::iter::empty()), "{input}");
        }
    }

    #[test]
    fn verify_the_project_and_each_replacement() {
        let main = r"\documentclass{ctexart}\usepackage{graphicx}\begin{document}
            \input{chapters/a}\includegraphics[width=.8\linewidth]{pic.png}\end{document}";
        let mut files = BTreeMap::from([("chapters/a.tex", b"abc".as_slice()), ("pic.png", b"PNG".as_slice())]);
        assert!(automatic(main, files.clone().into_iter()));
        assert!(ordinary_update(main, files.clone().into_iter()));
        for (path, data) in [("chapters/a.tex", br"\directlua{}".as_slice()), ("helper.lua", b""),
            ("article.cls", b""), ("other.tex", b"\xff"), ("override.sty", b"")] {
            let mut next = files.clone();
            next.insert(path, data);
            assert!(!automatic(main, next.into_iter()), "{path}");
        }
        files.remove("pic.png");
        assert!(!automatic(main, files.into_iter()));
    }
}
