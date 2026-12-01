# 现有编辑器内核架构分析(Phase 0)

> 状态:进行中。本文档汇集对 main 混合引擎、PR #81 行列混合扩展、
> 历史原生编辑器的架构分析,以及本机基线复现结果。供 ADR 决策引用。

## 1. main:双平面混合引擎

原则(见 `docs/engineering/hybrid-engine-stabilisation.md`):
**TeX 是最终排版权威,ProseMirror 是编辑与历史权威**。两套权威同时在
页面共存,靠一系列补偿机制保持一致。

### 1.1 两个排版平面

- **DOM 平面**:ProseMirror 文档页(`.document-page`),浏览器对文本做
  塑形、折行、分页;输入、模型、历史都在这一层。
- **原生平面**:rtex/LuaLaTeX 编译出的 display list,画在原生 canvas
  sheet 上;分页、行断、字形位置以 TeX 为准。

### 1.2 关键耦合与补偿机制(main 现有实现)

- 连续覆盖层 `body.native-tex-rich-edit`:`--native-edit-clip` clip-path +
  `--native-edit-shift` translate 逐帧补偿两平面的位置差。
- `.native-draft-mask` 遮罩:脏段落覆盖其过期的原生行,直到两边重新一致。
- `main.native-ink-confirmed{opacity:0}`:确认后的 DOM 墨迹隐藏,露出原生墨迹。
- 草稿墨迹保留(`native-draft-ink.mjs`)、warm rows(只重排变化段落)、
  `data-paint-revision` 印章门控所有命中/遮罩/光标。
- 光标滑翔动画:从 DOM 绘制位置动画到原生位置
  (`caret-motion.js` / `selection-motion.js`)。

### 1.3 已有稳定化成果(主分支性能基线)

- 输入/光标 P50 6.9ms、P95 10.1ms(160 动作种子,见工程文档)。
- latest-input-to-sheet P95 1742ms;894 次浏览器布局 99ms;
  144% 缩放下最大汉字字形位移 0.102px。

## 2. PR #81:行列混合扩展(只读分析)

PR #81(分支 codex/hybrid-lines-and-cells→main,87 commits,头 d670f279,
仍未合并)在 main 之上引入"lines and cells"交换单元。**本实验不预设其
技术路线必须被继承**,仅作为架构证据分析。要点:

- **交换单元细化**:恰好一个 textblock 标记 `data-native-live-block`
  (选区所在段落,或表格整体);其余段落 DOM 墨迹 `opacity:0`,由原生
  canvas 显示已确认段落。装饰只做 tracking,避免 PM observer 重新解析
  导致 MathLive/组合文本节点被摘除。
- **观察管线**:模块 worker(`observation-{client,transfer,worker}.mjs`),
  `prepare/read/finish` 协议,传输打包去重、每 1024 字形或 6ms 让出主
  线程;`projection.mjs` 共享 prose/math 两路的 sourceStructure;
  worker 只保留一个 candidate,key 不符即抛 "Expired document
  observation"。
- **状态版本化**:所有原生事件带 `versions:{source_revision,
  layout_version}`(Rust `tex_session.rs`);web 侧 `recordedVersions`
  丢弃旧版本事件;`canPresent(revision)` 要求 richSources 含该版本
  **且** `binding.doc === editor.state.doc`(发出该源的 doc 实例仍在挂载);
  warm frames 置 `paintedDocument=null` 禁止授权 DOM 查询。
- **可断词**:超宽拉丁词包 `\tl_map_tokens` 断词结构,配合编辑器侧
  `breakableWord` mark(关闭 kern/liga、`geometricPrecision`、整词
  移动),让 DOM 折行与 TeX 一致。
- **表格**:整表作为 live block,cell 段落为编辑目标;命中按网格地址
  `cellPoint` 转发,CSS/TeX 边框取整差异显式补偿。
- **已知问题(来自其工程文档与 diff)**:
  - Windows 语料负载下输入帧 P50 41.2ms(轻载 9.6ms,最终空闲确认
    2779.8ms);8489 公式文档打开 56.9s;`arxiv-2611.21010` 超过 90s
    打开期限;旧同步投影路径阻塞 UI 1064–1862ms(worker 引入前)。
  - 正确性依赖浏览器塑形与 TeX 一致(捆绑字体、geometricPrecision、
    断词禁 kern/liga、CSS zoom 缩放度量)——任何偏差都会移动软折行。
  - 坐标补偿层:pin/shiftX/shiftY、软折行光标侧修正、表格边框取整。
  - 强制回流:`domObserver.flush()` 于装饰事务前与超宽断词预绘前;
    `updateParagraphInPlace` 同步 getBoundingClientRect。
  - `opacity:0` 的非 live 段落会"使相邻段落的 DOM 选区端点失效"
    (Enter 场景)。
  - 物理 IME 候选窗未测量;空白对照单元格无测量。

## 3. 历史原生编辑器(单平面,已被替换)

分支 `origin/codex/native-tex-integration`(f78b194 "Add a directly
interactive native TeX editing surface",后续并入过 main 又退出):

- 布局**只来自** TeX display list;LuaTeX `\attribute65000` 逐字素插桩,
  字形标签映射回 UTF-16 源偏移;插桩编译通过后才接受几何。
- 光标停靠点来自字形盒;输入走隐藏 textarea。
- 每次编辑 = 源 patch → PM 事务 → 引擎重编译 → 几何 → 光标恢复。
- **被替换原因**:每次按键都要等完整编译,延迟不可接受;叠加在 PM 上
  的双权威(隐藏输入 + 权威几何)与 main 的混合引擎同源。

## 4. 本机基线复现(web 模式,2026-12-01)

Playwright 驱动真实输入路径(`experiments/unified-editor-core/baseline/`,
产物 `artifacts/`)。web 模式无原生引擎,DOM 单平面分页。

- 输入→DOM 墨迹延迟:首块 38.1ms;稳定后逐块 13.8–22.8ms;
  12 键连打 P50 13.4ms / P95 26.3ms / max 26.3ms。
- **空格在输入后被瞬时改写为 U+00A0**(再异步还原)——输入内容与模型
  内容存在瞬时不一致,任何以"输入了什么"为断言的测试都会踩中;
  也说明模型会被异步重写(源回写往返)。
- 光标滑翔:方向键导航后 painted 光标与 DOM 光标相差 24px(x 轴),
  `glide:true`——光标在屏上可见地漂移一段距离(设计行为,但属于
  "光标漂移"现象)。
- 字形稳定性:2.5s 内 maxDx/maxDy = 0(web 模式无原生确认步骤)。
- **撤销缺陷(两次复现)**:全选删除全部内容后 Control+z,2s 内内容
  完全不恢复(一次);另一次只恢复第一段。根因线索:main.js 中空文档/
  会话重导入会重置 PM 历史("session re-import reloads text the undo
  lineage still describes",main.js:2081、2106、2545)。
- 桌面基线:环境修复中(LuaLaTeX 缺失包已装:texlive-luatex、
  texlive-lang-chinese);Xvfb + xdotool 真实 X11 输入路径,
  `type --window` 合成事件被 GTK/WebKit 忽略,须用 XTEST 路径。

### 4.1 桌面基线(真实 LuaLaTeX 引擎,2026-12-01,产物 desktop-swap/)

- 环境:Xvfb :99 + Tauri 桌面应用 + xdotool XTEST 真实 X11 输入;
  修复 texlive-luatex / texlive-lang-chinese 缺失后原生编译通过
  (`first-native-typing.png`)。
- **确认交换(文字跳动)逐帧捕获**:输入结束后,整段 DOM 墨迹被原生
  TeX 墨迹替换。ASCII 段:末键后 ~0.9–1.0s 交换,文本区 2674px 变化
  (`pre-post-swap.png`);CJK 段:末键后 ~0.3–0.5s 交换,4406px 变化;
  差异图(`cjk-diff-zoom.png`)显示**整行每个字形都重绘**——DOM 塑形
  (不规则间距)被 TeX 塑形(一致间距)替换,即用户感知的"文字跳动"。
- **撤销:桌面正常、web 失败**。同样 Ctrl+A → Backspace → Ctrl+Z 序列:
  桌面原生模式完整恢复(含选区,`undo-side-by-side.png`);web 模式
  2s 内零恢复。说明撤销语义**依赖运行模式**,web 会话重导入路径有缺陷。
- CJK 输入经 XTEST Unicode keysym(U+XXXX)可正常进入编辑器。

## 5. 问题归纳(为什么需要新内核实验)

1. **双排版权威 + 补偿层**:DOM 塑形与 TeX 塑形必须逐像素一致,靠
   clip/shift、mask、geometricPrecision、禁 kern/liga、取整补偿维持;
   任何偏差表现为跳字/残影/选区错位。PR #81 在补偿层上加码,没有
   消除双权威。
2. **模型被异步重写**:输入→模型→源往返会重写文档(空格 nbsp 瞬时
   改写、空文档重导入重置历史),破坏"输入即所见"与撤销语义。
3. **撤销/重做在空文档边界失效**:会话重导入重置 PM 历史,导致
   全删后不可撤销。
4. **光标漂移**:双平面光标滑翔动画、DOM/原生位置分歧是常态而非异常。
5. **历史教训**:单平面原生(每次按键整编)太慢;双平面混合复杂且补偿
   脆弱。新内核需走"单一权威几何 + 增量重排"路线,由本实验验证。
