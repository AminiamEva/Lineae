/* Lineæ promo page — i18n, theme, interactions */
(function () {
  "use strict";

  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ================= i18n ================= */

  var I18N = {
    en: {
      "doc.title": "Lineæ — Write LaTeX like an ordinary document",
      "nav.philosophy": "Philosophy",
      "nav.features": "Features",
      "nav.previews": "Screenshots",
      "nav.tech": "Tech",
      "nav.start": "Get started",
      "cta.try": "Try online ↗",
      "cta.try2": "Try online",
      "aria.github": "GitHub repository",
      "hero.kicker": "An open-source WYSIWYG LaTeX editor",
      "hero.l1": "Write LaTeX",
      "hero.l2": "like an ordinary document.",
      "hero.sub1": "Lineae is dedicated to bringing a more convenient editing experience to native .tex files — combining raw LaTeX typesetting with a Word-like editing experience.",
      "hero.sub2": "You may not appreciate the weight of that statement, so let us put it another way:",
      "hero.sub3": "We have equivalently re-created a Word for LaTeX.",
      "badge.1": "Open source · AGPL-3.0-only",
      "badge.2": "Web + desktop",
      "badge.3": "WYSIWYG",
      "badge.4": "TeX-true typesetting",
      "phil.kicker": "Design philosophy",
      "phil.title": "Bringing LaTeX rendering and editing, once separate, <em>into one</em>.",
      "phil.p1": "When writing a paper, every tweak to an equation, paragraph or figure requires a recompile before you see the result. Lineæ wants to change that: edit the typeset document directly, with the file still saved as native .tex.",
      "phil.p2": "We align one-to-one with the actual output of TeX — fonts, letter spacing, math layout, line breaks and page breaks — bringing typesetting into the editing surface itself.",
      "feat.title": "Feature index",
      "feat.kicker": "Features / 06",
      "feat.1.name": "Document editing",
      "feat.1.desc": "Edit paragraphs, headings, lists and tables like a word processor — formatting, shortcuts, undo and redo, with paged or continuous views.",
      "feat.2.name": "Mathematics in place",
      "feat.2.desc": "Insert and edit inline and displayed equations without leaving the document; type LaTeX commands or navigate fractions, integrals and matrices with the arrow keys.",
      "feat.3.name": "Document · Source · Split",
      "feat.3.desc": "Three modes, always one switch away. Open plain .tex files directly; constructs not yet supported stay preserved as source, so you can always drop back to raw LaTeX.",
      "feat.4.name": "TikZ & circuits",
      "feat.4.desc": "A built-in TikZ source editor with rendered preview, plus a visual CircuiTikZ designer. Figures are inserted as LaTeX code and remain editable.",
      "feat.5.name": "Multi-file projects",
      "feat.5.desc": "Organise multiple source files and project assets; insert figures, labels and cross-references within the supported LaTeX subset. A standalone BibTeX/BibLaTeX module ships with the repository.",
      "feat.6.name": "Towards faithful typesetting",
      "feat.6.desc": "The compiled PDF is the reference: fonts, spacing, math layout, line breaks and page geometry. The rendering architecture keeps evolving toward fluid editing with TeX-grade typesetting.",
      "prev.title": "The interface",
      "prev.kicker": "Screenshots from the repository",
      "cap.1": "Write directly on the typeset page",
      "cap.2": "Text and math, in place",
      "cap.3": "Visual editing, native LaTeX",
      "cap.4": "TikZ & circuits",
      "cap.5": "Multi-file projects",
      "cap.6": "Towards faithful typesetting",
      "alt.1": "Lineæ editing a LaTeX document with mathematical notation",
      "alt.2a": "WYSIWYG editing of text and tables",
      "alt.2b": "Editing a mathematical expression in place",
      "alt.3": "Switching between the document view and its LaTeX source",
      "alt.4a": "The visual CircuiTikZ circuit designer",
      "alt.4b": "TikZ source editing with a rendered preview",
      "alt.5": "Navigating and editing a multi-file LaTeX project",
      "alt.6": "Comparing the editing view with the compiled PDF",
      "tech.title": "Under the hood",
      "tech.kicker": "How it works",
      "tech.1.h": "A structured editing core",
      "tech.1.p": "The editing surface is built on ProseMirror: paragraphs, headings, lists and tables are manipulable document structures, not a blob of text.",
      "tech.2.h": "Mathematics input",
      "tech.2.p": "Equation input uses MathLive; inline and displayed formulas are edited in place, with arrow keys reaching into fractions, integrals and matrices.",
      "tech.3.h": "TeX as the typesetting authority",
      "tech.3.p": "A source-aware LaTeX layer converts between the editing model and .tex files; the rendering architecture derives layout information from TeX engine output while staying responsive.",
      "tech.note": "A candid note: Lineæ is at an early stage. Import and visual editing cover a growing subset of LaTeX; complex packages and custom commands may require source-mode editing, and exact layout parity and lossless round-tripping remain goals. Web and desktop builds may differ in rendering and compilation features.",
      "start.title": "Get started",
      "start.kicker": "Free & open source",
      "start.web.h": "Write in your browser",
      "start.web.p": "No installation, no account — open the page and write.",
      "start.desk.h": "Desktop builds",
      "start.desk.p": "Windows x64 and macOS (Apple silicon) builds are available; early packages may be unsigned. See the release notes for details.",
      "start.desk.guide": "macOS install guide",
      "start.src.h": "Build from source",
      "start.src.p": "Requires Node.js, npm and Python 3:",
      "start.copy": "Copy",
      "foot.tag": "Write naturally. Typeset beautifully.",
      "foot.roadmap": "Roadmap",
      "foot.contrib": "Contributing",
      "foot.top": "Back to top ↑",
      "foot.fine1": "© 2026 Lineæ contributors · Licensed under <a href=\"https://github.com/AminiamEva/Lineae/blob/main/LICENSE\" target=\"_blank\" rel=\"noopener\">AGPL-3.0-only</a>; third-party components retain their respective licenses.",
      "foot.fine2": "The circuit editor is adapted from <a href=\"https://github.com/Circuit2TikZ/CircuiTikZ-Designer\" target=\"_blank\" rel=\"noopener\">CircuiTikZ-Designer</a>; in-browser TikZ preview uses <a href=\"https://github.com/jmckalex/mp-tikz-wasm\" target=\"_blank\" rel=\"noopener\">mp-tikz-wasm</a>. Screenshots are taken from the Lineæ repository <span class=\"mono\">docs/media</span>."
    }
  };

  var lang = "zh";
  try {
    lang = localStorage.getItem("lineae-lang") || "zh";
  } catch (e) {}
  if (lang !== "en") lang = "zh";

  function applyLang(l) {
    lang = l;
    try {
      localStorage.setItem("lineae-lang", l);
    } catch (e) {}
    document.documentElement.lang = l === "zh" ? "zh-CN" : "en";
    document.title = l === "zh"
      ? "Lineæ — 像写普通文档一样写 LaTeX"
      : I18N.en["doc.title"];
    var dict = I18N[l] || {};
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var k = el.getAttribute("data-i18n");
      if (dict[k] != null) el.textContent = dict[k];
    });
    document.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      var k = el.getAttribute("data-i18n-html");
      if (dict[k] != null) el.innerHTML = dict[k];
    });
    document.querySelectorAll("[data-i18n-alt]").forEach(function (el) {
      var k = el.getAttribute("data-i18n-alt");
      if (dict[k] != null) el.setAttribute("alt", dict[k]);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (el) {
      var k = el.getAttribute("data-i18n-aria");
      if (dict[k] != null) el.setAttribute("aria-label", dict[k]);
    });
    var lt = document.getElementById("langToggle");
    if (lt) {
      lt.textContent = l === "zh" ? "EN" : "中";
      lt.setAttribute("aria-label", l === "zh" ? "Switch to English" : "切换到中文");
    }
    var tt = document.getElementById("themeToggle");
    if (tt) {
      var dark = document.documentElement.getAttribute("data-theme") === "dark";
      tt.setAttribute("aria-label", l === "zh"
        ? (dark ? "切换为浅色模式" : "切换为深色模式")
        : (dark ? "Switch to light mode" : "Switch to dark mode"));
    }
    var mt = document.getElementById("menuToggle");
    if (mt && !document.getElementById("siteNav").classList.contains("open")) {
      mt.setAttribute("aria-label", l === "zh" ? "打开菜单" : "Open menu");
    }
  }

  var langToggle = document.getElementById("langToggle");
  if (langToggle) {
    langToggle.addEventListener("click", function () {
      applyLang(lang === "zh" ? "en" : "zh");
    });
  }

  /* ================= theme ================= */

  var theme = null;
  try {
    theme = localStorage.getItem("lineae-theme");
  } catch (e) {}
  if (theme !== "dark" && theme !== "light") {
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.setAttribute("data-theme", theme);

  var themeToggle = document.getElementById("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem("lineae-theme", next);
      } catch (e) {}
      applyLang(lang); /* refresh toggle aria-label */
    });
  }

  /* ================= mobile menu ================= */

  var menuToggle = document.getElementById("menuToggle");
  var siteNav = document.getElementById("siteNav");
  if (menuToggle && siteNav) {
    menuToggle.addEventListener("click", function () {
      var open = siteNav.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(open));
      menuToggle.setAttribute("aria-label", open
        ? (lang === "zh" ? "关闭菜单" : "Close menu")
        : (lang === "zh" ? "打开菜单" : "Open menu"));
    });
    siteNav.addEventListener("click", function (e) {
      if (e.target.closest("a") && siteNav.classList.contains("open")) {
        siteNav.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && siteNav.classList.contains("open")) {
        siteNav.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.focus();
      }
    });
  }

  /* ================= scroll reveal ================= */

  var revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !reducedMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("in");
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -32px 0px" });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("in"); });
  }

  /* ================= hero: type the source line ================= */

  var heroSrc = document.getElementById("heroSrc");
  var SRC_TEXT = "\\[ \\hat{f}(\\xi) = \\int_{-\\infty}^{\\infty} f(x)\\,e^{-2\\pi i x \\xi}\\,\\mathrm{d}x \\]";
  if (heroSrc) {
    if (reducedMotion) {
      heroSrc.textContent = SRC_TEXT;
    } else {
      var i = 0;
      var tick = function () {
        i += 1;
        heroSrc.textContent = SRC_TEXT.slice(0, i);
        if (i < SRC_TEXT.length) {
          var ch = SRC_TEXT[i - 1];
          var delay = ch === "\\" ? 90 : ch === " " ? 40 : 26 + Math.random() * 40;
          window.setTimeout(tick, delay);
        }
      };
      window.setTimeout(tick, 500);
    }
  }

  /* ================= KaTeX rendering with graceful fallback ================= */

  document.querySelectorAll(".tex-render").forEach(function (el) {
    var tex = el.getAttribute("data-tex") || "";
    if (window.katex) {
      try {
        window.katex.render(tex, el, { throwOnError: false, displayMode: true });
        return;
      } catch (err) { /* fall through */ }
    }
    var fb = document.createElement("span");
    fb.className = "fallback";
    fb.textContent = tex;
    el.replaceChildren(fb);
  });

  /* ================= copy build commands ================= */

  var copyBtn = document.getElementById("copyBtn");
  var buildCmds = document.getElementById("buildCmds");
  if (copyBtn && buildCmds) {
    copyBtn.addEventListener("click", function () {
      var text = buildCmds.textContent;
      var done = function (ok) {
        copyBtn.textContent = ok
          ? (lang === "zh" ? "已复制 ✓" : "Copied ✓")
          : (lang === "zh" ? "复制失败" : "Copy failed");
        window.setTimeout(function () {
          copyBtn.textContent = lang === "zh" ? "复制" : "Copy";
        }, 1600);
      };
      var fallbackCopy = function () {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, text.length);
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
        ta.remove();
        done(ok);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, fallbackCopy);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
        ta.remove();
        done(ok);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, fallbackCopy);
      } else {
        fallbackCopy();
      }
    });
  }

  /* ================= init ================= */

  applyLang(lang);
})();
