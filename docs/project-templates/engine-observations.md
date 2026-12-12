# Lineae 模板相关的引擎与环境记录

2026-12-12 · macOS ARM64 · rtex 0.0.9 · TeX Live 2025 · LuaHBTeX 1.22

## 中文小说的局部刷新

保留原扉页。完整排版和 PDF 导出都成功，局部预览可能延迟，详情页已提示。直接调用 rtex 能复现，尚不能确认是引擎内部缺陷还是特定文档结构的兼容性问题。未修改编译器。

将 novel-zh 复制到新目录，让 COPY 指向副本。每次测试从未编辑的副本开始，执行以下命令。

```sh
rtex edit --project "$COPY" --find 四条船 --text 也 --wait 5
```

对同一段分别执行两轮，除表中改动外，插入文本、定位词、等待时间及工具链均保持不变。

| 条件 | 页数 | 可定位段落 | 5 秒内收到段落更新 |
| --- | ---: | ---: | ---: |
| 原样保留 `\maketitle` | 3 | 22 | 0/2 |
| 移除该命令 | 2 | 21 | 2/2 |
| 替换为 `\null\clearpage` | 3 | 21 | 2/2 |

原版选中了快速更新路径。另一次插入「 T」并等待 15 秒仍未收到段落事件。等页数对照说明单纯页数差异不足以解释现象，下一步可分别检查扉页生成的段落编号、位置映射和引擎重启原因。

桌面端参数复查使用新的原版副本。

```sh
rtex serve --no-picture-cache --project "$COPY" --main=main.tex \
  --build "$COPY/build" --eligibility allowlist \
  --compile-timeout-ms 30000 --pass-timeout-ms 60000
```

收到修订版 1 的 LayoutUpdate 后，在「四条船」后按 UTF-8 字节位置插入 Test，发送 request_layout 和 export_pdf。未观察到 ParagraphUpdate，engine_generation 从 0 变成 1。修订版 2 的 LayoutUpdate 编译成功，PdfExported 返回 Ok、converged 为真，导出文件具有 PDF 文件头。此项不阻止其他模板进入候选目录。复查时需连续编辑多处并核对整页和 PDF。

## 浏览器与桌面界面

- 毕业设计展板 fold-studio-zh 的工程创建、正文打开、源码中文输入与撤销、rtex 编辑和导出均已通过。浏览器正文模式点击文字后尝试插入“校样”，未观察到文字变化。独立页面与测试框架内均有该现象，还需排除自动化输入、焦点和大纸张坐标的影响。分栏与绘图主要通过源码编辑。四张海报暂缓默认上线。
- Playwright 自带 Chromium 无法注册 macOS Mach 通信端口，使用内置浏览器和独立站点临时目录完成创建检查。桌面两个启动冒烟命令均遇到系统服务连接错误，未在 50 秒内确认通过。桌面 UI、中文输入法组合、Windows 和实际打印尚待验收。

## 全仓库测试的环境差异

同一环境比较候选和原工作区快照，两个文件的四个失败用例和报错相同。保持原断言。

| 文件 | 现象 |
| --- | --- |
| tests/xelatex-1e-matrix.test.mjs | P066 缺少 cleveref.sty。E074-reference 缺少 STHeiti 字体 |
| tests/xelatex-references.test.mjs | 两个用例分别缺少 cleveref.sty 和 tex4ht.sty |

另有 36 项按测试条件跳过，其中 30 项要求 XeLaTeX 和 Poppler。后续在配齐同版本工具和字体的环境跑原用例。两个旧模板对 enumitem、algorithm2e 的依赖已在模板侧消除，未安装宏包或复制字体。
