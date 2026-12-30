"""Compare a reference LuaLaTeX PDF with a settled Folio PDF (requires PyMuPDF)."""
import argparse
import csv
import sys
from itertools import zip_longest

import pymupdf


def compare(reference, candidate, output):
    report = csv.writer(output, lineterminator="\n")
    report.writerow(("page", "page_box_equal", "text_equal", "dpi",
                     "lualatex_pixels_md5", "folio_pixels_md5", "pixels_equal"))
    matched = True
    with pymupdf.open(reference) as expected, pymupdf.open(candidate) as actual:
        if not len(expected):
            raise ValueError("Empty reference")
        for index, (left, right) in enumerate(zip_longest(expected, actual), 1):
            if left is None or right is None:
                report.writerow((index, False, False, "", "", "", False))
                matched = False
                continue
            box = left.rect == right.rect
            text = left.get_text() == right.get_text()
            for dpi in (144, 288):
                # Rasterize only one page at a time. Never write page content.
                a = left.get_pixmap(dpi=dpi).digest.hex()
                b = right.get_pixmap(dpi=dpi).digest.hex()
                report.writerow((index, box, text, dpi, a, b, a == b))
                if not (box and text and a == b):
                    matched = False
    return matched


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference")
    parser.add_argument("candidate")
    args = parser.parse_args()
    sys.exit(0 if compare(args.reference, args.candidate, sys.stdout) else 1)
