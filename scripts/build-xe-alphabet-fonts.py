"""Build the approved XeLaTeX script fonts from a TeX Live installation."""

from hashlib import sha256
import json
from pathlib import Path
import re
import string
import subprocess
import sys

from fontTools import t1Lib
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.tfmLib import TFM


UNITS = 8192
FACES = {
    "rsfs5": "Lineae Script Five",
    "rsfs7": "Lineae Script Seven",
    "rsfs10": "Lineae Script Ten",
    "BOONDOX-r-cal": "Lineae Script Calligraphic Regular",
    "BOONDOX-b-cal": "Lineae Script Calligraphic Bold",
    "BOONDOX-r-calo": "Lineae Script Calligraphic Oblique Reduced Regular",
    "BOONDOX-b-calo": "Lineae Script Calligraphic Oblique Reduced Bold",
    "dutchcal-r": "Lineae Script Round Regular",
    "dutchcal-b": "Lineae Script Round Bold",
}
OUTLINES = {
    "rsfs5.pfb": "b00533850eeb81e23fe8457c9e2c74eceda33aa2eacc03b5527d39dafc98d454",
    "rsfs7.pfb": "3bf8d640e357b56c2c453f9a58666c4ba162abca2c5f1bcb7164bd8c77d3f5e0",
    "rsfs10.pfb": "60ba5026b2feb5cac34615abbcaaa4e9746b43c1f9ad9c0a81b97fa60ac69a26",
    "zxxrw8a.pfb": "2be690f541f9ba19a13208b33bce31b43527b53d1de2ff81d7c2ce41408d680d",
    "zxxbw8a.pfb": "9632b43cc7541aedc7e59092e282518ccafc39e4d754411406157c2ef28fcfcf",
    "DutchCalReg.pfb": "94984557727c90b81f586c6e5543bd9b99953bbb2a2dc274d478b633baa2e8e0",
    "DutchCalBold.pfb": "10e7254e88b1d234c2ca638e01d6bcb5de9150cf8a0dc681e999eff998c5d652",
}


def tex_file(name):
    result = subprocess.run(["kpsewhich", name], capture_output=True, text=True)
    return result.stdout.strip() or None


def convert_slot(form, number):
    return ord(number) if form == "C" else int(number, 8 if form == "O" else 10)


def virtual_glyphs(tfm, letters):
    vf = tex_file(tfm.stem + ".vf")
    if not vf:
        return {letter: (tfm.stem, ord(letter), 0, 0) for letter in letters}
    vpl = subprocess.check_output(["vftovp", vf, str(tfm)], text=True)
    if any(float(scale) != 1 for scale in re.findall(r"\(FONTAT R ([^)]+)\)", vpl)):
        raise ValueError(f"{tfm.name}: unsupported virtual font scale")
    fonts = dict(re.findall(r"^\(MAPFONT D (\d+)\n +\(FONTNAME ([^ )]+)\)", vpl, re.M))
    glyphs = {}
    for form, number, character in re.findall(
        r"^\(CHARACTER ([COD]) (\S+)\n(.*?)(?=^\(|\Z)", vpl, re.M | re.S
    ):
        letter = chr(convert_slot(form, number))
        if letter not in letters:
            continue
        font, x, y, operations = "0", 0, 0, []
        body = character.split("(MAP\n", 1)[1]
        for action, kind, operand in re.findall(r"\(([A-Z]+) ([RCOD]) ([^ )]+)\)", body):
            if action == "SELECTFONT":
                font = operand
            elif action == "MOVERIGHT":
                x += float(operand)
            elif action == "MOVEDOWN":
                y -= float(operand)
            elif action == "SETCHAR":
                operations.append((fonts[font], convert_slot(kind, operand), x, y))
            else:
                raise ValueError(f"{tfm.name} {letter}: unsupported virtual command {action}")
        if len(operations) != 1:
            raise ValueError(f"{tfm.name} {letter}: expected one drawn glyph")
        glyphs[letter] = operations[0]
    if glyphs.keys() != set(letters):
        raise ValueError(f"{tfm.name}: virtual font has missing alphabet slots")
    return glyphs


def load_outline(face, font_map, sources):
    # Use the same face and horizontal shear that xdvipdfmx uses for the VF.
    row = font_map.get(face, "")
    programs = re.findall(r"<<?([^ ]+\.pfb)", row)
    if len(programs) != 1 or ".enc" in row:
        raise ValueError(f"{face}: unsupported Type 1 map {row!r}")
    slant = re.search(r'([-.\d]+) SlantFont', row)
    source = programs[0]
    if source not in sources:
        path = Path(tex_file(source))
        if sha256(path.read_bytes()).hexdigest() != OUTLINES.get(source):
            raise ValueError(f"{source}: the outline differs from the reviewed distribution")
        sources[source] = t1Lib.T1Font(path)
    return sources[source], float(slant[1]) if slant else 0


def build_face(output, face, name, font_map, sources):
    rsfs = face.startswith("rsfs")
    tfm_path = Path(tex_file(face + ".tfm"))
    tfm = TFM(tfm_path)
    letters = string.ascii_uppercase if rsfs else string.ascii_letters
    slots = set(map(ord, letters))
    for rules in (tfm.kerning, tfm.ligatures):
        if any(left in slots and slots.intersection(right) for left, right in rules.items()):
            raise ValueError(f"{face}: the browser path needs alphabet pair shaping")
    outline_slots = virtual_glyphs(tfm_path, letters)
    glyphs, advances, metrics = {}, {}, {}
    advances[".notdef"] = (0, 0)
    glyphs[".notdef"] = T2CharStringPen(0, None).getCharString()
    notices = set()
    for letter, (base, slot, x, y) in outline_slots.items():
        font, slant = load_outline(base, font_map, sources)
        glyph_set = font.getGlyphSet()
        glyph = glyph_set[font["Encoding"][slot]]
        if font["FontMatrix"] != [0.001, 0, 0, 0.001, 0, 0]:
            raise ValueError(f"{base}: unsupported Type 1 FontMatrix")
        record = tfm.chars[ord(letter)]
        width = round(record["width"] * UNITS)
        scale = UNITS / 1000
        transform = (scale, 0, slant * scale, scale, x * UNITS, y * UNITS)
        pen = T2CharStringPen(width, glyph_set)
        bounds = BoundsPen(glyph_set)
        glyph.draw(TransformPen(pen, transform))
        glyph.draw(TransformPen(bounds, transform))
        if not bounds.bounds:
            raise ValueError(f"{base}: missing outline for {letter}")
        glyphs[letter] = pen.getCharString()
        advances[letter] = width, round(bounds.bounds[0])
        metrics[letter] = [record.get(key, 0) for key in ("depth", "height", "italic", "width")]
        info = font["FontInfo"]
        notices.update(info[key] for key in ("Copyright", "Notice") if key in info)
    license_description = "RSFS terms, see RSFS-LICENSE.txt" if rsfs else "SIL Open Font License 1.1"
    ps_name = name.replace(" ", "-")
    builder = FontBuilder(UNITS, isTTF=False)
    builder.font.recalcTimestamp = False
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap({ord(letter): letter for letter in letters})
    builder.setupCFF(ps_name, {"FullName": name, "FamilyName": name, "Weight": "Regular"}, glyphs, {})
    builder.setupHorizontalMetrics(advances)
    builder.setupHorizontalHeader(ascent=UNITS, descent=-UNITS // 3)
    builder.setupNameTable({
        "familyName": name, "styleName": "Regular", "uniqueFontIdentifier": ps_name,
        "fullName": name, "psName": ps_name, "version": "Version 1.0",
        "copyright": "\n".join(sorted(notices)), "licenseDescription": license_description,
    })
    builder.setupOS2(sTypoAscender=UNITS, sTypoDescender=-UNITS // 3,
                     usWinAscent=UNITS, usWinDescent=UNITS // 3)
    builder.setupPost()
    builder.font["head"].created = builder.font["head"].modified = 3650000000
    builder.save(output / (face + ".otf"))
    return {"name": name, "glyphs": metrics}


def main(output):
    output.mkdir(parents=True, exist_ok=True)
    fd = Path(tex_file("pdftex.map"))
    font_map = {line.split()[0]: line for line in fd.read_text(encoding="latin-1").splitlines()
                if line and not line.startswith(("%", " "))}
    sources = {}
    metrics = {face: build_face(output, face, name, font_map, sources) for face, name in FACES.items()}
    (output / "metrics.json").write_text(json.dumps(metrics, sort_keys=True, separators=(",", ":")) + "\n",
                                         encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
