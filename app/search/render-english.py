"""Stage the English variants using the same templates, assets and copy as the browser."""

from html import escape
from html.parser import HTMLParser
from itertools import accumulate
import json
import re
from pathlib import Path
import subprocess
import sys
from urllib.parse import urljoin


class EnglishPage(HTMLParser):
    def __init__(self, raw, route, copy):
        super().__init__()
        self.route = route
        self.copy = copy
        self.raw = raw
        self.lines = list(accumulate(map(len, raw.splitlines(keepends=True)), initial=0))
        self.output = []
        self.cursor = 0
        self.replacing = []
        self.json_ld = False
        self.feed(raw)
        if self.replacing:
            raise ValueError(f"Unclosed translated element: {self.replacing}")
        self.output.append(raw[self.cursor:])

    def position(self):
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def handle_starttag(self, tag, attributes):
        # Replace a translated element's contents as a unit, including nested markup.
        if self.replacing:
            if tag == self.replacing[-1]:
                self.replacing.append(tag)
            return
        attrs = dict(attributes)
        text = None
        if tag == "html":
            attrs["lang"] = "en"
            key = attrs.get("data-title-key", "doc.title")
            self.title = self.copy[key]
            self.description = self.copy[key.replace(".title", ".description")]
        if tag == "script":
            self.json_ld = attrs.get("type") == "application/ld+json"
        if tag == "title":
            text = escape(self.title)
        if attrs.get("rel") == "canonical":
            self.url = urljoin(attrs["href"], "/en" + self.route)
            attrs["href"] = self.url
        if tag == "meta":
            name = attrs.get("name") or attrs.get("property", "")
            if name == "og:url":
                attrs["content"] = self.url
            elif name == "og:locale":
                attrs["content"] = "en_US"
            elif name in ("description", "og:description", "twitter:description"):
                attrs["content"] = self.description
            elif name in ("og:title", "twitter:title"):
                attrs["content"] = self.title
            elif name in ("og:image:alt", "twitter:image:alt"):
                attrs["content"] = self.copy["alt.1"]
        if tag == "a" and attrs.get("href", "").split("#", 1)[0] in (
                "/homepage/", "/docs/", "/docs/supported-commands/"):
            attrs["href"] = "/en" + attrs["href"]
        if tag in ("link", "script", "img", "source", "video"):
            for field in ("src", "href", "poster"):
                if field in attrs:
                    attrs[field] = urljoin(self.route, attrs[field])
        if tag == "img" and "data-screenshot-en" in attrs:
            attrs["data-screenshot-zh"] = attrs["src"]
            attrs["data-screenshot-en"] = urljoin(self.route, attrs["data-screenshot-en"])
            attrs["src"] = attrs["data-screenshot-en"]
        if attrs.get("id") == "langToggle":
            attrs["aria-label"] = "Display language · English"
            text = '<span lang="en">English</span>'
        if attrs.get("id") == "themeToggle":
            attrs["aria-label"] = "Appearance · Follow system"
        if attrs.get("id") == "menuToggle":
            attrs["aria-label"] = self.copy["ui.open"]
        for suffix, field in (("aria", "aria-label"), ("alt", "alt"), ("lang", "lang")):
            if key := attrs.get("data-i18n-" + suffix):
                attrs[field] = self.copy[key]
        if "data-i18n" in attrs:
            text = escape(self.copy[attrs["data-i18n"]])
        if "data-i18n-html" in attrs:
            text = self.copy[attrs["data-i18n-html"]]

        # Leave unmodified markup (notably SVG attributes and code examples) verbatim.
        if text is None and attrs == dict(attributes):
            return
        start = self.position()
        self.output.append(self.raw[self.cursor:start])
        fields = "".join(f' {k}="{escape(v)}"' if v is not None else f" {k}" for k, v in attrs.items())
        self.output.append(f"<{tag}{fields}>")
        self.cursor = start + len(self.get_starttag_text())
        if text is not None:
            self.output.append(text)
            self.replacing.append(tag)

    def handle_endtag(self, tag):
        if tag == "script":
            self.json_ld = False
        if self.replacing and tag == self.replacing[-1]:
            self.replacing.pop()
            self.cursor = self.position()

    def handle_data(self, data):
        if not self.json_ld:
            return
        ld = json.loads(data)
        for node in ld.get("@graph", [ld]):
            if node["@type"] in ("WebPage", "TechArticle"):
                node.update({"url": self.url, "@id": self.url + "#page", "name": self.title,
                             "description": self.description, "inLanguage": "en"})
            if node["@type"] == "SoftwareApplication":
                node["description"] = self.description
                node["softwareHelp"]["url"] = urljoin(self.url, "/en/docs/")
                node["mainEntityOfPage"]["@id"] = self.url + "#page"
        start = self.position()
        self.output.append(self.raw[self.cursor:start])
        self.output.append("\n" + json.dumps(ld, ensure_ascii=False, indent=2) + "\n")
        self.cursor = start + len(data)


if __name__ == "__main__":
    site = Path(sys.argv[1])
    copy = json.loads(subprocess.check_output([
        "node", "-p", "JSON.stringify({...require('./app/src/main.js'), ...require('./app/docs/locales.js').en})"
    ]))
    actions = Path("app/src/site-actions.html").read_text(encoding="utf-8").strip()
    for route in ("homepage", "donate", "docs"):
        target = site / route / "index.html"
        raw = target.read_text(encoding="utf-8")
        target.write_text(raw.replace("<!-- Site header actions -->", actions), encoding="utf-8")
    docs = (site / "docs/index.html").read_text(encoding="utf-8")
    header = re.search(r'<header class="site-head">.*?</header>', docs, re.S).group()
    catalogue = site / "docs/supported-commands/index.html"
    raw = catalogue.read_text(encoding="utf-8")
    catalogue.write_text(raw.replace("<!-- Documentation header -->", header), encoding="utf-8")
    for name in ("homepage", "docs", "docs/supported-commands"):
        raw = (site / name / "index.html").read_text(encoding="utf-8")
        page = EnglishPage(raw, f"/{name}/", copy)
        target = site / "en" / name
        target.mkdir(parents=True, exist_ok=True)
        (target / "index.html").write_text("".join(page.output), encoding="utf-8")
