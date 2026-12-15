/* Apply shared site preferences before the first paint. */
var lineaeSitePreferences = (function () {
  var languageKey = "lineae-promo-language";
  var appearanceKey = "lineae-promo-appearance";
  var languages = { zh: ["中文", "zh-CN"], en: ["English", "en"], ja: ["日本語", "ja"], fr: ["Français", "fr"], de: ["Deutsch", "de"] };
  var appearance;
  var language;
  try {
    appearance = localStorage.getItem(appearanceKey);
    if (appearance === null) {
      var legacy = localStorage.getItem("lineae-docs-appearance");
      if (["light", "dark", "system"].includes(legacy)) {
        appearance = legacy;
        localStorage.setItem(appearanceKey, appearance);
      }
    }
    language = localStorage.getItem(languageKey);
  } catch (error) {}
  if (appearance !== "dark" && appearance !== "light") appearance = "system";
  if (!Object.hasOwn(languages, language)) {
    language = (navigator.languages.length ? navigator.languages : [navigator.language])
      .map(function (locale) { return locale.toLowerCase().split("-")[0]; })
      .find(function (locale) { return Object.hasOwn(languages, locale); }) || "en";
  }
  var root = document.documentElement;
  root.dataset.themePreference = appearance;
  root.dataset.theme = appearance === "system"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : appearance;
  document.querySelector('meta[name="color-scheme"]').content = root.dataset.theme;
  root.dataset.initialLanguage = root.lang === "en" ? "en" : language;
  if (root.dataset.initialLanguage !== root.lang.split("-")[0]) root.setAttribute("data-localizing", "");
  return { languages: languages, languageKey: languageKey, appearanceKey: appearanceKey };
})();
