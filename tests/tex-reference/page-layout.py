"""Regenerate the six-class XeLaTeX page-geometry fixture.

Usage: python tests/tex-reference/page-layout.py

Every case is compiled with real XeLaTeX; the document writes the class page
dimensions (paper, text block, column and margin registers) from the running
engine to a side file.  Representative cases also carry one long English, one
Chinese and one CJK-Latin paragraph per page so the fixture pins the engine's
line width, line breaks, per-line baselines and paragraph ink height at that
geometry.
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "tests" / "fixtures" / "page-layout" / "xelatex.json"
BUILD = ROOT / ".tmp" / "page-layout"

# The D rows of block 1A that name a paper, orientation, column count or side
# combination, plus one control case per class.
CASES = [
    ("article", None), ("article", "10pt"), ("article", "11pt"), ("article", "12pt"),
    ("article", "a4paper"), ("article", "a4paper,10pt"), ("article", "a4paper,11pt"),
    ("article", "a4paper,12pt"), ("article", "a4paper,oneside"),
    ("article", "a4paper,12pt,twoside"), ("article", "a4paper,10pt,twoside"),
    ("article", "a4paper,twocolumn"), ("article", "a4paper,12pt,twocolumn,twoside"),
    ("article", "a4paper,landscape"), ("article", "a5paper"),
    ("article", "letterpaper,11pt"), ("article", "letterpaper,12pt"),
    ("article", "letterpaper,12pt,onecolumn"), ("article", "letterpaper,12pt,twoside"),
    ("article", "12pt,twoside"),
    ("article", "twocolumn"), ("article", "twocolumn,twoside"),
    ("report", None), ("report", "a4paper"), ("report", "a4paper,10pt"),
    ("report", "a4paper,12pt"), ("report", "a4paper,12pt,oneside,fleqn"),
    ("book", None), ("book", "a4paper"), ("book", "a4paper,12pt"), ("book", "12pt"),
    ("book", "12pt,a4paper"), ("book", "a4paper,12pt,oneside"), ("book", "10pt"),
    ("book", "a4paper,twocolumn"),
    ("minimal", None),
    ("extarticle", None), ("extarticle", "8pt"), ("extarticle", "12pt"),
    ("extarticle", "14pt"), ("extarticle", "17pt"), ("extarticle", "20pt"),
    ("extarticle", "a4paper,8pt"),
    ("extbook", None), ("extbook", "12pt"), ("extbook", "a4paper,17pt"),
    ("extbook", "a4paper,8pt,twocolumn"),
]
# Cases that also carry the paragraph samples.  They cover every class and each
# supported paper/orientation/column/side shape named by the audit.
PARAGRAPHS = {
    ("article", "a4paper"), ("article", "a4paper,twocolumn"), ("article", "a5paper"),
    ("article", "a4paper,landscape"), ("article", "letterpaper,12pt,twoside"),
    ("report", "a4paper,12pt"), ("book", "a4paper,12pt"), ("minimal", None),
    ("extarticle", "8pt"), ("extbook", "a4paper,8pt,twocolumn"),
}

TEXTS = {
    "en": "The quick brown fox jumps over the lazy dog, while pack my box with five dozen "
          "liquor jugs. How vexingly quick daft zebras jump! Sphinx of black quartz, judge my "
          "vow. We promptly judged antique ivory buckles for the next prize, and a very bad "
          "quack might jinx zippy fowls. Additional punctuation, commas; semicolons---and "
          "parentheses (like these) must not confuse the breaker. Inline math $x+1$ and "
          "$a^2+b^2=c^2$ joins the same paragraph as ordinary text.",
    "zh": "中文排版测试段落用于检查当前段落的断行与基线位置。汉字之间的标点压缩和行首行尾"
          "禁则由真实排版引擎决定，编辑器只读取当前段落的行盒参数。这一段需要足够长，以便在"
          "不同纸型和栏宽下都产生多行断行；同时加入行内公式 $x+1$ 与 $a_b$，检查混排时的"
          "断行位置、标点间距和基线是否一致。标点符号，包括逗号、句号。问号？感叹号！以及"
          "括号（例如这样）都应参与禁则处理，不能出现孤立的行首标点，也不能丢失任何字符。",
    "mixed": "中文 mixed Latin $x+1$ 与行内公式 $a_b$ 一起出现在同一段落中，用于检查中英"
             "混排的断行、标点和基线。The editor only reads the current paragraph's line box "
             "parameters while real XeLaTeX decides the line breaks; this long paragraph mixes "
             "English words, 中文词语、标点，以及 $c^2=a^2+b^2$ 这样的行内数学，确保每一行"
             "都同时包含 CJK 与 Latin 文本，便于对比不同纸型、方向和栏数下的断行与总高。",
}

PROBES = r"""\makeatletter
\immediate\write\lineaelayout{paperwidth=\the\paperwidth}
\immediate\write\lineaelayout{paperheight=\the\paperheight}
\immediate\write\lineaelayout{textwidth=\the\textwidth}
\immediate\write\lineaelayout{textheight=\the\textheight}
\immediate\write\lineaelayout{columnwidth=\the\columnwidth}
\immediate\write\lineaelayout{columnsep=\the\columnsep}
\immediate\write\lineaelayout{oddsidemargin=\the\oddsidemargin}
\immediate\write\lineaelayout{evensidemargin=\the\evensidemargin}
\immediate\write\lineaelayout{topmargin=\the\topmargin}
\immediate\write\lineaelayout{headheight=\the\headheight}
\immediate\write\lineaelayout{headsep=\the\headsep}
\immediate\write\lineaelayout{topskip=\the\topskip}
\immediate\write\lineaelayout{footskip=\the\footskip}
\immediate\write\lineaelayout{parindent=\the\parindent}
\immediate\write\lineaelayout{linewidth=\the\linewidth}
\if@twoside
  \immediate\write\lineaelayout{twoside=1}
\else
  \immediate\write\lineaelayout{twoside=0}
\fi
\if@twocolumn
  \immediate\write\lineaelayout{twocolumn=1}
\else
  \immediate\write\lineaelayout{twocolumn=0}
\fi
\immediate\closeout\lineaelayout
\makeatother
"""


def source(cls, option, paragraphs):
    header = f"\\documentclass[{option}]{{{cls}}}\n" if option else f"\\documentclass{{{cls}}}\n"
    if paragraphs:
        header += "\\usepackage{xeCJK}\n\\setCJKmainfont{FandolSong-Regular.otf}\n"
    header += "\\newwrite\\lineaelayout\n\\immediate\\openout\\lineaelayout=\\jobname.layout\n"
    body = "\\begin{document}\n\\pagestyle{empty}\n" + PROBES
    if paragraphs:
        body += "\n" + TEXTS["en"] + "\\par\\clearpage\n"
        body += "\n" + TEXTS["zh"] + "\\par\\clearpage\n"
        body += "\n" + TEXTS["mixed"] + "\\par\n"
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
            row = {"top": top, "bottom": bottom, "left": span["bbox"][0], "right": span["bbox"][2], "spans": []}
            rows.append(row)
        row["top"] = min(row["top"], top)
        row["bottom"] = max(row["bottom"], bottom)
        row["left"] = min(row["left"], span["bbox"][0])
        row["right"] = max(row["right"], span["bbox"][2])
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
            "left": round(row["left"], 3),
            "right": round(row["right"], 3),
            "top": round(row["top"], 3),
            "bottom": round(row["bottom"], 3),
        })
    return result


def compile_case(cls, option, paragraphs):
    name = cls + "-" + (option or "default").replace(",", "+").replace(" ", "")
    cwd = BUILD / name
    cwd.mkdir(parents=True, exist_ok=True)
    (cwd / "main.tex").write_text(source(cls, option, paragraphs), encoding="utf8")
    run = subprocess.run(["xelatex", "-interaction=nonstopmode", "-halt-on-error", "main.tex"],
                         cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120)
    if run.returncode:
        raise RuntimeError(f"{name}: xelatex exit {run.returncode}\n{run.stdout.decode(errors='replace')[-3000:]}")
    params = {}
    for line in (cwd / "main.layout").read_text(errors="replace").splitlines():
        match = re.match(r"^([a-z]+)=(-?[\d.]+)(pt)?$", line.strip())
        if not match:
            continue
        value = float(match.group(2))
        params[match.group(1)] = round(value, 5) if match.group(3) else int(value)
    pages = {}
    if paragraphs:
        with pymupdf.open(cwd / "main.pdf") as pdf:
            if len(pdf) != 3:
                raise RuntimeError(f"{name}: expected 3 paragraph pages, got {len(pdf)}")
            for key, page in zip(("en", "zh", "mixed"), pdf):
                rows = rows_of(page)
                pages[key] = {
                    "source": TEXTS[key],
                    "rows": rows,
                    "top": round(min(row["top"] for row in rows), 3),
                    "bottom": round(max(row["bottom"] for row in rows), 3),
                }
    return {"class": cls, "options": option, "params": params,
            **({"pages": pages} if pages else {})}


def main():
    version = subprocess.run(["xelatex", "--version"], stdout=subprocess.PIPE, check=True)\
        .stdout.decode(errors="replace").splitlines()[0].strip()
    if BUILD.exists():
        shutil.rmtree(BUILD)
    cases = {}
    paragraphs = {}
    for cls, option in CASES:
        result = compile_case(cls, option, (cls, option) in PARAGRAPHS)
        key = cls + "-" + (option or "default").replace(",", "+").replace(" ", "")
        cases[key] = result
        if "pages" in result:
            paragraphs[key] = result
        p = result["params"]
        print(f"{key}: tw={p['textwidth']} th={p['textheight']} cw={p['columnwidth']} "
              f"om={p['oddsidemargin']} em={p['evensidemargin']} tm={p['topmargin']} pi={p['parindent']}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"engine": "xelatex", "version": version,
                               "cases": cases, "paragraphs": paragraphs},
                              ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
