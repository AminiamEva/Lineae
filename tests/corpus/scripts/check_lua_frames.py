"""Replay corpus entries through the desktop rtex protocol and check the reference PDFs.

Run unprivileged with a read-only corpus, disabled network and an isolated writable
work directory. The JSON-lines report contains measurements, never manuscript text.
"""

import argparse
import collections
import hashlib
import itertools
import json
import mmap
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import time
import unicodedata
import xml.etree.ElementTree as ET


def manifest(root):
    return [json.loads(line) for line in (root / "manifest/manifest.jsonl").read_text().splitlines() if line]


def pdf_pages(path):
    result = subprocess.run(["pdfinfo", str(path)], capture_output=True, timeout=25, check=True)
    return int(next(line.split()[1] for line in result.stdout.splitlines() if line.startswith(b"Pages:")))


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def normalized(value):
    return "".join(unicodedata.normalize("NFKC", value).split()).replace("\u00ad", "")


def failure_kind(work):
    # Keep only a diagnostic category and, for missing dependencies, a
    # simple filename. Never include arbitrary manuscript text in a report.
    logs = list(Path(work).glob("bg/pass-*/*.log")) or list(Path(work).glob("*.log"))
    if not logs:
        return "no_compiler_log"
    output = max(logs, key=lambda p:p.stat().st_mtime_ns).read_bytes().decode("utf-8", errors="replace")
    for pattern, kind in [
        (r"module ['\x60]([A-Za-z0-9_.-]+)' not found", "missing_lua_module"),
        (r"File ['\x60]([A-Za-z0-9_.-]+)' not found", "missing_file"),
        (r"font .{0,80}(?:not found|not loadable)|fontspec error", "font"),
        (r"Undefined control sequence", "undefined_control"),
        (r"Emergency stop", "emergency_stop"),
        (r"No pages of output", "no_output_pages"),
        (r"Permission denied|operation not permitted|not allowed to (?:read|write|execute)|"
         r"runsystem\([^\r\n]{0,180}\).*?(?:disabled|not allowed)", "restricted_operation"),
    ]:
        match = re.search(pattern, output, re.I)
        if match:
            return kind + (":" + match[1] if match.lastindex else "")
    return "compiler_diagnostic"


def pdf_geometry(path):
    with tempfile.TemporaryFile() as xml:
        subprocess.run(["pdftotext", "-bbox", "-enc", "UTF-8", str(path), "-"],
                       stdout=xml, stderr=subprocess.DEVNULL, timeout=45, check=True)
        xml.seek(0)
        pages = []
        parser = ET.XMLPullParser(events=("end",))
        # Poppler can return unmapped embedded glyphs as literal C0 bytes
        # inside XHTML words. Preserve an unknown glyph at that position.
        invalid = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]")
        while chunk := xml.read(65536):
            parser.feed(invalid.sub(b"\xef\xbf\xbd", chunk))
            for _, page in parser.read_events():
                if page.tag.rsplit("}", 1)[-1] != "page":
                    continue
                words = [(normalized(word.text or ""), *(float(word.get(key)) for key in ("xMin", "yMin", "yMax", "xMax")))
                         for word in page.iter() if word.tag.rsplit("}", 1)[-1] == "word"]
                pages.append((float(page.get("width")), float(page.get("height")), words))
                page.clear()
        parser.close()
        return pages


def compare_page(dl, reference):
    # Poppler reports word boxes in PDF big points, in top-down page space.
    # Compare inserted glyph origins against the actual PDF word start and
    # vertical extent. A PDF word top is not a TeX alphabetic baseline.
    bp = 72 / (72.27 * 65536)
    width, height, words = reference
    chars, points = [], []
    # Boxed text and running heads can be emitted outside paragraph lines.
    # Search both physical paint groups, just as the desktop canvas does.
    for items in itertools.chain((line["items"] for line in dl["lines"]), (dl.get("other", []),)):
        for item in items:
            if item[0] != "g" or not (0 <= item[2] <= 0x10ffff):
                continue
            value = normalized(chr(item[2]))
            chars.append(value)
            points.extend([(item[4]*bp, item[5]*bp)] * len(value))
    text = "".join(chars)
    found = within = total = 0
    max_x = max_y = 0
    for word, x, y0, y1, _ in words:
        if not word:
            continue
        total += 1
        at = text.find(word)
        nearest = None
        while at >= 0:
            px, py = points[at]
            dx, dy = abs(px-x), max(0, y0-py, py-y1)
            if nearest is None or dx*dx+dy*dy < nearest[0]:
                nearest = (dx*dx+dy*dy, dx, dy)
            if dx+dy < 0.001:
                break
            at = text.find(word, at+1)
        if nearest is not None:
            found += 1
            _, dx, dy = nearest
            max_x, max_y = max(dx, max_x), max(dy, max_y)
            within += dx <= 1 and dy <= 1
    media_error=max(abs(dl["page_width"]*bp-width), abs(dl["page_height"]*bp-height))
    return (total, found, within, max_x, max_y, media_error)


def compare_ink(pdf, reference, result, work):
    # Fixed long edge keeps poster-sized media within the same memory bound.
    # Render both PDFs with the same Poppler and report every physical page,
    # including pages with drawings but no extractable text.
    with tempfile.TemporaryDirectory(dir=work) as scratch:
        directory = Path(scratch)
        images = []
        for name, source in (("source", reference), ("native", pdf)):
            subprocess.run(["pdftoppm", "-gray", "-scale-to", "576", str(source), str(directory / name)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=180)
            images.append(sorted(directory.glob(name+"-*.pgm"), key=lambda p: int(p.stem.split("-")[-1])))
        same = differing = total = size_mismatches = 0
        for expected, actual in zip(*images):
            *header_a, ink_a = expected.read_bytes().split(b"\n", 3)
            *header_b, ink_b = actual.read_bytes().split(b"\n", 3)
            if header_a != header_b:
                # A one-pixel change in paper height does not recolor a whole
                # poster. Compare the common origin and pad its margins white.
                wa,ha=map(int,header_a[1].split())
                wb,hb=map(int,header_b[1].split())
                width,height=max(wa,wb),max(ha,hb)
                for y in range(height):
                    a=ink_a[y*wa:(y+1)*wa].ljust(width,b"\xff")
                    b=ink_b[y*wb:(y+1)*wb].ljust(width,b"\xff")
                    differing+=sum(abs(x-z)>16 for x,z in zip(a,b))
                total+=width*height
                size_mismatches+=1
                continue
            if ink_a == ink_b:
                same += 1
            else:
                differing += sum(abs(x-y)>16 for x,y in zip(ink_a,ink_b))
            total += max(len(ink_a),len(ink_b))
        missing = images[0][len(images[1]):] + images[1][len(images[0]):]
        for image in missing:
            count=len(image.read_bytes().split(b"\n",3)[-1])
            total+=count
            differing+=count
        result.update(raster_pages=max(map(len,images)), raster_identical_pages=same,
                      raster_pixels=total, raster_pixels_differing_by_16=differing,
                      raster_size_mismatch_pages=size_mismatches)


def compare_pdf_file(result, path, build, reference, reference_pdf,inspection):
    if not isinstance(path, str):
        return False
    # This is the raw rtex event, before the desktop host exchanges the
    # path for a registered PDF handle. Only inspect this case's output.
    pdf = (build / path).resolve()
    if not pdf.is_relative_to(build) or not pdf.is_file():
        return False
    result["native_pdf_pages"] = pdf_pages(pdf)
    if inspection:
        inspection.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(pdf,inspection/"native.pdf")
    if reference is None:
        return True
    try:
        candidate = pdf_geometry(pdf)
        result["pdf_geometry_identical"] = candidate == reference
        result["pdf_geometry_identical_pages"] = sum(native == original for native, original in zip(candidate, reference))
        close_pages = 0
        for (w,h,words),(ow,oh,old) in zip(candidate,reference):
            close = abs(w-ow)<=1 and abs(h-oh)<=1 and len(words)==len(old) and all(
                a[0]==b[0] and max(abs(x-y) for x,y in zip(a[1:],b[1:]))<=1 for a,b in zip(words,old))
            close_pages += close
        result["pdf_pages_within_1bp"] = close_pages
    except (ET.ParseError, ValueError, subprocess.SubprocessError) as error:
        result["pdf_geometry_error"] = type(error).__name__
    if reference_pdf:
        try:
            compare_ink(pdf, reference_pdf, result, build)
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            result["raster_error"] = type(error).__name__
    return True


def host_events(stream, work):
    """A single LayoutUpdate can contain a whole book. Decode one sheet at a time."""
    limit = 2 * 1024 * 1024
    member = re.compile(rb'"pages_changed"\s*:\s*\[')
    tokens = re.compile(rb'"[^"\\]*(?:\\.[^"\\]*)*"|[{}\]]')
    while first := stream.readline(limit):
        if len(first) < limit or first.endswith(b"\n"):
            event = json.loads(first)
            yield event, event.pop("pages_changed", [])
            continue
        with tempfile.TemporaryFile(dir=work) as spool:
            spool.write(first)
            while chunk := stream.readline(limit):
                spool.write(chunk)
                if chunk.endswith(b"\n"):
                    break
            spool.flush()
            with mmap.mmap(spool.fileno(), 0, access=mmap.ACCESS_READ) as packet:
                opening = member.search(packet)
                if not opening:
                    yield json.loads(packet[:]), []
                    continue
                ranges, depth = [], 0
                for match in tokens.finditer(packet, opening.end()):
                    marker = packet[match.start()]
                    if marker == 123:  # {
                        if depth == 0:
                            start = match.start()
                        depth += 1
                    elif marker == 125:  # }
                        depth -= 1
                        if depth == 0:
                            ranges.append((start, match.end()))
                    elif marker == 93 and depth == 0:  # ]
                        event = json.loads(packet[:opening.end()] + packet[match.start():])
                        yield event, (json.loads(packet[a:b]) for a,b in ranges)
                        break
                else:
                    raise ValueError("Incomplete native page array")


def capture(engine, project, main, work, seconds, reference, verify_pdf, reference_pdf,inspection, clean_control=False):
    # The corpus is mounted read-only. Keep *all* generated artifacts in a
    # fresh directory per case. The persistent font cache belongs to the run.
    with tempfile.TemporaryDirectory(dir=work) as tmp, tempfile.TemporaryFile(dir=work) as log:
        process = subprocess.Popen(
            [engine, "serve", "--no-picture-cache", "--project", str(project), "--main", main, "--build", tmp,
             "--eligibility", "allowlist", "--pass-timeout-ms", str(seconds * 1000)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, start_new_session=True,
        )
        pages, geometry, invalid_sizes = {}, {}, set()
        exporting = None
        capture_error = None
        def timeout(_signum, _frame):
            raise TimeoutError("No converged frame before deadline")

        previous = signal.signal(signal.SIGALRM, timeout)
        signal.alarm(seconds + 10)
        try:
            for event, changed_pages in host_events(process.stdout,work):
                if exporting is not None:
                    if event.get("event")=="PdfExported":
                        signal.alarm(0)
                        dest = str(Path(tmp)/"lineae-audit.pdf")
                        if event["status"].get("state")=="Ok" and compare_pdf_file(exporting,dest,Path(tmp).resolve(),reference,reference_pdf,inspection):
                            exporting["clean_pdf"] = True
                            if exporting["native"]=="invalid_page_size" and exporting["native_pdf_pages"]==exporting["pages"]:
                                exporting["native"]="pdf_fallback"
                            if exporting.get("diagnostic") in ("image_capture","capture_process_killed") and exporting["native_pdf_pages"] > 0:
                                exporting.update(native="pdf_fallback", pages=exporting["native_pdf_pages"], exact_pages=0)
                        else:
                            exporting["clean_pdf"]=False
                            exporting["diagnostic"]=failure_kind(tmp)
                        return exporting
                    continue
                if event.get("event") == "SessionFailure":
                    return {"native": "session_failed", "diagnostic": failure_kind(tmp)}
                if event.get("event") == "Diagnostics":
                    errors = [item.get("message", "") for item in event.get("items", []) if item.get("severity") == "error"]
                    if errors:
                        capture_error = None
                        if any(re.search(r"background pass: lualatex was killed \(signal: \d+ \(SIGKILL\)\)", message, re.I) for message in errors):
                            capture_error = "capture_process_killed"
                        elif any("background pass: capture run produced no" in message and
                                 re.search(r"referenced object has wrong type\s+\w+;\s*should be ximage", message, re.I) for message in errors):
                            capture_error = "image_capture"
                if event.get("event") != "LayoutUpdate":
                    continue
                compile_state = event.get("compile", {})
                if compile_state.get("state") not in (None, "Ok"):
                    if capture_error:
                        exporting = {"native":"compile_failed", "compile_state":compile_state.get("state"), "diagnostic":capture_error}
                        signal.alarm(seconds + 10)
                        process.stdin.write((json.dumps({"cmd":"export_pdf","out":str(Path(tmp)/"lineae-audit.pdf")})+"\n").encode())
                        process.stdin.flush()
                        continue
                    return {"native": "compile_failed", "compile_state": compile_state.get("state"),
                            "diagnostic": failure_kind(tmp)}
                capture_error = None
                for sheet in changed_pages:
                    dl = sheet["dl"]
                    pages[sheet["page"]] = (bool(sheet["exact"]), len(dl["lines"]))
                    number=sheet["page"]
                    if not (dl["page_width"] > 0 and dl["page_height"] > 0):
                        invalid_sizes.add(number)
                        geometry.pop(number,None)
                        continue
                    invalid_sizes.discard(number)
                    if reference and 0 < number <= len(reference):
                        geometry[number]=compare_page(dl,reference[number-1])
                if compile_state.get("state") == "Ok" and event.get("convergence", {}).get("state") == "Converged":
                    signal.alarm(0)
                    count = event["pages_total"]
                    if any(number not in pages for number in range(1, count + 1)):
                        return {"native": "missing_page"}
                    exact = sum(pages[number][0] for number in range(1, count + 1))
                    result = {"native": "converged", "pages": count, "exact_pages": exact,
                            "pdf_registered": False,
                            "lines": sum(pages[number][1] for number in range(1, count + 1))}
                    result["pdf_registered"]=compare_pdf_file(result, event.get("pdf_fallback"), Path(tmp).resolve(), reference,reference_pdf,inspection)
                    if any(n<=count for n in invalid_sizes):
                        result["native"] = "pdf_fallback" if result.get("native_pdf_pages")==count else "invalid_page_size"
                    compared=[g for n,g in geometry.items() if n<=count]
                    if compared:
                        result["display_list_scope"] = "lines+other"
                        result["pdf_words"] = sum(g[0] for g in compared)
                        result["matched_words"] = sum(g[1] for g in compared)
                        result["words_within_1bp"] = sum(g[2] for g in compared)
                        result["max_word_x_error_bp"] = round(max(g[3] for g in compared), 4)
                        result["max_baseline_outside_word_bp"] = round(max(g[4] for g in compared), 4)
                        result["max_media_error_bp"] = round(max(g[5] for g in compared), 4)
                    if clean_control or (not result["pdf_registered"] and (verify_pdf or result["native"]=="invalid_page_size")):
                        exporting=result
                        signal.alarm(seconds+10)
                        process.stdin.write((json.dumps({"cmd":"export_pdf","out":str(Path(tmp)/"lineae-audit.pdf")})+"\n").encode())
                        process.stdin.flush()
                    else:
                        return result
            code=process.wait()
            log.seek(0)
            stderr=log.read(4096).decode("utf-8","replace")
            reason=next((r for r in ("did not contain valid utf-8","not found","permission denied","not permitted","invalid","subdirectory","i/o error") if r in stderr.lower()),"host_exit")
            return {"native": "host_exited", "code": code, "diagnostic":reason}
        finally:
            signal.alarm(0)
            signal.signal(signal.SIGALRM, previous)
            process.stdin.close()
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                pass
            # A timeout must not leave a compiler using the next sample's budget.
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()


def compare_direct(project, main, captured, work, seconds, converge=False, build_cwd=None):
    # Use the same installed fonts and ordinary Lua font loader as the host.
    # The archived reference build used --safer, which disables luaotfload
    # on some TeX Live releases. Preserve the archival comparison separately.
    direct = work / ("latexmk" if converge else "direct")
    direct.mkdir()
    # Some archives compile main.tex from the project root and others use
    # latexmk -cd. The recorded directory matters for sibling .sty, images
    # and external documents. Keep this independent of rtex's search path.
    cwd = (project / (build_cwd if build_cwd is not None else Path(main).parent)).resolve()
    if not cwd.is_relative_to(project) or not cwd.is_dir():
        raise ValueError("Invalid reference compilation directory")
    main = os.path.join(".", os.path.relpath(project / main, cwd))
    options = ["lualatex", "--nosocket", "--no-shell-escape", "-interaction=batchmode",
               "-halt-on-error", "-output-directory=" + str(direct), main]
    if converge:
        options = ["latexmk", "-norc", "-lualatex", "-bibtex", "-interaction=nonstopmode", "-halt-on-error",
                   "-latexoption=--nosocket", "-latexoption=--no-shell-escape", "-outdir=" + str(direct), main]
    prefix = "converged_control_" if converge else "direct_"
    for _ in range(1 if converge else 2):
        process = subprocess.run(options, cwd=cwd, timeout=seconds, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if process.returncode:
            return {prefix + "status": "compile_failed"}
    pdf = direct / (Path(main).stem + ".pdf")
    if not pdf.is_file() or not captured.is_file():
        return {prefix + "status": "missing_pdf"}
    result = {prefix + "status": "compared", prefix + "pages": pdf_pages(pdf),
              prefix + "word_boxes_identical": pdf_geometry(captured) == pdf_geometry(pdf)}
    ink = {}
    compare_ink(captured, pdf, ink, work)
    result.update({prefix + key:value for key,value in ink.items()})
    return result


def check(args, row, declared):
    root = args.reference
    item = {"id": row["id"], "declared_engine": declared, "reference_build": row["build_status"]}
    reference = root / "reports/compiled" / row["id"] / "document.pdf"
    if reference.is_file():
        item["reference_pages"] = pdf_pages(reference)
        item["reference_sha_matches"] = digest(reference) == row.get("pdf_sha256")
    main = row.get("main_file") or row.get("generated_main")
    project = (root / row["source_path"]).resolve()
    if not main or not project.is_relative_to((root / "data").resolve()):
        return dict(item, native="no_entry")
    entry = (project / main).resolve()
    if not entry.is_relative_to(project) or not entry.is_file():
        return dict(item, native="missing_entry")
    item["source_sha256"] = digest(entry)
    reference_words = None
    if reference.is_file():
        try:
            reference_words = pdf_geometry(reference)
        except (ET.ParseError, ValueError, subprocess.SubprocessError) as error:
            item["reference_geometry_error"] = type(error).__name__
    try:
        with tempfile.TemporaryDirectory(dir=args.work) as scratch:
            inspection = args.inspection / row["id"] if args.inspection else None
            controls = args.compare_direct or args.compare_converged
            if controls and inspection is None:
                inspection = Path(scratch) / "capture"
            compile_project = project
            if args.application_bibliography and entry.with_suffix(".bbl").is_file():
                staged = Path(scratch) / "compiler-input"
                adapter = subprocess.run(
                    ["node", str(args.application_bibliography), str(project), main, str(staged)],
                    check=True, capture_output=True, text=True, timeout=args.timeout)
                item["bibliography_stage"] = adapter.stdout.strip()
                if item["bibliography_stage"] == "application_input":
                    compile_project = staged
                    item["compiled_application_input"] = True
            item.update(capture(args.rtex, compile_project, main, args.work, args.timeout, reference_words,
                                args.verify_pdf or controls,
                                reference if args.compare_ink and reference_words is not None else None,
                                inspection, args.clean_control))
            if controls and (inspection / "native.pdf").is_file():
                record = root / "reports/compilation" / (row["id"] + ".json")
                cwd = json.loads(record.read_text(encoding="utf-8")).get("build_cwd") if record.is_file() else None
                for enabled, converge in [(args.compare_direct, False), (args.compare_converged, True)]:
                    if enabled:
                        try:
                            item.update(compare_direct(project, main, inspection / "native.pdf", Path(scratch), args.timeout, converge, cwd))
                        except (ValueError, OSError, ET.ParseError, subprocess.SubprocessError) as error:
                            item["converged_control_status" if converge else "direct_status"] = type(error).__name__
    except TimeoutError:
        item["native"] = "timeout"
    if "pages" in item and "reference_pages" in item:
        item["page_count_matches"] = item["pages"] == item["reference_pages"]
    return item


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("corpus", "reference", "rtex", "work", "report"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--timeout", type=int, default=120)
    parser.add_argument("--application-bibliography", type=Path,
                        help="Use stage_supplied_bibliography.mjs to reproduce desktop compiler inputs")
    parser.add_argument("--case", action="append", help="Replay only the selected manifest IDs")
    parser.add_argument("--inspection",type=Path,help="Keep the native PDFs of individually selected cases for visual inspection")
    parser.add_argument("--verify-pdf",action="store_true",help="Read the registered PDF or request the product's clean PDF export")
    parser.add_argument("--clean-control",action="store_true",help="Independently export a clean PDF even when the capture supplied a PDF")
    parser.add_argument("--cropped-from",type=Path,help="Review cropped editor entries through their clean PDF path; match their source hashes")
    parser.add_argument("--compare-ink",action="store_true",help="Compare actual and archived PDF ink on every page at a 576-pixel long edge")
    parser.add_argument("--compare-direct",action="store_true",help="Also compare to a fresh two-pass LuaLaTeX run using the installed Lua font loader")
    parser.add_argument("--compare-converged",action="store_true",help="Compare independent latexmk output after bibliography and index convergence")
    parser.add_argument("--with-reference",action="store_true",help="Replay only cases with an archived reference PDF")
    args = parser.parse_args()
    cropped = None
    if args.cropped_from:
        cropped = {row["id"]:row["source_sha256"] for row in map(json.loads,args.cropped_from.read_text().splitlines()) if row.get("cropped")}
        args.clean_control = True
    if args.inspection and not args.case:
        parser.error("--inspection requires individually selected cases")
    original = {entry["id"]: entry["engine"] for entry in manifest(args.corpus)}
    rows = sorted(manifest(args.reference), key=lambda entry: (
        original[entry["id"]] != "lualatex", bool(entry.get("main_file")), entry.get("page_count") or 0))
    args.work.mkdir(parents=True, exist_ok=True)
    done = {}
    if args.report.exists():
        done = {case["id"]: case for case in map(json.loads, args.report.read_text().splitlines())}
    with args.report.open("a", buffering=1) as output:
        for row in rows:
            if cropped is not None and row["id"] not in cropped:
                continue
            if args.case and row["id"] not in args.case:
                continue
            if row["id"] in done:
                continue
            if args.with_reference and not (args.reference/"reports/compiled"/row["id"]/"document.pdf").is_file():
                continue
            start = time.monotonic()
            try:
                case = check(args, row, original[row["id"]])
            except (OSError, ValueError, subprocess.SubprocessError) as error:
                case = {"id": row["id"], "native": "harness_error", "error": str(error)[:500]}
            if cropped is not None and cropped[row["id"]]!=case.get("source_sha256"):
                raise ValueError("Cropped source changed: "+row["id"])
            case["seconds"] = round(time.monotonic() - start, 2)
            output.write(json.dumps(case) + "\n")
            done[row["id"]] = case
    print(dict(collections.Counter(case["native"] for case in done.values())))


if __name__ == "__main__":
    main()
