"""Build the approved XeLaTeX mathematical fonts from a TeX Live installation."""

from hashlib import sha256
import json
from pathlib import Path
import re
import string
import subprocess
import sys
from tempfile import TemporaryDirectory
from xml.etree import ElementTree

from fontTools import t1Lib
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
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
    "urwchancal": "Lineae Chancery Calligraphic",
    "urwchancal-115": "Lineae Chancery Calligraphic Scaled",
    "cmmib5": "Lineae Bold Math Italic Five",
    "cmmib6": "Lineae Bold Math Italic Six",
    "cmmib7": "Lineae Bold Math Italic Seven",
    "cmmib8": "Lineae Bold Math Italic Eight",
    "cmmib10": "Lineae Bold Math Italic Ten",
    "cmbx5": "Lineae Bold Math Roman Five",
    "cmbx6": "Lineae Bold Math Roman Six",
    "cmbx7": "Lineae Bold Math Roman Seven",
    "cmbx8": "Lineae Bold Math Roman Eight",
    "cmbx10": "Lineae Bold Math Roman Ten",
    "cmbx12": "Lineae Bold Math Roman Twelve",
    "cmbsy5": "Lineae Bold Math Symbols Five",
    "cmbsy6": "Lineae Bold Math Symbols Six",
    "cmbsy7": "Lineae Bold Math Symbols Seven",
    "cmbsy8": "Lineae Bold Math Symbols Eight",
    "cmbsy10": "Lineae Bold Math Symbols Ten",
    "cmex-pmb-display": "Lineae Overprinted Operators Display",
    "cmex-pmb-text": "Lineae Overprinted Operators Text",
    "cmex-pmb-script": "Lineae Overprinted Operators Script",
    "cmex-pmb-scriptscript": "Lineae Overprinted Operators Small Script",
    "cmex7-pmb-script": "Lineae Overprinted Operators AMS Script",
    "cmex10-extension": "Lineae Math Extension Ten",
    "cmex7-extension": "Lineae Math Extension Seven",
    "dsrom8": "Lineae Double Struck Roman Eight",
    "dsrom10": "Lineae Double Struck Roman Ten",
    "dsrom12": "Lineae Double Struck Roman Twelve",
    "dsss8": "Lineae Double Struck Sans Eight",
    "dsss10": "Lineae Double Struck Sans Ten",
    "dsss12": "Lineae Double Struck Sans Twelve",
    "bbold5": "Lineae Blackboard Bold Five",
    "bbold6": "Lineae Blackboard Bold Six",
    "bbold7": "Lineae Blackboard Bold Seven",
    "bbold8": "Lineae Blackboard Bold Eight",
    "bbold10": "Lineae Blackboard Bold Ten",
    "bbold12": "Lineae Blackboard Bold Twelve",
}
OUTLINES = {
    "cmmib6.pfb": "73a26cbc9db541823dee42dac89446b6d3b7e95f6f5cd20dda121b5e3dcc94f4",
    "cmmib8.pfb": "46125aef54fc4ff14c8a8e1a9d3a5bb2a50bad681fb483e3ca314fbf39e5eb38",
    "cmbx6.pfb": "1ceb3ea37367394e911a94e4d4b7d5ab3dcefcf19c0c607568951c57385ee394",
    "cmbx8.pfb": "fe99cd3dcadd182a24b86e593e56d2e900c992311218c43779f858ed6e1c3b31",
    "cmbx12.pfb": "c838238f31d86a9f198873dfaf501601a4fc966845b9c59e7dc251c4e85d1f1f",
    "cmbsy6.pfb": "7767d3ee98b8ebf33e3636aa2542a5d0c8a1b019255a06f21c039a938445dd07",
    "cmbsy8.pfb": "d16c68314f9c9405fb936a9c54a6f0b5777b7772718a02d98628f93a40b68e10",
    "cmex10.pfb": "791b31aa1db8608d0144b3a40fc0fe53383a60f6b00d0e8fd9f06ac4a11df8cb",
    "cmex7.pfb": "df327fc28dc3ce615dc91399f335ec2e1e646e34929936be16836875d5ffaf54",
    "uzcmi8a.pfb": "12a874c6c20887d5a64c569ebd58f02907a63c36906485ec376dc6223f859f01",
    "rsfs5.pfb": "b00533850eeb81e23fe8457c9e2c74eceda33aa2eacc03b5527d39dafc98d454",
    "rsfs7.pfb": "3bf8d640e357b56c2c453f9a58666c4ba162abca2c5f1bcb7164bd8c77d3f5e0",
    "rsfs10.pfb": "60ba5026b2feb5cac34615abbcaaa4e9746b43c1f9ad9c0a81b97fa60ac69a26",
    "zxxrw8a.pfb": "2be690f541f9ba19a13208b33bce31b43527b53d1de2ff81d7c2ce41408d680d",
    "zxxbw8a.pfb": "9632b43cc7541aedc7e59092e282518ccafc39e4d754411406157c2ef28fcfcf",
    "DutchCalReg.pfb": "94984557727c90b81f586c6e5543bd9b99953bbb2a2dc274d478b633baa2e8e0",
    "DutchCalBold.pfb": "10e7254e88b1d234c2ca638e01d6bcb5de9150cf8a0dc681e999eff998c5d652",
    "cmmib5.pfb": "8e6ae2dc30a733de40ae65fc83466226027a67419c00f8287d78c9e470b56e1c",
    "cmmib7.pfb": "a549852af2f5fc02fdd64b0b40ddec91936f61630f130e0e7be8ebc809463cc8",
    "cmmib10.pfb": "6cecc91b2c53569dc3c8ce12211e2252e80eb5d8709f1f1ddae67cb31c96f6a4",
    "cmbx5.pfb": "4e99bb2f3ebe368073de2685562f5adf7f43358de406f0d2b4b601ef5f7a566c",
    "cmbx7.pfb": "5e6cd2a9ac9933dd764c41fcfc5097bf1cb3bf1f697438eb4c344b9510630974",
    "cmbx10.pfb": "ca41102968b817bf6e8b22fd6de205ca23bf5088218511cce0c8129e1577cb70",
    "cmbsy5.pfb": "65be796f0db8c0d0b29859a28332aaf0861b931ad25a4c0ef94cbc03d6c44b81",
    "cmbsy7.pfb": "643914e3072b41564a8e39fbeaa7b9c9c795d71841ce749194c5df2e5bd440d0",
    "cmbsy10.pfb": "dd42853a466c1c38ca940375ce49bb18ea336299344a80dab4fa0faf145d19db",
    "bbold10.pfb": "685e3dced692226acc560891ca75172b219b178b5d9ad2883f8c08caf174ba39",
    "bbold7.pfb": "da70b8c3d663fd05ff57dc53273ac5d650d784732de6a62da880bc537728f20f",
    "bbold5.pfb": "10ef69ccc8f6a4c01940be00217867c68c53897c1ae2afb75272dbcdddcd8789",
    "dsrom8.pfb": "839bd0033297504c046d9a3ed3ee757464a803af314263b6ed903859be2282d0",
    "dsrom10.pfb": "103378762242b3b83a318ea6140f0570e2f2e2d87a0edfa42a69fe0d79badcc9",
    "dsrom12.pfb": "feef6916e5fd7300f6581f8ba5af9d34feb4d046a3bdfa03b87fef27746f514c",
    "dsss8.pfb": "6d04ca03db6c1735e95031e2ecc9e525bc48680f00ae3051bb0d5d94c6da454f",
    "dsss10.pfb": "60c05f32867e0094707a43bd866ececeada3956a3218c92a4f68d775bae659d0",
    "dsss12.pfb": "5c12067a89ddb68d2b5ba345dd8c39e6860713c4727982137738c878d26746db",
}
BLACKBOARD_GREEK_COMMANDS = (
    "bbalpha bbeta bbgamma bbdelta bbespilon bbzeta bbeta bbtheta "
    "bbiota bbkappa bblambda bbmu bbnu bbxi bbpi bbrho bbsigma bbtau "
    "bbupsilon bbphi bbchi bbpsi bbomega"
).split()
BLACKBOARD_GREEK_GLYPHS = "αβγδεζηθικλμνξπρστυφχψω"
BLACKBOARD_SYMBOLS = {
    "Lbrack": ("[", 91, "open"), "Rbrack": ("]", 93, "close"),
    "Langle": ("<", 60, "open"), "Rangle": (">", 62, "close"),
    "Lparen": ("(", 40, "open"), "Rparen": (")", 41, "close"),
    "Eins": ("1", 49, "ord"),
}
GREEK_COMMANDS = (
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho "
    "sigma tau upsilon phi chi psi omega varepsilon vartheta varpi varrho varsigma varphi"
).split()
GREEK_GLYPHS = "αβγδϵζηθικλμνξπρστυϕχψωεϑϖϱςφ"
ROMAN_GREEK_COMMANDS = "Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega".split()
ROMAN_GREEK_GLYPHS = "ΓΔΘΛΞΠΣΥΦΨΩ"
PMB_OPERATORS = {
    "bigsqcup": ("⨆", 0x46), "bigodot": ("⨀", 0x4A),
    "oint": ("∮", 0x48),
    "bigoplus": ("⨁", 0x4C), "bigotimes": ("⨂", 0x4E),
    "sum": ("∑", 0x50), "prod": ("∏", 0x51),
    "int": ("∫", 0x52),
    "bigcup": ("⋃", 0x53), "bigcap": ("⋂", 0x54),
    "biguplus": ("⨄", 0x55), "bigwedge": ("⋀", 0x56),
    "bigvee": ("⋁", 0x57), "coprod": ("∐", 0x60),
}
PMB_STYLE_SCALE = {"display": 1, "text": 1, "script": .7, "scriptscript": .5}
DIRECT_BOLD_GLYPHS = {
    "operators": "colon :",
    "letters": (
        "imath ı jmath ȷ ell ℓ wp ℘ flat ♭ natural ♮ sharp ♯ star ⋆ "
        "triangleleft ◁ triangleright ▷ smile ⌣ frown ⌢ leftharpoonup ↼ "
        "leftharpoondown ↽ rightharpoonup ⇀ rightharpoondown ⇁ ldotp ."
    ),
    "symbols": (
        "aleph ℵ Re ℜ Im ℑ prime ′ emptyset ∅ nabla ∇ top ⊤ bot ⊥ triangle △ "
        "forall ∀ exists ∃ neg ¬ lnot ¬ clubsuit ♣ diamondsuit ♢ heartsuit ♡ spadesuit ♠ "
        "bigtriangleup △ bigtriangledown ▽ wedge ∧ vee ∨ land ∧ lor ∨ cap ∩ cup ∪ "
        "ddagger ‡ dagger † sqcap ⊓ sqcup ⊔ uplus ⊎ amalg ⨿ diamond ⋄ bullet ∙ wr ≀ "
        "div ÷ odot ⊙ oslash ⊘ otimes ⊗ ominus ⊖ oplus ⊕ mp ∓ pm ± circ ∘ "
        "bigcirc ◯ setminus ∖ cdot ⋅ ast ∗ propto ∝ sqsubseteq ⊑ sqsupseteq ⊒ "
        "parallel ∥ mid ∣ dashv ⊣ vdash ⊢ nearrow ↗ searrow ↘ nwarrow ↖ swarrow ↙ "
        "Leftrightarrow ⇔ Leftarrow ⇐ Rightarrow ⇒ leq ≤ geq ≥ le ≤ ge ≥ succ ≻ prec ≺ "
        "approx ≈ succeq ⪰ preceq ⪯ supset ⊃ subset ⊂ supseteq ⊇ subseteq ⊆ in ∈ ni ∋ "
        "owns ∋ gg ≫ ll ≪ leftrightarrow ↔ leftarrow ← rightarrow → gets ← to → "
        "sim ∼ simeq ≃ perp ⊥ equiv ≡ asymp ≍ smallint ∫ cdotp ⋅ "
        "langle ⟨ rangle ⟩ lbrace { rbrace } lceil ⌈ rceil ⌉ lfloor ⌊ rfloor ⌋ "
        "vert ∣ Vert ∥ | ∥ backslash ∖ uparrow ↑ downarrow ↓ updownarrow ↕ "
        "Uparrow ⇑ Downarrow ⇓ Updownarrow ⇕"
    ),
}
LITERAL_BOLD_GLYPHS = {
    "operators": "+=!:;?()[]",
    "letters": "<>,./",
    "symbols": "-*|",
}
BOLD_ACCENT_GLYPHS = {
    "operators": dict(zip("acute grave ddot tilde bar breve check hat dot mathring".split(),
                          "´\x60¨˜¯˘ˇˆ˙˚", strict=True)),
    "letters": {"vec": "\ue000"},
}
EXTENSION_DELIMITERS = dict(zip("lgroup rgroup lmoustache rmoustache".split(), "⟮⟯⎰⎱", strict=True))
COMPOUND_RELATIONS = dict(zip(
    "neq notin cong mapsto hookrightarrow hookleftarrow models bowtie "
    "longmapsto longrightarrow longleftarrow longleftrightarrow Longrightarrow Longleftarrow Longleftrightarrow".split(),
    "≠∉≅↦↪↩⊨⋈⟼⟶⟵⟷⟹⟸⟺", strict=True,
))
COMPOUND_STYLES = {"display": 10, "text": 10, "script": 7, "scriptscript": 5}
SVG = "{http://www.w3.org/2000/svg}"


def tex_file(name):
    result = subprocess.run(["kpsewhich", name], capture_output=True, text=True)
    return result.stdout.strip() or None


def convert_slot(form, number):
    return ord(number) if form == "C" else int(number, 8 if form == "O" else 10)


def virtual_glyphs(tfm, slots):
    vf = tex_file(tfm.stem + ".vf")
    if not vf:
        return {letter: (tfm.stem, slot, 0, 0) for letter, slot in slots.items()}
    vpl = subprocess.check_output(["vftovp", vf, str(tfm)], text=True)
    if any(float(scale) != 1 for scale in re.findall(r"\(FONTAT R ([^)]+)\)", vpl)):
        raise ValueError(f"{tfm.name}: unsupported virtual font scale")
    fonts = dict(re.findall(r"^\(MAPFONT D (\d+)\n +\(FONTNAME ([^ )]+)\)", vpl, re.M))
    glyphs = {}
    for form, number, character in re.findall(
        r"^\(CHARACTER ([COD]) (\S+)\n(.*?)(?=^\(|\Z)", vpl, re.M | re.S
    ):
        letter = chr(convert_slot(form, number))
        if letter not in slots:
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
    if glyphs.keys() != slots.keys():
        raise ValueError(f"{tfm.name}: virtual font has missing alphabet slots")
    return glyphs


def load_outline(face, font_map, sources):
    # Use the same face and horizontal shear that xdvipdfmx uses for the VF.
    row = font_map.get(face, "")
    programs = re.findall(r"<<?([^ ]+\.pfb)", row)
    chancery = face == "uzcmi8r" and 'TeXBase1Encoding ReEncodeFont " <8r.enc <uzcmi8a.pfb' in row
    if len(programs) != 1 or (".enc" in row and not chancery):
        raise ValueError(f"{face}: unsupported Type 1 map {row!r}")
    slant = re.search(r'([-.\d]+) SlantFont', row)
    source = programs[0]
    if source not in sources:
        path = (Path(__file__).resolve().parents[1] /
                "apps/web/assets/fonts/xe-alphabets/urw-chancery-source" / source
                if chancery else Path(tex_file(source)))
        if sha256(path.read_bytes()).hexdigest() != OUTLINES.get(source):
            raise ValueError(f"{source}: the outline differs from the reviewed distribution")
        sources[source] = t1Lib.T1Font(path)
    return sources[source], float(slant[1]) if slant else 0


def build_face(output, face, name, font_map, sources, declarations):
    rsfs = face.startswith("rsfs")
    chancery = face.startswith("urwchancal")
    factor = 1.15 if face == "urwchancal-115" else 1
    bm = face.startswith(("cmmib", "cmbx", "cmbsy"))
    extension = face.endswith("-extension")
    outline_face, _, overprint = face.removesuffix("-extension").partition("-pmb-")
    tfm_owner = {"cmex": "cmex10", "urwchancal-115": "urwchancal"}.get(outline_face, outline_face)
    style_scale = PMB_STYLE_SCALE[overprint] if overprint and tfm_owner == "cmex10" else 1
    tfm_path = Path(tex_file(tfm_owner + ".tfm"))
    tfm = TFM(tfm_path)
    letters = string.ascii_uppercase if rsfs or chancery else string.ascii_letters
    slots = {letter: ord(letter) for letter in letters}
    commands = {}
    classes = {}
    literal_glyphs = {}
    accents = {}
    doublestroke = face.startswith(("dsrom", "dsss"))
    blackboard = face.startswith("bbold")
    if doublestroke or blackboard:
        # Only the slots that the TFM actually provides. dsrom/dsss contain
        # digits, A-Z, a, h and k rather than a complete Latin alphabet.
        slots = {chr(code): code for code in sorted(tfm.chars)
                 if 48 <= code <= 57 or 65 <= code <= 90 or 97 <= code <= 122}
        if blackboard:
            slots.update({glyph: slot for slot, glyph in
                          enumerate(BLACKBOARD_GREEK_GLYPHS, start=0x0B)})
            slots["ω"] = 0x7F
            for command, (glyph, slot, category) in BLACKBOARD_SYMBOLS.items():
                if slots.get(glyph, slot) != slot:
                    raise ValueError(f"{face}: ambiguous code point for {command}")
                slots[glyph] = slot
                commands[command] = glyph
                classes[command] = category
            commands.update(dict(zip(BLACKBOARD_GREEK_COMMANDS,
                                     BLACKBOARD_GREEK_GLYPHS, strict=True)))
        for glyph, slot in slots.items():
            if slot not in tfm.chars:
                raise ValueError(f"{face}: missing TFM slot for {glyph!r}")
    elif face.startswith("cmmib"):
        slots.update({letter: index for index, letter in enumerate(GREEK_GLYPHS, start=11)})
        slots.update({"<": 0x3C, ">": 0x3E, "∂": 0x40})
        commands = dict(zip(GREEK_COMMANDS, GREEK_GLYPHS, strict=True), partial="∂")
    elif face.startswith("cmbx"):
        slots = {glyph: index for index, glyph in enumerate(ROMAN_GREEK_GLYPHS)}
        slots.update({glyph: ord(glyph) for glyph in string.digits + "+="})
        commands = dict(zip(ROMAN_GREEK_COMMANDS, ROMAN_GREEK_GLYPHS, strict=True))
    elif face.startswith("cmbsy"):
        slots = {"−": 0x00, "×": 0x02, "∞": 0x31}
        commands = {"times": "×", "infty": "∞"}
    elif overprint:
        commands = {command: glyph for command, (glyph, _) in PMB_OPERATORS.items()}
        slots = {glyph: tfm.chars[slot].get("nextlarger", slot) if overprint == "display" else slot
                 for glyph, slot in PMB_OPERATORS.values()}
        factor = 1 / style_scale
    elif extension:
        slots = {}
        for command in ("widehat", "widetilde"):
            declaration = re.search(r'\\DeclareMathAccent\{\\' + command +
                                    r'\}\{\\mathord\}\{largesymbols\}\{"([0-9A-F]+)\}', declarations)
            variants = []
            slot = int(declaration[1], 16)
            while slot is not None:
                glyph = chr(0xE100 + slot)
                slots[glyph] = slot
                variants.append(glyph)
                slot = tfm.chars[slot].get("nextlarger")
            accents[command] = variants
        for command, glyph in EXTENSION_DELIMITERS.items():
            declaration = re.search(r'\\DeclareMathDelimiter\{\\' + command +
                                    r'\}\s*\{\\math([a-z]+)\}\{largesymbols\}\{"([0-9A-F]+)\}', declarations)
            classes[command], slot = declaration.groups()
            slots[glyph] = int(slot, 16)
            commands[command] = glyph
    family = ("letters" if face.startswith("cmmib") else "symbols" if face.startswith("cmbsy")
              else "operators" if face.startswith("cmbx") else None)
    if family:
        names = DIRECT_BOLD_GLYPHS.get(family, "").split()
        glyphs_by_command = dict(zip(names[::2], names[1::2], strict=True))
        references = re.findall(r'\\DeclareMath(?:Symbol|Delimiter)\{\\([A-Za-z]+|\|)\}\s*\{\\math([a-z]+)\}\s*\{'
                                + family + r'\}\{"([0-9A-F]+)\}', declarations)
        for command, category, slot_text in references:
            glyph = glyphs_by_command.get(command)
            if glyph is None:
                continue
            slot = int(slot_text, 16)
            if slots.get(glyph, slot) != slot:
                raise ValueError(f"{command}: ambiguous code point for {face}")
            slots[glyph] = slot
            commands[command] = glyph
            classes[command] = category
        if not glyphs_by_command.keys() <= commands.keys():
            raise ValueError(f"{face}: missing stock TeX symbol declarations")
        if family == "symbols":
            # The kernel's text/math brace commands select lbrace and rbrace
            # in math mode. Retain their authored control symbols.
            for alias, command in [("{", "lbrace"), ("}", "rbrace")]:
                commands[alias] = commands[command]
                classes[alias] = classes[command]
        literal_refs = re.findall(r'\\DeclareMath(?:Symbol|Delimiter)\{([^\\{}])\}\{\s*\\math([a-z]+)\}\s*\{'
                                  + family + r'\}\{"([0-9A-F]+)\}', declarations)
        for literal, category, slot_text in literal_refs:
            if literal not in LITERAL_BOLD_GLYPHS[family]:
                continue
            glyph = {"-": "−", "*": "∗", "|": "∣"}.get(literal, literal)
            slots[glyph] = int(slot_text, 16)
            literal_glyphs[literal] = glyph
            classes[literal] = category
        if set(literal_glyphs) != set(LITERAL_BOLD_GLYPHS[family]):
            raise ValueError(f"{face}: missing stock TeX literal declarations")
        accent_commands = BOLD_ACCENT_GLYPHS.get(family, {})
        accent_refs = re.findall(r'\\DeclareMathAccent\{\\([A-Za-z]+)\}\{\\math[a-z]+\}\{'
                                 + family + r'\}\{"([0-9A-F]+)\}', declarations)
        for command, slot_text in accent_refs:
            if command in accent_commands:
                glyph = accent_commands[command]
                slots[glyph] = int(slot_text, 16)
                accents[command] = glyph
        if accents.keys() != accent_commands.keys():
            raise ValueError(f"{face}: missing stock TeX accent declarations")
    codes = set(slots.values())
    for rules in (tfm.kerning, tfm.ligatures):
        if not (bm or doublestroke or blackboard) and any(
                left in codes and codes.intersection(right) for left, right in rules.items()):
            raise ValueError(f"{face}: the browser path needs alphabet pair shaping")
    outline_slots = virtual_glyphs(tfm_path, slots)
    cmap = {ord(letter): letter if letter in string.ascii_letters else f"uni{ord(letter):04X}" for letter in slots}
    glyphs, advances, metrics = {}, {}, {}
    advances[".notdef"] = (0, 0)
    glyphs[".notdef"] = T2CharStringPen(0, None).getCharString()
    notices = set()
    for letter, (base, slot, x, y) in outline_slots.items():
        if chancery and (base != "uzcmi8r" or slot != ord(letter)):
            raise ValueError(f"{base}: unexpected Zapf Chancery mapping for {letter}")
        font, slant = load_outline(base, font_map, sources)
        glyph_set = font.getGlyphSet()
        # The checked TeX Base 1 encoding uses the ordinary A–Z glyph names.
        glyph = glyph_set[letter if chancery else font["Encoding"][slot]]
        if font["FontMatrix"] != [0.001, 0, 0, 0.001, 0, 0]:
            raise ValueError(f"{base}: unsupported Type 1 FontMatrix")
        record = tfm.chars[slots[letter]].copy()
        offsets = [(x, y)]
        if overprint:
            # The kernel keeps CMEX at 10pt in scripts, while the AMS font
            # shape scales CMEX7. Center the unboldened glyph on the current
            # math axis before placing bm's three shifted impressions.
            unit = style_scale
            axis = .25 * unit
            height, depth = record.get("height", 0), record.get("depth", 0)
            shift = axis - (height - depth) / 2
            step = .4 / 18 * unit
            offsets = [(0, shift), (step, shift + 1.5 * step), (2 * step, shift)]
            record = {"width": record["width"] + record.get("italic", 0) + 2 * step,
                      "height": height + shift + 1.5 * step, "depth": depth - shift}
        width = round(record["width"] * factor * UNITS)
        scale = UNITS * factor / 1000
        pen = T2CharStringPen(width, glyph_set)
        bounds = BoundsPen(glyph_set)
        for dx, dy in offsets:
            transform = (scale, 0, slant * scale, scale, dx * UNITS * factor, dy * UNITS * factor)
            glyph.draw(TransformPen(pen, transform))
            glyph.draw(TransformPen(bounds, transform))
        if not bounds.bounds:
            raise ValueError(f"{base}: missing outline for {letter}")
        glyph_name = cmap[ord(letter)]
        glyphs[glyph_name] = pen.getCharString()
        advances[glyph_name] = width, round(bounds.bounds[0])
        metrics[letter] = [record.get(key, 0) * factor for key in ("depth", "height", "italic", "width")]
        info = font["FontInfo"]
        notices.update(info[key] for key in ("Copyright", "Notice") if key in info)
    license_description = "RSFS terms, see RSFS-LICENSE.txt" if rsfs else "SIL Open Font License 1.1"
    if chancery:
        license_description = "GNU General Public License, see urw-chancery-source/COPYING"
    elif doublestroke:
        license_description = "Free use, distribution and modification permitted; see doublestroke README."
    elif blackboard:
        license_description = "Modified BSD license, Copyright 1989-2002 Alan Jeffrey."
    write_font(output / (face + ".otf"), name, cmap, glyphs, advances, notices, license_description)
    result = {"name": name, "glyphs": metrics}
    if accents:
        result["accents"] = accents
        result["accentXHeight"] = tfm.fontdimens["XHEIGHT"]
    if extension:
        result.update(commands=commands, classes=classes, single=True)
    if overprint:
        result["commands"] = commands
    if blackboard:
        result["commands"] = commands
        result["classes"] = classes
    if doublestroke or blackboard:
        # MathLive paints lowercase and digits as Unicode double-struck
        # characters while atom.command stays the authored Latin letter. Map
        # the authored command to the same glyph key so the verified face can
        # replace MathLive's generic glyph.
        result["characters"] = {glyph: glyph for glyph in metrics}
    if bm:
        result["commands"] = commands
        result["single"] = True
        if classes:
            result["classes"] = classes
        if literal_glyphs:
            result["characters"] = literal_glyphs
        if family == "letters":
            # omlcmm.fd gives the math-italic family skewchar=127.
            skew = {glyph: tfm.kerning[slot][127] for glyph, slot in slots.items()
                    if 127 in tfm.kerning.get(slot, {})}
            result["accentSkew"] = skew
        characters = {slot: glyph for glyph, slot in slots.items()}
        kerning = {}
        for left, pairs in tfm.kerning.items():
            if left not in characters:
                continue
            covered = {characters[right]: kern for right, kern in pairs.items() if right in characters}
            if covered:
                kerning[characters[left]] = covered
        if kerning:
            result["kerning"] = kerning
    return result


def write_font(path, name, cmap, glyphs, advances, notices, license_description):
    ps_name = name.replace(" ", "-")
    builder = FontBuilder(UNITS, isTTF=False)
    builder.font.recalcTimestamp = False
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap(cmap)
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
    builder.save(path)


def compound_outline(page):
    layers = ElementTree.parse(page).getroot().findall(SVG + "g")
    if len(layers) != 1 or layers[0].get("transform"):
        raise ValueError(f"{page}: unexpected dvisvgm viewport")
    marker, *pieces = layers[0]
    if marker.tag != SVG + "rect" or abs(float(marker.attrib["width"]) - 2 * 72 / 72.27) > .000002:
        raise ValueError(f"{page}: missing TeX origin marker")
    if len(pieces) < 2 or any(piece.tag != SVG + "path" or set(piece.attrib) != {"d"} for piece in pieces):
        raise ValueError(f"{page}: unexpected compound relation outline")
    x = float(marker.attrib["x"])
    y = float(marker.attrib["y"]) + float(marker.attrib["height"])
    return x, y, tuple(piece.attrib["d"] for piece in pieces)


def build_compound_relations(output, map_path, font_map, sources):
    # XeTeX resolves the overlaps, stacked boxes and mu kerns. Convert the XDV
    # at full outline precision, with a zero-width rule marking each baseline.
    samples = [(style, command) for style in COMPOUND_STYLES for command in COMPOUND_RELATIONS]
    preamble = r"""\documentclass{article}
\usepackage{bm}
\showboxbreadth=99
\showboxdepth=99
\tracingoutput=1
\begin{document}
\newcommand\probe[2]{%
  \setbox0=\hbox{$#1\bm{#2}$}%
  \typeout{LINEAE-BOX: \the\wd0,\the\ht0,\the\dp0}%
  \shipout\hbox{\rlap{\vrule width2pt height1pt depth0pt}\copy0}}
"""
    with TemporaryDirectory(prefix="lineae-xe-alphabets-") as temporary:
        directory = Path(temporary)
        (directory / "relations.tex").write_text(preamble + "".join(
            rf"\probe{{\{style}style}}{{\{command}}}" + "\n" for style, command in samples
        ) + r"\end{document}", encoding="ascii")
        subprocess.run(["xelatex", "-no-pdf", "-halt-on-error", "-interaction=nonstopmode", "relations.tex"],
                       cwd=directory, check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        log = (directory / "relations.log").read_text(encoding="ascii")
        shapes = re.findall(r"^LINEAE-BOX: ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt", log, re.M)
        if len(shapes) != len(samples):
            raise ValueError("XeLaTeX did not produce all compound relation boxes")
        allowed = {"OMS/cmsy/b/n": "cmbsy", "OT1/cmr/bx/n": "cmbx", "OML/cmm/b/it": "cmmib"}
        notices = set()
        for family, size in set(re.findall(r"^\.+\\([A-Z0-9]+/\w+/\w+/\w+)/(\d+)[ \n]", log, re.M)):
            font, slant = load_outline(allowed[family] + size, font_map, sources)
            if slant:
                raise ValueError(f"{family}/{size}: unexpected map slant")
            info = font["FontInfo"]
            notices.update(info[key] for key in ("Copyright", "Notice") if key in info)
        subprocess.run(["dvisvgm", "--fontmap=" + str(map_path), "--no-fonts=1", "--precision=6",
                        "--page=1-", "--output=relation-%p.svg", "relations.xdv"],
                       cwd=directory, check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        # dvisvgm uses zero-padded page numbers when converting a file with
        # more than nine pages. Read the actual page numbers as integers.
        pages = {int(page.stem.split("-")[-1]): page for page in directory.glob("relation-*.svg")}
        records = {key: (tuple(map(float, shape)), compound_outline(pages[index]))
                   for index, (key, shape) in enumerate(zip(samples, shapes, strict=True), start=1)}

    result = {}
    for command in COMPOUND_RELATIONS:
        if records["display", command] != records["text", command]:
            raise ValueError(f"{command}: display and text require distinct outlines")
    commands = dict(COMPOUND_RELATIONS, ne=COMPOUND_RELATIONS["neq"])
    cmap = {ord(character): f"uni{ord(character):04X}" for character in COMPOUND_RELATIONS.values()}
    for style, size in COMPOUND_STYLES.items():
        if style == "display":
            continue
        name = "Lineae Bold Relations " + style.capitalize()
        face = "cm-bold-relations-" + style
        glyphs = {".notdef": T2CharStringPen(0, None).getCharString()}
        advances, metrics = {".notdef": (0, 0)}, {}
        for command, character in COMPOUND_RELATIONS.items():
            (width, height, depth), (x, y, paths) = records[style, command]
            scale = UNITS * 72.27 / (72 * size)
            advance = round(width * UNITS / size)
            pen = T2CharStringPen(advance, None)
            bounds = BoundsPen(None)
            transform = (scale, 0, 0, -scale, -x * scale, y * scale)
            for path in paths:
                parse_path(path, TransformPen(pen, transform))
                parse_path(path, TransformPen(bounds, transform))
            glyph = cmap[ord(character)]
            advances[glyph] = advance, round(bounds.bounds[0])
            glyphs[glyph] = pen.getCharString()
            metrics[character] = [depth / size, height / size, 0, width / size]
        write_font(output / (face + ".otf"), name, cmap, glyphs, advances, notices, "SIL Open Font License 1.1")
        result[face] = {"name": name, "glyphs": metrics, "commands": commands, "single": True,
                        "classes": dict.fromkeys(commands, "rel")}
    return result


def main(output):
    output.mkdir(parents=True, exist_ok=True)
    fd = Path(tex_file("pdftex.map"))
    font_map = {line.split()[0]: line for line in fd.read_text(encoding="latin-1").splitlines()
                if line and not line.startswith(("%", " "))}
    sources = {}
    declarations = re.sub(r"%[^\r\n]*", "", Path(tex_file("fontmath.ltx")).read_text(encoding="utf-8"))
    metrics = {face: build_face(output, face, name, font_map, sources, declarations) for face, name in FACES.items()}
    metrics.update(build_compound_relations(output, fd, font_map, sources))
    (output / "metrics.json").write_text(json.dumps(metrics, sort_keys=True, separators=(",", ":")) + "\n",
                                         encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
