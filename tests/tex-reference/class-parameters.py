"""Regenerate the six-class XeLaTeX parameter fixture.

Usage: python tests/tex-reference/class-parameters.py

Every class/size case is compiled with real XeLaTeX, which reports the active
size/baselineskip/parindent and the \large..\Huge values. Representative cases
also contain one English, one Chinese and one mixed paragraph per page so the
fixture pins the engine's line breaks, per-line baselines and paragraph height.
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "tests" / "fixtures" / "class-parameters" / "xelatex.json"
BUILD = ROOT / ".tmp" / "class-parameters"

SIZES = {
    "article": [None, "10pt", "11pt", "12pt", "9pt"],
    "report": [None, "10pt", "11pt", "12pt"],
    "book": [None, "10pt", "11pt", "12pt"],
    "minimal": [None, "12pt"],
    "extarticle": [None, "8pt", "9pt", "10pt", "11pt", "12pt", "14pt", "17pt", "20pt"],
    "extbook": [None, "8pt", "9pt", "10pt", "11pt", "12pt", "14pt", "17pt", "20pt"],
}
# Cases that also carry the paragraph samples. They cover every class at its
# default plus the sizes named by D161, D210 and D211.
PARAGRAPHS = {("article", None), ("article", "9pt"), ("report", None), ("book", None),
              ("minimal", None), ("minimal", "12pt"), ("extarticle", None),
              ("extarticle", "12pt"), ("extbook", None), ("extbook", "8pt")}

TEXTS = {
    "en": "The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs. "
          "How vexingly quick daft zebras jump! Sphinx of black quartz, judge my vow.",
    "zh": "中文排版测试段落用于检查当前段落的断行与基线位置。汉字之间的标点压缩和行首行尾禁则由真实排版引擎决定，编辑器只读取当前段落的行盒参数。",
    "mixed": "中文 mixed Latin $x+1$ 与行内公式 $a_b$ 一起出现在同一段落中，用于检查中英混排的断行、标点和基线。",
    "styles": r"\textbf{Bold} \textit{Italic} \texttt{Monospace} \textrm{Roman} baseline.",
}

PROBES = r"""\makeatletter
\typeout{LINEAE-NORMAL:\f@size,\the\baselineskip,\the\parindent}
\ifdefined\large{\large\typeout{LINEAE-LARGE:\f@size,\the\baselineskip,\the\parindent}}\fi
\ifdefined\Large{\Large\typeout{LINEAE-LARGE2:\f@size,\the\baselineskip,\the\parindent}}\fi
\ifdefined\huge{\huge\typeout{LINEAE-HUGE:\f@size,\the\baselineskip,\the\parindent}}\fi
\ifdefined\Huge{\Huge\typeout{LINEAE-HUGE2:\f@size,\the\baselineskip,\the\parindent}}\fi
\makeatother
"""


def source(cls, option, paragraphs):
    header = f"\\documentclass[{option}]{{{cls}}}\n" if option else f"\\documentclass{{{cls}}}\n"
    if paragraphs:
        header += "\\usepackage{xeCJK}\n\\setCJKmainfont{FandolSong-Regular.otf}\n"
    body = "\\begin{document}\n\\pagestyle{empty}\n" + PROBES
    if paragraphs:
        body += "\n\\noindent " + TEXTS["en"] + "\\par\\newpage\n"
        body += "\n\\noindent " + TEXTS["zh"] + "\\par\\newpage\n"
        body += "\n\\noindent " + TEXTS["mixed"] + "\\par\\newpage\n"
        body += "\n\\noindent " + TEXTS["styles"] + "\\par\n"
    else:
        body += "\n\\null\n"
    return header + body + "\\end{document}\n"


def rows_of(page):
    spans = [span for block in page.get_text("dict")["blocks"] for line in block.get("lines", [])
             for span in line["spans"] if span["text"].strip()]
    rows = []
    for span in sorted(spans, key=lambda s: s["bbox"][1]):
        top, bottom = span["bbox"][1], span["bbox"][3]
        row = next((item for item in rows
                    if min(bottom, item["bottom"]) - max(top, item["top"]) > 0.3 * min(bottom - top, item["bottom"] - item["top"])),
                   None)
        if row is None:
            row = {"top": top, "bottom": bottom, "spans": []}
            rows.append(row)
        row["top"] = min(row["top"], top)
        row["bottom"] = max(row["bottom"], bottom)
        row["spans"].append(span)
    result = []
    for row in sorted(rows, key=lambda item: item["top"]):
        row["spans"].sort(key=lambda span: span["bbox"][0])
        # A subscript or the run after inline math can carry a shifted span
        # origin; the line's baseline is where most of its runs sit.
        count = {}
        for span in row["spans"]:
            y = round(span["origin"][1], 3)
            count[y] = count.get(y, 0) + 1
        result.append({
            "text": "".join(span["text"] for span in row["spans"]),
            "baseline": max(count, key=count.get),
            "size": round(max(span["size"] for span in row["spans"]), 3),
            "fonts": sorted({span["font"] for span in row["spans"]}),
        })
    return result


def compile_case(cls, option, paragraphs):
    name = cls + "-" + (option or "default")
    cwd = BUILD / name
    cwd.mkdir(parents=True, exist_ok=True)
    (cwd / "main.tex").write_text(source(cls, option, paragraphs), encoding="utf8")
    run = subprocess.run(["xelatex", "-interaction=nonstopmode", "-halt-on-error", "main.tex"],
                         cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120)
    if run.returncode:
        raise RuntimeError(f"{name}: xelatex exit {run.returncode}\n{run.stdout.decode(errors='replace')[-3000:]}")
    log = (cwd / "main.log").read_text(errors="replace")
    params = {}
    for match in re.finditer(r"^LINEAE-(NORMAL|LARGE|LARGE2|HUGE|HUGE2):([\d.]+),([\d.]+)pt,([\d.]+)pt",
                             log, re.M):
        key = {"NORMAL": "normal", "LARGE": "large", "LARGE2": "Large", "HUGE": "huge", "HUGE2": "Huge"}[match[1]]
        params[key] = {"size": float(match[2]), "baseline": float(match[3]), "indent": float(match[4])}
    warnings = []
    lines = log.splitlines()
    for index, line in enumerate(lines):
        if "Unused global option" in line:
            warnings.append(" ".join(part.strip() for part in lines[index:index + 2]))
    pages = {}
    if paragraphs:
        with pymupdf.open(cwd / "main.pdf") as pdf:
            if len(pdf) != 4:
                raise RuntimeError(f"{name}: expected 4 paragraph pages, got {len(pdf)}")
            for key, page in zip(("en", "zh", "mixed", "styles"), pdf):
                rows = rows_of(page)
                boxes = [span["bbox"] for block in page.get_text("dict")["blocks"]
                         for line in block.get("lines", []) for span in line["spans"] if span["text"].strip()]
                pages[key] = {
                    "source": TEXTS[key],
                    "rows": rows,
                    "top": round(min(box[1] for box in boxes), 3),
                    "bottom": round(max(box[3] for box in boxes), 3),
                }
    return {"options": option, "params": params, "warnings": warnings, **({"pages": pages} if pages else {})}


def main():
    version = subprocess.run(["xelatex", "--version"], stdout=subprocess.PIPE, check=True)\
        .stdout.decode(errors="replace").splitlines()[0].strip()
    if BUILD.exists():
        shutil.rmtree(BUILD)
    classes = {}
    paragraphs = {}
    for cls, options in SIZES.items():
        classes[cls] = {}
        for option in options:
            result = compile_case(cls, option, (cls, option) in PARAGRAPHS)
            key = option or "default"
            classes[cls][key] = {"options": option, "params": result["params"], "warnings": result["warnings"]}
            if "pages" in result:
                paragraphs[f"{cls}-{key}"] = {"class": cls, "options": option, "pages": result["pages"]}
            print(f"{cls} {key}: {result['params'].get('normal')}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"engine": "xelatex", "version": version, "classes": classes,
                               "paragraphs": paragraphs}, ensure_ascii=False, indent=2) + "\n",
                   encoding="utf8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
