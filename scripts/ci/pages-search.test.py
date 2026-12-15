"""Check Pages deployment deltas without sending an IndexNow request."""

from contextlib import redirect_stdout
import importlib.util
from io import StringIO
import json
import os
from pathlib import Path
import shutil
from struct import unpack
import subprocess
import tempfile
import unittest
from unittest.mock import MagicMock, patch

spec = importlib.util.spec_from_file_location("pages_search", Path(__file__).with_name("pages-search.py"))
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)


class PagesSearchTest(unittest.TestCase):
    def test_first_deploy_unchanged_build_edit_and_removal(self):
        with tempfile.TemporaryDirectory() as directory, redirect_stdout(StringIO()):
            site = Path(directory) / "site"
            logo = Path("assets/brand/lineae-logo.png")
            (site / logo.parent).mkdir(parents=True)
            shutil.copyfile(Path("apps/web") / logo, site / logo)
            shutil.copyfile("apps/web/index.html", site / "index.html")
            payload = Path(directory) / "indexnow.json"
            first_sha = "a" * 40
            subprocess.run(["bash", "scripts/ci/stage-homepage.sh", str(site)],
                           env={**os.environ, "GITHUB_SHA": first_sha}, check=True)

            search.build(site, payload, None)
            sitemap = (site / "sitemap.xml").read_bytes()
            first = search.sitemap_states(sitemap)
            self.assertEqual(set(first), {search.ORIGIN + path for path in search.PAGES})
            self.assertEqual(set(json.loads(payload.read_text())["submission"]["urlList"]), set(first))
            editor_html = (site / "index.html").read_text()
            editor = search.Page(editor_html)
            self.assertEqual(editor.meta("robots"), "noindex, follow")

            for name, sample in (("homepage", "Write LaTeX"), ("docs", "Quick start")):
                english = site / "en" / name / "index.html"
                raw = english.read_text()
                self.assertIn(sample, raw)
                self.assertIn("Linux x86_64", raw)
                self.assertIn("AppImage", raw)
                self.assertIn(".deb", raw)
                self.assertIn(search.ORIGIN + f"/en/{name}/", first)
                page = search.Page(raw)
                self.assertEqual(page.lang, "en")
                self.assertIn("/en/docs/" if name == "homepage" else "/en/homepage/", page.links)
                with self.assertRaisesRegex(ValueError, "hreflang"):
                    search.check_page(search.Page(raw.replace('hreflang="zh-CN"', 'hreflang="fr"')),
                                      search.ORIGIN + f"/en/{name}/")

            guide = site / "en/docs/index.html"
            original = guide.read_text()
            guide.write_text(original.replace("Quick start", "First steps"))
            search.build(site, payload, sitemap)
            self.assertEqual(json.loads(payload.read_text())["submission"]["urlList"],
                             [search.ORIGIN + "/en/docs/"])
            guide.write_text(original)

            homepage = site / "homepage/index.html"
            initial_html = homepage.read_text()
            icon_link = '<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png">'
            for html in (editor_html, initial_html):
                self.assertIn(icon_link, html.split("</head>")[0])
            icon = (site / "favicon-96x96.png").read_bytes()
            self.assertEqual(icon[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(unpack(">II", icon[16:24]), (96, 96))
            site_name = json.loads("".join(editor.ld))
            self.assertEqual((site_name["@type"], site_name["name"], site_name["url"]),
                             ("WebSite", "Lineae", search.ORIGIN + "/"))
            self.assertIn("?v=" + first_sha, initial_html)
            homepage.write_text(initial_html.replace("?v=" + first_sha, "?v=" + "b" * 40))
            search.build(site, payload, sitemap)
            self.assertEqual((site / "sitemap.xml").read_bytes(), sitemap)
            with patch.object(search, "urlopen") as request:
                search.submit(payload)
                request.assert_not_called()

            retire = search.ORIGIN + "/old-guide/"
            previous = sitemap.replace(b"</urlset>", f"<url><loc>{retire}</loc></url></urlset>".encode())
            homepage.write_text(homepage.read_text().replace("</h1>", " Lineae</h1>", 1))
            search.build(site, payload, previous)
            packet = json.loads(payload.read_text())
            self.assertEqual(packet["submission"]["urlList"], [search.ORIGIN + "/homepage/", retire])
            current = search.sitemap_states((site / "sitemap.xml").read_bytes())
            for path in ("/donate/", "/docs/"):
                self.assertEqual(current[search.ORIGIN + path], first[search.ORIGIN + path])
            key = packet["submission"]["key"]
            response = MagicMock()
            response.__enter__.return_value.status = 200
            with patch.object(search, "public_file", side_effect=[(site / "sitemap.xml").read_bytes(), key.encode()]), \
                    patch.object(search, "urlopen", return_value=response) as send:
                search.submit(payload)
                send.assert_called_once()
                self.assertEqual(json.loads(send.call_args.args[0].data), packet["submission"])


if __name__ == "__main__":
    unittest.main()
