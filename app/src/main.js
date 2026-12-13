/* Lineæ promo page — i18n, theme, interactions */
(function () {
  "use strict";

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
      "doc.title": "Lineae · Open-source WYSIWYG LaTeX editor",
      "doc.description": "Edit academic and technical documents visually with Lineae, an open-source LaTeX editor for web and desktop that opens and saves native .tex files.",
      "nav.philosophy": "Philosophy",
      "nav.features": "Features",
      "nav.previews": "Screenshots",
      "nav.tech": "Tech",
      "nav.start": "Get started",
      "nav.docs": "Docs",
      "nav.donate": "Donate",
      "cta.try": "Try online ↗",
      "cta.try2": "Try online",
      "cta.donate": "Donate",
      "aria.primaryNav": "Main navigation",
      "aria.footerNav": "Footer navigation",
      "aria.typeset": "From source to typeset output",
      "aria.highlights": "Project highlights",
      "aria.github": "GitHub repository",
      "hero.tagline": "<span class=\"dim\">Write LaTeX</span> like an ordinary document.",
      "hero.sub1": "Lineae is an open-source WYSIWYG LaTeX editor for academic and technical writing. Edit text and equations on the typeset page and save your work as native .tex.",
      "badge.1": "Open source · AGPL-3.0-only",
      "badge.2": "Web + desktop",
      "badge.3": "WYSIWYG",
      "badge.4": "TeX-true typesetting",
      "phil.kicker": "Philosophy",
      "phil.title": "Bringing LaTeX rendering and editing, once separate, <em>into one</em>.",
      "phil.p1": "When writing in .tex, every tweak to an equation, paragraph or figure requires a recompile before you see the result. Lineæ wants to change that: edit the typeset document directly, with the file still saved as native .tex.",
      "phil.p2": "Lineae uses compiled TeX as the reference for fonts, spacing, mathematical layout and page breaks. Complex packages and custom macros can still require source editing.",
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
      "start.desk.p": "Builds are available for Windows x64, macOS (Apple silicon) and Linux x86_64 (.deb and AppImage); early packages may be unsigned. See the release notes for details.",
      "start.desk.guide": "macOS install guide",
      "start.src.h": "Build from source",
      "start.src.p": "Requires Node.js and npm:",
      "start.copy": "Copy",
      "nav.home": "Home",
      "donate.title": "Donate to Lineae!",
      "donate.description": "Support the development and hosting of the open-source Lineae LaTeX editor. See donation options and benefits.",
      "donate.p1": "Lineae is in its early development. Your donation will be used to support code maintenance. As the project grows, more of the funds will go toward server maintenance.",
      "donate.p2": "Your donation is what we need to keep Lineae thriving!",
      "donate.notice": "Lineae currently accepts donations only through Afdian.",
      "donate.monthly": "Monthly",
      "donate.perMonth": "/ month",
      "donate.once": "One-time support = 1 month",
      "donate.benefits": "Benefits",
      "donate.common": "Support Lineae development and server costs",
      "donate.feedback": "Priority on feedback",
      "donate.beta": "Early access to new features",
      "donate.roadmap": "Roadmap discussions",
      "donate.support": "Support on Afdian ↗",
      "donate.discount": "Supporting for several months qualifies for a discount; the Afdian order page shows the exact price.",
      "foot.donate": "Donate",
      "foot.tag": "Write naturally. Typeset beautifully.",
      "foot.roadmap": "Roadmap",
      "foot.contrib": "Contributing",
      "foot.top": "Back to top ↑",
      "foot.fine1": "© 2026 Lineæ contributors · Licensed under <a href=\"https://github.com/AminiamEva/Lineae/blob/main/LICENSE\" target=\"_blank\" rel=\"noopener\">AGPL-3.0-only</a>; third-party components retain their respective licenses.",
      "foot.fine2": "The circuit editor is adapted from <a href=\"https://github.com/Circuit2TikZ/CircuiTikZ-Designer\" target=\"_blank\" rel=\"noopener\">CircuiTikZ-Designer</a>; in-browser TikZ preview uses <a href=\"https://github.com/jmckalex/mp-tikz-wasm\" target=\"_blank\" rel=\"noopener\">mp-tikz-wasm</a>. Screenshots are taken from the Lineæ repository <span class=\"mono\">docs/media</span>."
    }
  };

  if (typeof promoLocales !== "undefined") Object.assign(I18N, promoLocales);
  I18N.zh = {
    "ui.language": "显示语言",
    "ui.appearance": "外观",
    "ui.system": "跟随系统",
    "ui.light": "浅色",
    "ui.dark": "深色",
    "ui.open": "打开菜单",
    "ui.close": "关闭菜单",
    "ui.copied": "已复制 ✓",
    "ui.copyFailed": "复制失败",
    "ui.prev": "上一张",
    "ui.next": "下一张"
  };
  Object.assign(I18N.en, {
    "ui.language": "Display language",
    "ui.appearance": "Appearance",
    "ui.system": "Follow system",
    "ui.light": "Light",
    "ui.dark": "Dark",
    "ui.open": "Open menu",
    "ui.close": "Close menu",
    "ui.copied": "Copied ✓",
    "ui.copyFailed": "Copy failed",
    "ui.prev": "Previous screenshot",
    "ui.next": "Next screenshot"
  });
  // Pages uses the same English copy as the browser, without a DOM or network.
  if (typeof module !== "undefined") {
    module.exports = I18N.en;
    return;
  }
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof documentationLocales !== "undefined") {
    Object.keys(documentationLocales).forEach(function (locale) {
      Object.assign(I18N[locale], documentationLocales[locale]);
    });
  }

  var localizedAttributes = {
    "data-i18n": "textContent",
    "data-i18n-html": "innerHTML",
    "data-i18n-alt": "alt",
    "data-i18n-aria": "aria-label",
    "data-i18n-lang": "lang"
  };
  Object.keys(localizedAttributes).forEach(function (attribute) {
    var field = localizedAttributes[attribute];
    document.querySelectorAll("[" + attribute + "]").forEach(function (element) {
      var key = element.getAttribute(attribute);
      if (Object.hasOwn(I18N.zh, key)) return;
      I18N.zh[key] = field in element ? element[field] : element.getAttribute(field);
    });
  });

  var preferences = lineaeSitePreferences;
  var preferenceKey = preferences.languageKey;
  var languagePicker = document.getElementById("languagePicker");
  var langToggle = document.getElementById("langToggle");
  var currentLanguageLabel = langToggle.querySelector("span");
  var languageOptions = languagePicker.querySelector(".picker-options");
  Object.entries(preferences.languages).forEach(function ([locale, label]) {
    var button = document.createElement("button");
    button.type = "button";
    button.dataset.language = locale;
    button.textContent = label[0];
    button.lang = label[1];
    languageOptions.append(button);
  });
  var languageButtons = languagePicker.querySelectorAll("[data-language]");
  var englishPage = document.documentElement.lang === "en";
  var pageTitle = document.title;
  var titleKey = document.documentElement.dataset.titleKey || "doc.title";
  var description = document.querySelector('meta[name="description"]');
  var pageDescription = description.content;
  var lang = document.documentElement.dataset.initialLanguage;
  if (!Object.hasOwn(I18N, lang)) lang = "en";

  function applyLang(l) {
    lang = l;
    document.documentElement.lang = l === "zh" ? "zh-CN" : l;
    var dict = I18N[l];
    document.title = l === "zh" ? pageTitle : (dict[titleKey] || pageTitle);
    description.content = dict[titleKey.replace(/\.title$/, ".description")] || pageDescription;
    Object.entries(localizedAttributes).forEach(function ([attribute, field]) {
      document.querySelectorAll("[" + attribute + "]").forEach(function (element) {
        var text = dict[element.getAttribute(attribute)];
        if (text == null) return;
        if (field in element) element[field] = text;
        else element.setAttribute(field, text);
      });
    });
    languageButtons.forEach(function (button) {
      button.hidden = !Object.hasOwn(I18N, button.dataset.language);
      if (button.dataset.language !== l) {
        button.removeAttribute("aria-current");
        return;
      }
      button.setAttribute("aria-current", "true");
      currentLanguageLabel.textContent = button.textContent;
      currentLanguageLabel.lang = button.lang;
      langToggle.setAttribute("aria-label", dict["ui.language"] + " · " + button.textContent);
    });
    updateAppearanceMenu();
    var mt = document.getElementById("menuToggle");
    if (mt) updateMenuLabel(mt);
  }

  function updateMenuLabel(button) {
    var open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-label", I18N[lang][open ? "ui.close" : "ui.open"]);
  }

  languageButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      var selection = button.dataset.language;
      try {
        localStorage.setItem(preferenceKey, selection);
      } catch (e) {}
      // The Chinese dictionary is read from the original markup on the unprefixed page.
      if (englishPage && selection !== "en") {
        location.assign(location.pathname.slice(3) + location.search + location.hash);
        return;
      }
      applyLang(selection);
      languagePicker.open = false;
      langToggle.focus();
    });
  });
  function enablePickerDismissal(picker, toggle) {
    picker.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && picker.open) {
        event.stopPropagation();
        picker.open = false;
        toggle.focus();
      }
    });
    document.addEventListener("click", function (event) {
      if (!picker.contains(event.target)) picker.open = false;
    });
  }
  enablePickerDismissal(languagePicker, langToggle);

  /* ================= theme ================= */

  var root = document.documentElement;
  var appearance = root.dataset.themePreference;
  var systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  var colorScheme = document.querySelector('meta[name="color-scheme"]');
  var appearancePicker = document.getElementById("appearancePicker");
  var themeToggle = document.getElementById("themeToggle");
  var appearanceButtons = appearancePicker.querySelectorAll("[data-appearance]");

  function updateAppearanceMenu() {
    var dict = I18N[lang];
    themeToggle.setAttribute("aria-label", dict["ui.appearance"] + " · " + dict["ui." + appearance]);
    appearanceButtons.forEach(function (button) {
      if (button.dataset.appearance === appearance) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
  }

  function applyAppearance() {
    var theme = appearance === "system" ? (systemDark.matches ? "dark" : "light") : appearance;
    root.dataset.theme = theme;
    root.dataset.themePreference = appearance;
    colorScheme.content = theme;
  }

  systemDark.addEventListener("change", function () {
    if (appearance === "system") applyAppearance();
  });
  applyAppearance();
  appearanceButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      appearance = button.dataset.appearance;
      try {
        localStorage.setItem(preferences.appearanceKey, appearance);
      } catch (e) {}
      applyAppearance();
      updateAppearanceMenu();
      appearancePicker.open = false;
      themeToggle.focus();
    });
  });
  enablePickerDismissal(appearancePicker, themeToggle);
  window.addEventListener("storage", function (event) {
    if (!englishPage && event.key === preferenceKey && Object.hasOwn(I18N, event.newValue)) applyLang(event.newValue);
    if (event.key === preferences.appearanceKey && ["system", "light", "dark"].includes(event.newValue)) {
      appearance = event.newValue;
      applyAppearance();
      updateAppearanceMenu();
    }
  });

  try {
    applyLang(lang);
  } finally {
    document.documentElement.removeAttribute("data-localizing");
  }

  /* ================= mobile menu ================= */

  var menuToggle = document.getElementById("menuToggle");
  var siteNav = document.getElementById("siteNav");
  if (menuToggle && siteNav) {
    function closeMenu() {
      siteNav.classList.remove("open");
      menuToggle.setAttribute("aria-expanded", "false");
      updateMenuLabel(menuToggle);
    }
    menuToggle.addEventListener("click", function () {
      var open = siteNav.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(open));
      updateMenuLabel(menuToggle);
    });
    document.addEventListener("click", function (e) {
      if (siteNav.classList.contains("open") && !menuToggle.contains(e.target)
          && (!siteNav.contains(e.target) || e.target.closest("a"))) {
        closeMenu();
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && siteNav.classList.contains("open")) {
        closeMenu();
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

  /* ================= hero: synchronized source and formula ================= */

  var heroSrc = document.getElementById("heroSrc");
  function renderFormula(tex, element) {
    if (!tex) {
      element.replaceChildren();
      return;
    }
    if (window.katex) {
      try {
        window.katex.render(tex, element, { displayMode: true });
        return;
      } catch (err) { /* fall through */ }
    }
    var fallback = document.createElement("span");
    fallback.className = "fallback";
    fallback.textContent = tex;
    element.replaceChildren(fallback);
  }

  if (heroSrc) {
    var heroFormula = document.getElementById("heroFormula");
    var formulaSizer = document.getElementById("heroFormulaSizer");
    var sourceViewport = heroSrc.parentElement;
    var sourcePrefix = "\\[ ";
    var formulaParts = [
      "\\hat{f}", "(", "\\xi", ")", " =", " \\int", "_{-\\infty}", "^{\\infty}",
      " f", "(x)", "\\,e", "^{-2\\pi i x \\xi}", "\\,\\mathrm{d}", "x"
    ];
    var tex = "";
    // Each frame ends at a valid TeX prefix, so incomplete commands never flash as errors.
    var frames = [{ end: 0, tex: "" }];
    formulaParts.forEach(function (part) {
      tex += part;
      frames.push({ end: sourcePrefix.length + tex.length, tex: tex });
    });
    var sourceText = sourcePrefix + tex + " \\]";
    var i = reducedMotion ? sourceText.length : 0;
    var currentFrame = reducedMotion ? frames.length - 1 : 0;
    heroSrc.textContent = sourceText.slice(0, i);

    function renderPreview() {
      renderFormula(tex, formulaSizer);
      renderFormula(frames[currentFrame].tex, heroFormula);
    }
    renderPreview();
    var promoKatex = document.getElementById("promoKatex");
    if (!window.katex && promoKatex) promoKatex.addEventListener("load", renderPreview, { once: true });

    function renderSource() {
      heroSrc.textContent = sourceText.slice(0, i);
      var frame = currentFrame;
      if (frame < frames.length - 1 && i === frames[frame + 1].end) {
        frame += 1;
      } else if (i < frames[frame].end) {
        frame -= 1;
      }
      if (frame !== currentFrame) {
        currentFrame = frame;
        renderFormula(frames[frame].tex, heroFormula);
      }
      sourceViewport.scrollLeft = sourceViewport.scrollWidth;
    }

    if (!reducedMotion) {
      function typeNext() {
        i += 1;
        renderSource();
        if (i < sourceText.length) {
          var ch = sourceText[i - 1];
          var delay = ch === "\\" ? 90 : ch === " " ? 40 : 26 + Math.random() * 40;
          window.setTimeout(typeNext, delay);
        } else {
          window.setTimeout(eraseNext, 3000);
        }
      }
      function eraseNext() {
        i -= 1;
        renderSource();
        if (i > 0) {
          window.setTimeout(eraseNext, 24);
        } else {
          window.setTimeout(typeNext, 1000);
        }
      }
      window.setTimeout(typeNext, 500);
    }
  }

  /* ================= hero carousel ================= */

  var carousel = document.getElementById("heroCarousel");
  if (carousel) {
    var carouselTrack = carousel.querySelector(".carousel-track");
    var carouselSlides = carouselTrack.children;
    var carouselTimer = 0;

    var stopCarousel = function () {
      clearInterval(carouselTimer);
      carouselTimer = 0;
    };

    var stepCarousel = function (direction) {
      var width = carouselTrack.clientWidth;
      var current = Math.round(carouselTrack.scrollLeft / width);
      var target = (current + direction + carouselSlides.length) % carouselSlides.length;
      var wraps = direction > 0 ? target < current : target > current;
      carouselTrack.scrollTo({
        left: target * width,
        behavior: wraps || reducedMotion ? "auto" : "smooth",
      });
    };

    var startCarousel = function () {
      stopCarousel();
      if (reducedMotion || !carouselSlides.length) return;
      carouselTimer = setInterval(function () {
        if (!document.hidden) stepCarousel(1);
      }, 18000);
    };

    carousel.querySelectorAll("[data-carousel]").forEach(function (button) {
      button.addEventListener("click", function () {
        stepCarousel(button.dataset.carousel === "next" ? 1 : -1);
        startCarousel();
      });
    });
    carousel.addEventListener("pointerenter", stopCarousel);
    carousel.addEventListener("pointerleave", startCarousel);
    carousel.addEventListener("focusin", stopCarousel);
    carousel.addEventListener("focusout", function (event) {
      if (!carousel.contains(event.relatedTarget)) startCarousel();
    });
    startCarousel();
  }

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

})();
