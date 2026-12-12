# Lineae 公开网站抓取与索引

## 部署前审计

官网通过 GitHub Pages Actions 发布。Node 22 和 esbuild 打包编辑器，现有暂存脚本把原生 HTML、CSS 和 JavaScript 发布到三个公开页面。原始 HTML 含中文正文和标准 HTML 链接，运行脚本后同一 URL 可根据浏览器偏好显示其他语言。英语渲染检查确认三个页面都能正常显示。单个 URL 提供语言切换，因此不使用 `hreflang`。

| URL | 部署前 HTTPS GET | 索引配置 |
| --- | --- | --- |
| `/` | 200，打开编辑器 | 可抓取，HTML 使用 `noindex, follow`，不进 Sitemap |
| `/homepage/` | 200，产品首页 | 自指 HTTPS canonical，纳入 Sitemap |
| `/docs/` | 200，使用文档 | 自指 HTTPS canonical，纳入 Sitemap |
| `/donate/` | 200，捐献说明 | 自指 HTTPS canonical，纳入 Sitemap |
| `/homepage`、`/homepage/index.html` | 分别为 301、200 | 最终使用 `/homepage/` 的 canonical |
| `/robots.txt`、`/sitemap.xml`、`/llms.txt` | 404 | 由 Pages 部署发布 |

部署前四个页面均无 canonical、robots meta 或 `X-Robots-Tag`。自定义域名直接使用 GitHub Pages，响应显示 GitHub 和 Varnish，检查中没有发现外置代理或 WAF。用各搜索爬虫的 UA 请求产品首页均返回 200。这些探测只能验证所测网络路径上的响应，实际爬虫的访问和收录状态须在平台端确认。

GitHub About 原来使用 HTTP 和无尾斜杠的官网链接。新链接与 README、官网源码入口和结构化数据共同指向同一项目。公开文档以本地原生 `.tex` 的工作流说明与 Overleaf 和 LyX 的差异。 [Overleaf 项目协作](https://docs.overleaf.com/collaborating/sharing-a-project) · [LyX 文件格式与兼容性](https://wiki.lyx.org/FAQ/Compatibility)

GitHub Pages 已启用 **Enforce HTTPS**。原有路径继续可用，HTTP 请求由 GitHub 跳转到 HTTPS。 [GitHub Pages HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)

## Pages 构建

- Pages 在上传前校验公开页面的初始 HTML、元数据、JSON-LD、canonical、同站链接、锚点、媒体及 robots 规则。Sitemap 只发布上表三个公开内容页。每页的内容指纹包含 HTML、对应的翻译文案和媒体，版本化资源的缓存参数不参与比较。修改日期来自 Git 历史，指纹相同就沿用已经发布的日期。 [Google Sitemap 指南](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) · [Google canonical 指南](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) · [Schema.org SoftwareApplication](https://schema.org/SoftwareApplication)
- `robots.txt` 允许搜索爬虫读取公开内容，并单独列出允许训练抓取的 GPTBot 与 ClaudeBot。编辑器保留抓取权限，使爬虫能读到 `noindex`。站点不发布私人文档或账号页面。 `llms.txt` 是可选的项目入口摘要。 [Google robots meta](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) · [Google AI 搜索指南](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) · [Bing 网站指南](https://www.bing.com/webmasters/help/bing-webmaster-guidelines-30fba23a) · [OpenAI 爬虫](https://developers.openai.com/api/docs/bots) · [Anthropic 爬虫](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) · [Perplexity 爬虫](https://docs.perplexity.ai/docs/resources/perplexity-crawlers)
- Pages 成功发布后，IndexNow 校验线上 Sitemap 和根目录验证文件，只提交新增、内容变动或移除的 URL。没有差量时跳过请求。若提交任务暂时失败，可对同一 GitHub Actions 运行重跑失败的任务。HTTP 200 表示已收到请求，202 表示密钥仍在验证。 [IndexNow 协议](https://www.indexnow.org/documentation)

## 维护者首次提交 Sitemap

1. 在 Google Search Console 的资源选择菜单打开 **添加资源 → 网址前缀**，填写 `https://lineae.aminiam.com/`。有已验证的资源时可以直接选用。使用 **HTML 文件** 验证时，将下载的原文件加入 `apps/web/` 并发布，确认通过官网根目录的同名 URL 可以访问，回到控制台点击 **验证**。 [Google 所有权验证](https://support.google.com/webmasters/answer/9008080)
2. 打开该资源的 **索引 → 站点地图**，在 **添加新的站点地图** 输入 `sitemap.xml` 并提交。需要确认单页抓取结果时，在 **网址检查** 输入 `https://lineae.aminiam.com/homepage/` 并点 **测试实际网址**。 [Google 提交 Sitemap](https://support.google.com/webmasters/answer/7451001) · [Google 网址检查](https://support.google.com/webmasters/answer/12482179)
3. 在 Bing Webmaster Tools 打开 **Add a site**，从已验证的 Google Search Console 导入，或手动添加 `https://lineae.aminiam.com/`。选择 XML 文件验证时，将提供的 `BingSiteAuth.xml` 加到 `apps/web/` 并发布。验证后选择 **Sitemaps → Submit sitemap**，提交 `https://lineae.aminiam.com/sitemap.xml`。 [Bing 添加和验证网站](https://www.bing.com/webmasters/help/add-and-verify-site-12184f8b) · [Bing Sitemap](https://www2.bing.com/webmasters/help/sitemaps-3b5cf6ed)
