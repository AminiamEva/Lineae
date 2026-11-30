/* Lineæ promo page — i18n, theme, interactions */
(function () {
  "use strict";

  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ================= i18n ================= */

  var I18N = {
    en: {
      "detail.1": "overview",
      "detail.2": "document · math",
      "detail.3": "document / source / split",
      "detail.4": "project",
      "detail.5": "typesetting fidelity",
      "detail.6": "Web",
      "detail.7": "Desktop",
      "detail.8": "Source",
      "doc.title": "Lineæ — Write LaTeX like an ordinary document",
      "nav.philosophy": "Philosophy",
      "nav.features": "Features",
      "nav.previews": "Screenshots",
      "nav.tech": "Tech",
      "nav.start": "Get started",
      "cta.try": "Try online",
      "cta.try2": "Try online",
      "aria.github": "GitHub repository",
      "hero.kicker": "An open-source WYSIWYG LaTeX editor",
      "hero.l1": "Write LaTeX",
      "hero.l2": "like an ordinary document.",
      "hero.sub1": "Lineae is dedicated to bringing a more convenient editing experience to native .tex files — combining raw LaTeX typesetting with a Word-like editing experience.",
      "hero.sub2": "You may not appreciate the weight of that statement, so let's put it another way:",
      "hero.sub3": "We have equivalently re-created a Word for LaTeX.",
      "badge.1": "Open source · AGPL-3.0-only",
      "badge.2": "Web + desktop",
      "badge.3": "WYSIWYG",
      "badge.4": "TeX-true typesetting",
      "phil.kicker": "Philosophy",
      "phil.title": "Bringing LaTeX rendering and editing, once separate, <em>into one</em>.",
      "phil.p1": "When writing in .tex, every tweak to an equation, paragraph or figure requires a recompile before you see the result. Lineæ wants to change that: edit the typeset document directly, with the file still saved as native .tex.",
      "phil.p2": "Lineae's rendering is virtually identical to TeX - fonts, letter spacing, math layout, line breaks and page breaks, figures and tikz... just about any LaTeX feature you need.",
      "feat.title": "Feature index",
      "feat.kicker": "Features / 06",
      "feat.1.name": "Document editing",
      "feat.1.desc": "Edit paragraphs, headings, lists and tables like a word processor — formatting, shortcuts, undo and redo, with paged or continuous views.",
      "feat.2.name": "Mathematics in place",
      "feat.2.desc": "Insert and edit inline and displayed equations without leaving the document; type LaTeX commands or navigate fractions, integrals and matrices with the arrow keys.",
      "feat.3.name": "Document · Source · Split",
      "feat.3.desc": "Three modes, just a switch away. Open plain .tex files directly; constructs not yet supported stay preserved as source, so you can always drop back to raw LaTeX.",
      "feat.4.name": "TikZ & circuits",
      "feat.4.desc": "A built-in TikZ source editor with rendered preview, plus a visual CircuiTikZ designer. Figures are inserted as LaTeX code and remain editable.",
      "feat.5.name": "Multi-file projects",
      "feat.5.desc": "Organise multiple source files and project assets; insert figures, labels and cross-references within the supported LaTeX subset. A standalone BibTeX/BibLaTeX module ships with the repository.",
      "feat.6.name": "Towards faithful typesetting",
      "feat.6.desc": "The compiled PDF is the reference: fonts, spacing, math layout, line breaks and page geometry. The rendering architecture keeps evolving toward fluid editing with TeX-grade typesetting.",
      "prev.title": "The interface",
      "prev.kicker": "Screenshots",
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
      "tech.2.p": "Equation input uses MathLive; inline and displayed formulas are edited in place, and you can use arrow keys to navigate fractions, integrals and matrices.",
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
      "foot.top": "Back to top",
      "foot.fine1": "© 2026 Lineæ contributors · Licensed under <a href=\"https://github.com/AminiamEva/Lineae/blob/main/LICENSE\" target=\"_blank\" rel=\"noopener\">AGPL-3.0-only</a>; third-party components retain their respective licenses.",
      "foot.fine2": "The circuit editor is adapted from <a href=\"https://github.com/Circuit2TikZ/CircuiTikZ-Designer\" target=\"_blank\" rel=\"noopener\">CircuiTikZ-Designer</a>; in-browser TikZ preview uses <a href=\"https://github.com/jmckalex/mp-tikz-wasm\" target=\"_blank\" rel=\"noopener\">mp-tikz-wasm</a>. Screenshots are taken from the Lineæ repository <span class=\"mono\">docs/media</span>."
    }
  };

  Object.assign(I18N, promoLocales);
  I18N.zh = {
    "doc.title": document.title,
    "hero.kicker": "开源 LaTeX 可视化编辑器",
    "ui.language": "显示语言",
    "ui.light": "切换为浅色模式",
    "ui.dark": "切换为深色模式",
    "ui.open": "打开菜单",
    "ui.close": "关闭菜单",
    "ui.copied": "已复制 ✓",
    "ui.copyFailed": "复制失败"
  };
  Object.assign(I18N.en, {
    "ui.language": "Display language",
    "ui.light": "Switch to light mode",
    "ui.dark": "Switch to dark mode",
    "ui.open": "Open menu",
    "ui.close": "Close menu",
    "ui.copied": "Copied ✓",
    "ui.copyFailed": "Copy failed"
  });

  /* Inline SVG icons re-attached after each language swap (text arrows render
     as emoji glyphs on iOS, so icons must live outside the translated strings). */
  var ICONS = {
    ext: '<svg class="ic ic-ext" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>',
    up:  '<svg class="ic ic-up" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'
  };

  var localizedAttributes = {
    "data-i18n": "textContent",
    "data-i18n-html": "innerHTML",
    "data-i18n-alt": "alt",
    "data-i18n-aria": "aria-label"
  };
  Object.keys(localizedAttributes).forEach(function (attribute) {
    var field = localizedAttributes[attribute];
    document.querySelectorAll("[" + attribute + "]").forEach(function (element) {
      var key = element.getAttribute(attribute);
      if (Object.hasOwn(I18N.zh, key)) return;
      I18N.zh[key] = field in element ? element[field] : element.getAttribute(field);
    });
  });

  var preferenceKey = "lineae-promo-language";
  var langToggle = document.getElementById("langToggle");
  var lang = detectLanguage();

  function detectLanguage() {
    try {
      var preference = localStorage.getItem(preferenceKey);
      if (Object.hasOwn(I18N, preference)) return preference;
    } catch (e) {}
    var preferredLanguages = navigator.languages.length ? navigator.languages : [navigator.language];
    return preferredLanguages.map(function (locale) {
      return locale.toLowerCase().split("-")[0];
    }).find(function (language) {
      return Object.hasOwn(I18N, language);
    }) || "en";
  }

  function applyLang(l) {
    lang = l;
    document.documentElement.lang = l === "zh" ? "zh-CN" : l;
    var dict = I18N[l];
    document.title = dict["doc.title"];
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
    /* re-attach inline icons wiped out by textContent swaps */
    document.querySelectorAll("[data-icon]").forEach(function (el) {
      el.querySelectorAll("svg.ic").forEach(function (s) { s.remove(); });
      var name = el.getAttribute("data-icon");
      if (ICONS[name]) el.insertAdjacentHTML("beforeend", ICONS[name]);
    });
    langToggle.value = l;
    langToggle.setAttribute("aria-label", dict["ui.language"]);
    var tt = document.getElementById("themeToggle");
    if (tt) {
      var dark = document.documentElement.getAttribute("data-theme") === "dark";
      tt.setAttribute("aria-label", dict[dark ? "ui.light" : "ui.dark"]);
    }
    var mt = document.getElementById("menuToggle");
    if (mt) updateMenuLabel(mt);
  }

  function updateMenuLabel(button) {
    var open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-label", I18N[lang][open ? "ui.close" : "ui.open"]);
  }

  langToggle.addEventListener("change", function () {
    try {
      localStorage.setItem(preferenceKey, langToggle.value);
    } catch (e) {}
    applyLang(langToggle.value);
  });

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
      updateMenuLabel(menuToggle);
    });
    siteNav.addEventListener("click", function (e) {
      if (e.target.closest("a") && siteNav.classList.contains("open")) {
        siteNav.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
        updateMenuLabel(menuToggle);
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && siteNav.classList.contains("open")) {
        siteNav.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
        updateMenuLabel(menuToggle);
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
        copyBtn.textContent = I18N[lang][ok ? "ui.copied" : "ui.copyFailed"];
        window.setTimeout(function () {
          copyBtn.textContent = I18N[lang]["start.copy"];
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