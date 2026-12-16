# 维护用户手册

官网、网页编辑器和桌面编辑器使用同一份手册。新增章节可以参照「搜索使用文档」。

1. 在 [index.html](../app/docs/index.html) 的 `main` 中添加带有唯一 `id` 的 `section`。使用小写英文、数字和短横线，长度不超过 96 个字符。保持已发布的 `id` 稳定，旧客户端会用它打开在线章节。
2. 在同一文件的 `aside` 目录中添加锚点链接。目录和正文标题复用翻译键。在 [locales.js](../app/docs/locales.js) 的 `english` 中填写英文。普通文字用 `data-i18n`，带行内标签的段落用 `data-i18n-html`。
3. 标题和正文会自动参与搜索。只在有别名、缩写或相关命令时添加 `data-keywords`。关键词以空格分隔，命令保留反斜杠。新增章节无需改编辑器代码。

```html
<a href="#fractions"><span data-i18n="docs.fractions.title">分式</span></a>

<section id="fractions" data-keywords="分数 fraction \frac">
  <h3 data-i18n="docs.fractions.title">分式</h3>
  <p data-i18n-html="docs.fractions.body">在公式中输入 <code>\frac</code>。</p>
</section>
```

运行 `npm run build` 和 `node tests/workspace-navigation-browser.cjs`。在编辑器中用新标题和别名检索，并核对 `/docs/#fractions` 和 `/en/docs/#fractions` 的跳转。已安装的桌面版使用构建时的索引，打开的网页始终是线上版本。
