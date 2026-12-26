"""Build the public crawl files and notify IndexNow after GitHub Pages deploys."""

import argparse
from collections import defaultdict
from datetime import date
from hashlib import file_digest, sha256
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urljoin, urlsplit
from urllib.request import Request, urlopen
from urllib.robotparser import RobotFileParser
from xml.etree import ElementTree as ET

ORIGIN = "https://lineae.aminiam.com"
SITEMAP = f"{ORIGIN}/sitemap.xml"
PAGES = {
    "/homepage/": "app/index.html",
    "/docs/": "app/docs/index.html",
    "/docs/supported-commands/": "app/docs/supported-commands/index.html",
    "/donate/": "app/donate/index.html",
    "/en/homepage/": "app/index.html",
    "/en/docs/": "app/docs/index.html",
    "/en/docs/supported-commands/": "app/docs/supported-commands/index.html",
}
SETTINGS = Path("app/search")
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
ET.register_namespace("", NS)
BOTS = ("Googlebot", "Bingbot", "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot")
COPY = re.compile(r"""['"]([\w.-]+)['"]\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')""")


class Page(HTMLParser):
    def __init__(self, raw):
        super().__init__()
        self.title = []
        self.metadata = defaultdict(list)
        self.canonical = []
        self.alternates = []
        self.ld = []
        self.ids = set()
        self.links = []
        self.media = []
        self.keys = set()
        self.lang = ""
        self.headings = []
        self.main = False
        self.collect = None
        self.feed(raw)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "html":
            self.lang = attrs.get("lang", "")
            title_key = attrs.get("data-title-key", "doc.title")
            self.keys.update((title_key, title_key.removesuffix(".title") + ".description"))
        if tag == "title":
            self.collect = self.title
        if tag == "h1":
            heading = []
            self.headings.append(heading)
            self.collect = heading
        if tag == "script" and attrs.get("type") == "application/ld+json":
            self.collect = self.ld
        if tag == "meta" and (name := attrs.get("name") or attrs.get("property")):
            self.metadata[name.lower()].append(attrs.get("content", ""))
        if tag == "link" and "canonical" in attrs.get("rel", "").lower().split():
            self.canonical.append(attrs.get("href", ""))
        if tag == "link" and attrs.get("rel") == "alternate" and "hreflang" in attrs:
            self.alternates.append((attrs["hreflang"], attrs.get("href")))
        if tag == "a" and "href" in attrs:
            self.links.append(attrs["href"])
        if tag in {"img", "video", "source"}:
            self.media.extend(attrs[key] for key in ("src", "poster") if attrs.get(key))
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        self.keys.update(value for name, value in attributes if name.startswith("data-i18n") and value)
        self.main |= tag == "main"

    def handle_endtag(self, tag):
        if tag in {"title", "h1", "script"}:
            self.collect = None

    def handle_data(self, data):
        if self.collect is not None:
            self.collect.append(data)

    def meta(self, name):
        values = self.metadata[name]
        if len(values) != 1 or not values[0].strip():
            raise ValueError(f"expected one nonempty {name}")
        return values[0]


def target(site, url, link):
    resolved = urlsplit(urljoin(url, link))
    if resolved.netloc != urlsplit(ORIGIN).netloc:
        return None, resolved.fragment
    path = (site / unquote(resolved.path).lstrip("/")).resolve()
    if path.is_dir():
        path = path / "index.html"
    if not path.is_relative_to(site) or not path.is_file():
        raise ValueError(f"{url}: missing site target {link}")
    return path, unquote(resolved.fragment)


def check_page(page, url):
    if not (page.lang and page.main and len(page.headings) == 1
            and "".join(page.headings[0]).strip() and "".join(page.title).strip()):
        raise ValueError("expected an HTML language, title, main section and one h1")
    if page.canonical != [url] or page.meta("og:url") != url:
        raise ValueError(f"canonical and og:url must be {url}")
    route = urlsplit(url).path.removeprefix("/en")
    if route in ("/homepage/", "/docs/", "/docs/supported-commands/"):
        expected = {"zh-CN": ORIGIN + route, "en": ORIGIN + "/en" + route}
        if expected.get(page.lang) != url or sorted(page.alternates) != sorted(expected.items()):
            raise ValueError(f"wrong language or hreflang links for {url}")
    for name in ("description", "og:type", "og:site_name", "og:image", "og:image:alt",
                 "twitter:card", "twitter:image", "twitter:image:alt"):
        page.meta(name)
    for name, value in (("title", "".join(page.title)), ("description", page.meta("description"))):
        if any(page.meta(prefix + name) != value for prefix in ("og:", "twitter:")):
            raise ValueError(f"social metadata does not match the page {name}")
    directives = [page.meta("robots")]
    for bot in BOTS:
        directives.extend(page.metadata[bot.lower()])
    if any(re.search(r"\b(?:noindex|nofollow|none|nosnippet)\b", item, re.I) for item in directives):
        raise ValueError("found restrictive crawler metadata on a public page")
    ld = json.loads("".join(page.ld))
    entities = ld.get("@graph", [ld])
    if ld.get("@context") != "https://schema.org" or not any(
        node.get("@type") and node.get("url") == url for node in entities
    ):
        raise ValueError("JSON-LD must describe the canonical page")


def check_robots(raw):
    for raw_line in raw.splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line:
            continue
        name, colon, value = line.partition(":")
        name, value = name.strip().lower(), value.strip()
        if not colon or name not in {"user-agent", "allow", "disallow", "sitemap"}:
            raise ValueError(f"invalid robots directive {line}")
        if name in {"allow", "disallow"} and value and not value.startswith("/"):
            raise ValueError(f"invalid robots path {value}")
        if name == "user-agent" and not re.fullmatch(r"\*|[A-Za-z_-]+", value):
            raise ValueError(f"invalid crawler name {value}")
    parser = RobotFileParser()
    parser.parse(raw.splitlines())
    if parser.site_maps() != [SITEMAP] or not all(
        parser.can_fetch(bot, ORIGIN + path) for bot in (*BOTS, "*") for path in ("/", *PAGES)
    ):
        raise ValueError("robots must advertise the sitemap and allow the public pages")


def digest_file(path):
    with path.open("rb") as file:
        return file_digest(file, "sha256").hexdigest()


def media_source(path):
    if path.parts[0] == "homepage":
        return Path("app", *path.parts[1:])
    if path.parts[0] == "latex":
        return str(Path("apps/web") / path)
    if path.parts[0] in {"docs", "donate"}:
        return Path("app", path)
    if path.name == "beian.png":
        return Path("app/registration/beian.png")
    return Path("apps/web", path)


def content_state(site, route, source):
    url = ORIGIN + route
    raw = (site / route.strip("/") / "index.html").read_text(encoding="utf-8")
    page = Page(raw)
    check_page(page, url)
    for link in page.links:
        path, fragment = target(site, url, link)
        if path and fragment and path.suffix == ".html" and fragment not in Page(path.read_text(encoding="utf-8")).ids:
            raise ValueError(f"{url}: missing fragment {link}")

    assets = set()
    for link in [*page.media, page.meta("og:image"), page.meta("twitter:image")]:
        asset, _ = target(site, url, link)
        if asset:
            assets.add(asset.relative_to(site))
    translations = [Path("app/src/main.js"), Path("app/src/locales.js")]
    if route.removeprefix("/en").startswith("/docs/"):
        translations.append(Path("app/docs/locales.js"))
        assets.update(Path(name) for name in (
            "docs/command-search.mjs", "docs/commands-3a.json", "latex/supported-commands.mjs",
            "latex/command-catalog.mjs", "latex/math-symbols.mjs",
        ))
    localized = {
        str(path): [(key, value) for key, value in COPY.findall(path.read_text(encoding="utf-8"))
                    if key in page.keys]
        for path in translations
    }
    # GitHub Pages versions browser assets per build. Ignore that cache key.
    normalized = re.sub(r'(\?v=)[a-f0-9]{40}(?=["\'])', '', raw)
    normalized = " ".join(re.sub(r"<!--.*?-->", "", normalized, flags=re.S).split())
    hashes = {str(path): digest_file(site / path) for path in sorted(assets)}
    fingerprint = sha256(json.dumps([normalized, localized, hashes], sort_keys=True).encode()).hexdigest()
    sources = [source, "app/registration/footer.html", "app/src/site-actions.html", *map(media_source, sorted(assets))]
    if route.removeprefix("/en") == "/docs/supported-commands/":
        sources.append("app/docs/index.html")
    if route.removeprefix("/en").startswith("/docs/"):
        sources.extend((
            "scripts/ci/stage-command-catalogue.mjs", "tests/fixtures/xelatex-3a/acceptance.json",
            "apps/web/latex/reference-commands.mjs", "apps/web/latex/acronyms.mjs",
            "apps/web/latex/glossaries.mjs", "apps/web/latex/document-modules.mjs",
            "apps/web/latex/package-extension.mjs", "apps/web/latex/package-commands.mjs",
            "apps/web/latex/environment-definitions.mjs",
        ))
    if route.startswith("/en/"):
        sources.append("app/search/render-english.py")
    git_date = ["git", "log", "-1", "--format=%cs"]
    static_date = subprocess.check_output([*git_date, "--", *sources], text=True).strip()
    # A change to shared translations should only date the pages that use the changed strings.
    keys = "|".join(re.escape(key) for key in sorted(page.keys))
    pattern = rf"""^[[:blank:]]*['"]({keys})['"][[:blank:]]*:"""
    locale_date = subprocess.check_output([*git_date, "-G", pattern, "--", *translations], text=True).strip()
    modified = max(static_date, locale_date)
    date.fromisoformat(modified)
    return fingerprint, modified


def sitemap_states(xml):
    if not xml:
        return {}
    parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
    root = ET.fromstring(xml, parser)
    if root.tag != f"{{{NS}}}urlset":
        raise ValueError("expected an XML sitemap urlset")
    states = {}
    for node in root.findall(f"{{{NS}}}url"):
        url = node.findtext(f"{{{NS}}}loc")
        stamp = node.findtext(f"{{{NS}}}lastmod")
        signature = next((child.text.strip() for child in node if child.tag is ET.Comment
                          and re.fullmatch(r"[a-f0-9]{64}", (child.text or "").strip())), None)
        if not url or not url.startswith(ORIGIN + "/") or url in states:
            raise ValueError(f"invalid or duplicate sitemap URL: {url}")
        states[url] = signature, stamp
    return states


def public_file(url, marker):
    request = Request(f"{url}?check={marker}", headers={"Cache-Control": "no-cache"})
    with urlopen(request, timeout=20) as response:
        if response.status != 200 or response.geturl().split("?")[0] != url:
            raise ValueError(f"expected 200 from {url}")
        return response.read()


def build(site, payload, previous_sitemap):
    site = site.resolve()
    previous = sitemap_states(previous_sitemap)
    root = ET.Element(f"{{{NS}}}urlset")
    current = {}
    for route, source in PAGES.items():
        url = ORIGIN + route
        try:
            fingerprint, modified = content_state(site, route, source)
        except ValueError as error:
            raise ValueError(f"{url}: {error}") from error
        old_fingerprint, old_date = previous.get(url, (None, None))
        if old_fingerprint == fingerprint and old_date:
            modified = date.fromisoformat(old_date).isoformat()
        current[url] = fingerprint, modified
        child = ET.SubElement(root, f"{{{NS}}}url")
        ET.SubElement(child, f"{{{NS}}}loc").text = url
        ET.SubElement(child, f"{{{NS}}}lastmod").text = modified
        child.append(ET.Comment(fingerprint))
    ET.indent(root)
    sitemap = ET.tostring(root, encoding="utf-8", xml_declaration=True) + b"\n"
    if sitemap_states(sitemap) != current:
        raise ValueError("generated sitemap verification failed")
    (site / "sitemap.xml").write_bytes(sitemap)

    robots = (SETTINGS / "robots.txt").read_text(encoding="utf-8")
    check_robots(robots)
    shutil.copyfile(SETTINGS / "robots.txt", site / "robots.txt")
    shutil.copyfile(SETTINGS / "llms.txt", site / "llms.txt")
    key_file, = [path for path in SETTINGS.glob("*.txt") if re.fullmatch(r"[a-f0-9]{32}", path.stem)]
    key = key_file.stem
    if key_file.read_text(encoding="utf-8") != key:
        raise ValueError("IndexNow verification file must contain its filename key")
    shutil.copyfile(key_file, site / key_file.name)

    editor = site / "index.html"
    html = editor.read_text(encoding="utf-8")
    root_metadata = []
    if not Page(html).metadata["robots"]:
        root_metadata.append('<meta name="robots" content="noindex, follow">')
    favicon = '<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png">'
    if favicon not in html:
        root_metadata.append(favicon)
    if 'id="site-name-data"' not in html:
        product = json.loads("".join(Page((site / "homepage/index.html").read_text(encoding="utf-8")).ld))
        website = next(node for node in product["@graph"] if node["@type"] == "WebSite")
        site_name = json.dumps({"@context": product["@context"], **website}, ensure_ascii=False)
        root_metadata.append(f'<script type="application/ld+json" id="site-name-data">{site_name}</script>')
    if root_metadata:
        html = html.replace("</head>", "  " + "\n  ".join(root_metadata) + "\n</head>", 1)
        editor.write_text(html, encoding="utf-8")
    if Page(html).meta("robots") != "noindex, follow":
        raise ValueError("the editor route must remain crawlable with noindex")

    changed = sorted(url for url in current.keys() | previous.keys()
                     if previous.get(url, (None,))[0] != current.get(url, (None,))[0] or
                     (url in previous) != (url in current))
    data = dict(host=urlsplit(ORIGIN).netloc, key=key,
                keyLocation=f"{ORIGIN}/{key_file.name}", urlList=changed)
    payload.write_text(json.dumps({"submission": data, "sitemapHash": sha256(sitemap).hexdigest()}, indent=2) + "\n")
    print(f"Validated {len(current)} canonical pages and robots.txt. IndexNow changes: {changed}")


def submit(payload):
    packet = json.loads(payload.read_text(encoding="utf-8"))
    data = packet["submission"]
    if not data["urlList"]:
        print("No public URL content changed. IndexNow skipped.")
        return
    request = Request("https://api.indexnow.org/indexnow", data=json.dumps(data).encode(),
                      headers={"Content-Type": "application/json; charset=utf-8"})
    for attempt in range(4):
        try:
            marker = packet["sitemapHash"][:20] + f"-{attempt}"
            if (sha256(public_file(SITEMAP, marker)).hexdigest() != packet["sitemapHash"] or
                    public_file(data["keyLocation"], marker).decode() != data["key"]):
                raise ValueError("new sitemap or IndexNow key is not yet visible")
            with urlopen(request, timeout=20) as response:
                if response.status not in {200, 202}:
                    raise ValueError(f"unexpected IndexNow response {response.status}")
                print(f"IndexNow HTTP {response.status} for {data['urlList']}")
                return
        except (URLError, TimeoutError, ValueError) as error:
            if attempt == 3 or (isinstance(error, HTTPError) and error.code in {400, 422}):
                raise
            print(f"IndexNow attempt {attempt + 1}: {error}")
            time.sleep(5 * (attempt + 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    prepare = commands.add_parser("build")
    prepare.add_argument("site", type=Path)
    prepare.add_argument("payload", type=Path)
    previous = prepare.add_mutually_exclusive_group()
    previous.add_argument("--previous", type=Path)
    previous.add_argument("--published", action="store_true")
    commands.add_parser("submit").add_argument("payload", type=Path)
    args = parser.parse_args()
    if args.command == "submit":
        submit(args.payload)
        return
    old_sitemap = args.previous.read_bytes() if args.previous else None
    if args.published:
        marker = os.environ["GITHUB_RUN_ID"] + "-" + os.environ["GITHUB_RUN_ATTEMPT"]
        try:
            old_sitemap = public_file(SITEMAP, marker)
        except HTTPError as error:
            if error.code != 404:
                raise
    build(args.site, args.payload, old_sitemap)


if __name__ == "__main__":
    main()
