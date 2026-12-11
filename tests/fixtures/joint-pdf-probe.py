"""Optional PyMuPDF probe for the step 15 joint matrix. Prints one JSON object
for every PDF in the directory: page labels, outlines, annotations, fonts,
Unicode text, and validity of every glyph box."""
import glob, json, math, os, sys

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

try:
    import pymupdf
except Exception as error:  # pragma: no cover - reported by the caller
    print(json.dumps({"error": str(error)}))
    sys.exit(0)

directory = sys.argv[1]
result = {}
for path in sorted(glob.glob(os.path.join(directory, "*.pdf"))):
    doc = pymupdf.open(path)
    pages = []
    for page in doc:
        media = list(page.mediabox)
        crop = list(page.cropbox)
        glyphs = 0
        glyphs_valid = True
        fonts = sorted({font[3] for font in page.get_fonts(full=True)})
        for block in page.get_text("rawdict").get("blocks", []):
            for line in block.get("lines", []):
                for span in line.get("spans", []):
                    for char in span.get("chars", []):
                        glyphs += 1
                        box = char.get("bbox")
                        if not box or not all(math.isfinite(value) for value in box):
                            glyphs_valid = False
                            continue
                        if box[0] < min(media[0], crop[0]) - 1 or box[1] < min(media[1], crop[1]) - 1 or \
                           box[2] > max(media[2], crop[2]) + 1 or box[3] > max(media[3], crop[3]) + 1:
                            glyphs_valid = False
        annots = []
        try:
            for link in page.get_links():
                rect = link.get("from")
                rect = [rect.x0, rect.y0, rect.x1, rect.y1] if hasattr(rect, "x0") else [0, 0, 0, 0]
                annots.append({"type": str(link.get("kind", link.get("type", "link"))),
                               "rect": rect,
                               "page": link.get("page")})
        except Exception:
            pass
        pages.append({
            "width": page.rect.width, "height": page.rect.height,
            "rotation": page.rotation, "mediaBox": media, "cropBox": crop,
            "label": page.get_label(), "text": page.get_text(),
            "fonts": fonts, "glyphs": glyphs, "glyphsValid": glyphs_valid,
            "annots": annots,
        })
    outlines = [{"level": level, "title": title, "page": page_number}
                for level, title, page_number in doc.get_toc(simple=True)]
    result[os.path.basename(path)] = {
        "pages": pages,
        "labels": doc.get_page_labels(),
        "outlines": outlines,
    }
    doc.close()
print(json.dumps(result, ensure_ascii=False))


