"""Regenerate the current-paragraph fixture for styles, \\noindent and the
next paragraph.

Usage: python tests/tex-reference/paragraph-context.py

Each case compiles one XeLaTeX page with three paragraphs: an unindented
paragraph mixing bold, italic, monospaced runs and inline math, an indented
plain paragraph, and a short closing paragraph.  The fixture pins the engine's
line breaks, per-line baselines, parindent and the baseline of the next
paragraph at the class geometry, so the browser measurement can be compared
with the real engine instead of its own numbers.
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "tests" / "fixtures" / "paragraph-context" / "xelatex.json"
BUILD = ROOT / ".tmp" / "paragraph-context"

CASES = [
    ("article", "a4paper,12pt"),
    ("report", "a4paper,12pt"),
    ("book", "a4paper,12pt"),
    ("minimal", None),
    ("extarticle", "8pt"),
    ("extbook", "a4paper,8pt,twocolumn"),
]

# Only plain words without ambiguous hyphenation: the fixture is compared
# word by word with the browser's calibrated line breaker.
STYLED = (
    "Please examine how bold \\textbf{words stay aligned} and italic "
    "\\textit{shapes keep their width} plus monospaced "
    "\\texttt{inline code samples} remain faithful to the class line width. "
    "A second sentence adds enough ordinary text to force a third and a "
    "fourth line, so the current paragraph is measured without any "
    "horizontal indentation at its start."
)
INDENTED = (
    "The following paragraph keeps the class parindent at its opening line "
    "and adds enough ordinary text to wrap onto two more lines. Its baseline "
    "grid continues the same rhythm established above, and the closing "
    "sentence leaves a short final line for comparison."
)
FOLLOWING = "A short third paragraph closes the sample."

PROBES = r"""\makeatletter
\immediate\write\lineaelayout{textwidth=\the\textwidth}
\immediate\write\lineaelayout{columnwidth=\the\columnwidth}
\immediate\write\lineaelayout{parindent=\the\parindent}
\immediate\write\lineaelayout{baselineskip=\the\baselineskip}
\if@twocolumn
  \immediate\write\lineaelayout{twocolumn=1}
\else
  \immediate\write\lineaelayout{twocolumn=0}
\fi
\makeatother
"""


def source(cls, option):
    header = f"\\documentclass[{option}]{{{cls}}}\n" if option else f"\\documentclass{{{cls}}}\n"
    header += "\\newwrite\\lineaelayout\n\\immediate\\openout\\lineaelayout=\\jobname.layout\n"
    body = ("\\begin{document}\n\\pagestyle{empty}\n" + PROBES +
            "\n\\noindent " + STYLED + "\\par\n\n" + INDENTED + "\\par\n\n" +
            FOLLOWING + "\\par\n")
    return header + body + "\\end{document}\n"


def rows_of(page, parindent):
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
    # Paragraphs share one baseline grid, so the indented opening line is what
    # separates them: the first indented row starts a new paragraph.
    paragraphs = []
    left = min(row["left"] for row in result)
    for row in result:
        indented = row["left"] - left > parindent / 2
        if not paragraphs or indented:
            paragraphs.append([])
        paragraphs[-1].append(row)
    return paragraphs


def compile_case(cls, option):
    name = cls + "-" + (option or "default").replace(",", "+").replace(" ", "")
    cwd = BUILD / name
    cwd.mkdir(parents=True, exist_ok=True)
    (cwd / "main.tex").write_text(source(cls, option), encoding="utf8")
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
    with pymupdf.open(cwd / "main.pdf") as pdf:
        if len(pdf) != 1:
            raise RuntimeError(f"{name}: expected one page, got {len(pdf)}")
        paragraphs = rows_of(pdf[0], params["parindent"])
    if len(paragraphs) != 3:
        raise RuntimeError(f"{name}: expected three paragraphs, got {len(paragraphs)}")
    return {"class": cls, "options": option, "params": params,
            "paragraphs": [{"source": text, "rows": rows}
                           for text, rows in zip((STYLED, INDENTED, FOLLOWING), paragraphs)]}


def main():
    version = subprocess.run(["xelatex", "--version"], stdout=subprocess.PIPE, check=True)\
        .stdout.decode(errors="replace").splitlines()[0].strip()
    if BUILD.exists():
        shutil.rmtree(BUILD)
    cases = {}
    for cls, option in CASES:
        result = compile_case(cls, option)
        key = cls + "-" + (option or "default").replace(",", "+").replace(" ", "")
        cases[key] = result
        p = result["params"]
        print(f"{key}: tw={p['textwidth']} cw={p['columnwidth']} pi={p['parindent']} "
              f"bs={p['baselineskip']} paragraphs=" +
              ",".join(str(len(part["rows"])) for part in result["paragraphs"]))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"engine": "xelatex", "version": version, "cases": cases},
                              ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
