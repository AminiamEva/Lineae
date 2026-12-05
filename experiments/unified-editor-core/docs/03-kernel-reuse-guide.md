# 03 — 内核复用指南 (unified-editor-core kernel)

> 状态:Phase 3 交付文档(2026-12-02)
> 分支:experimental/unified-editor-core
> 读者:准备在另一个引擎(例如 PR #81 方向、桌面嵌入或独立实验)中
> 复用本内核代码的工程师

本文档说明内核原型各模块的职责、必须保持的不变量、与排版引擎
(rtex) 的协议契约,以及把代码接入另一个引擎的检查清单。

## 1. 定位

`prototype/` 是"单权威编辑内核"的实验实现:段落模型是编辑权威,
TeX 排版结果经版本门控后单向回流为几何,只有一层绘制
(canvas),没有双平面补偿(无 confirm 交换、无 draft mask、无光标
滑翔)。它验证的命题见 `docs/02-adr-editor-core.md`:用结构不变量
取代补偿层,能否在真实输入路径上达到与基线可比或更好的编辑体验。

内核不包含:分页、表格、数学、样式工具栏、文件系统集成。这些留给
宿主引擎。

## 2. 模块地图

| 文件 | 职责 | 复用方式 |
| --- | --- | --- |
| `web/kernel/session.mjs` | rtex WebSocket 协议客户端:按 cmd 名关联回复、同 cmd 请求 FIFO 串行化、事件分发 | 原样复用(仅依赖 rtex serve 协议) |
| `web/kernel/engine.mjs` | 引擎侧状态:pages/placements/spans、修订号单调门控、frame 生命周期事件 | 原样复用 |
| `web/kernel/model.mjs` | 段落文档模型:事务、精确逆操作、撤销/重做、复合操作(paste / replace-range-undo) | 原样复用(纯逻辑,无 DOM) |
| `web/kernel/projection.mjs` | 源码↔模型文本映射:escape/unescape、UTF-8 字节切片/拼接、span 过滤 | 原样复用 |
| `web/kernel/editor.mjs` | 控制器:模型↔引擎↔几何的编排、源码镜像与 srcBounds、reconcileSpans、frame 升级门控、光标/选区 | 原样复用;渲染接口需替换 |
| `web/kernel/geometry.mjs` | 段落几何:从页面 dl / 段落 dl 构建行,空段落合成几何,覆盖校验 | 原样复用 |
| `web/kernel/predict.mjs` | 本地断行预测:用度量源(自身或邻段)的字形宽度预测新文本的行 | 原样复用 |
| `web/kernel/renderer.mjs` | canvas 单层绘制:行字形、光标、选区、字体加载与 advance 度量 | **替换点**:宿主引擎用自己的绘制后端实现同一接口 |
| `web/kernel/input.mjs` | 输入面:隐藏 textarea 承接键盘/IME/剪贴板,再表达为模型操作 | 可直接复用;宿主若有原生输入路径可替换 |
| `host/proto-host.cjs` | Node 宿主:静态页 + rtex serve 桥 + 字体白名单服务 | 参考实现,按宿主环境替换 |

`web/main.mjs` 是接线样例:实例化 Editor、持久化源码、暴露
`window.__lineae` 测试句柄。

## 3. 数据流

```
真实输入 (textarea/keydown/IME/clipboard)
  -> InputSurface 回调
  -> Editor.transact(ops)          // 模型事务 + 源码镜像编辑
       model.transact              // 权威:记录精确逆操作
       applyMirrorEdits            // 源码镜像同步 + srcBounds 重算
       engine.edit(start,end,text) // UTF-8 字节偏移
  -> rtex 重编译 -> LayoutUpdate / ParagraphUpdate
  -> Engine 门控(修订号单调,拒绝过期帧)
  -> Editor 按 frame 升级几何:predicted -> warm -> authoritative(永不降级)
  -> Renderer 单层重绘(行、光标、选区)
```

关键点:模型先变(立即可交互),预测几何同步给出新行(光标不漂移),
warm/权威几何到达后原位替换;任何旧修订号的帧被拒绝而不是应用。

## 4. 必须保持的不变量

以下不变量是结构性的,复用者改动任一模组时不得破坏:

1. **段落文本永不含 `\n`**。换行只以段落分隔符存在;源码投影中相邻
   段落以 `\n\n` 分隔(见 §5)。粘贴、替换、撤销/重做都必须把多行
   文本拆成段落(复合操作),禁止出现内嵌换行的段落。
2. **模型只能经事务修改**;每个操作返回它的精确逆操作;复合操作
   (paste-undo / replace-range-undo) 的逆在应用时才会生成新段落 id,
   重做必须复用这些 id(undo 时分裂产生的 id 在 redo 时原样使用)。
3. **连续打字合并为一个撤销组**(coalesceTyping),平台标准行为。
4. **源码偏移一律 UTF-8 字节**;`srcBounds[i]` 精确覆盖段落 i 的
   escape 后文本,段间分隔符是紧随其后的 2 个字节;`srcBounds[0].start`
   是稳定锚点,正文编辑不移动它。
5. **TeX 会塌缩空段落**:空段不产生 Body span、不产生 dl 行;dl 行的
   `par` 字段只给非空 TeX 段落编号。模型↔引擎对齐(geometries、
   bodyParIds、reconcileSpans)必须跳过空段计数,否则所有后续段落的
   映射整体错位(Phase 3 实测踩坑,见 `phase3/probe-par-shapes.cjs`)。
6. **帧出处单调**:predicted < warm < authoritative,权威帧只在该段
   文本未再变时落地;`versions.source_revision < sourceRevision` 的
   更新一律拒绝。
7. **引擎编辑必须串行等待回复**;edit 回复的 `source_revision` 是应用
   前的基础修订号(edit_id − 2),用于校准本地修订计数。

## 5. rtex serve 协议契约(内核依赖的子集)

| 命令 | 载荷 | 回复 |
| --- | --- | --- |
| `set_document` | `{cmd, text}` | `result.source_revision` |
| `edit` | `{cmd, start, end, text}`(UTF-8 字节偏移) | `result.source_revision`(基础修订号) |
| `request_layout` | `{cmd}` | 无结果;后续 LayoutUpdate 携带结果 |
| `spans` | `{cmd, path}` | `spans: [{kind, id, range{start,end}}]`(kind ∈ Preamble/Body/Trailer,字节偏移) |

事件:`LayoutUpdate{versions, pages_changed:[{page, dl, hash, exact}]}`、
`ParagraphUpdate`、`EngineState`、`Diagnostics`、`SessionFailure`。
同 cmd 回复按序;页面 dl 只在页面内容变化时出现在 pages_changed。
空正文没有任何 Body span(内核保持一个空段落模型与 `srcBounds`
对齐)。dl 行 `par` 与 Body span 均按"非空 TeX 段落"编号。

## 6. 接入另一个引擎的检查清单

1. **引擎桥**:按宿主环境实现 `proto-host.cjs` 的等价物(rtex serve
   子进程 + JSONL 转发 + 字体服务);或复用 Session/Engine 直接连到
   既有 rtex 会话。
2. **启动序列**:Session → 等 `EngineState: Ready` → `set_document`
   → `refreshSpans` → `buildModelFromSource` → `requestLayout`。
   见 `editor.mjs` 的 `boot()`。
3. **输入面**:复用 InputSurface(隐藏 textarea,IME 组合、剪贴板、
   全键盘路径已通过验收测试);原生输入环境可自实现同一回调接口。
4. **渲染后端**:替换 Renderer,实现行/光标/选区绘制与
   `measureAdvance(fontId, slot)`(预测度量依赖它)。几何对象
   (ParagraphGeometry/Row)与绘制无关,可直接消费。
5. **验收**:`host/acceptance-test.cjs`(Phase 1,14 项真实输入路径)
   与 `host/acceptance-phase2.cjs`(frame 生命周期)必须通过;
   对照测量用 `phase3/compare.cjs`(同机同文档同操作序列三路线)。
6. **纪律**:测试只走真实输入路径;不降低断言标准;不删除既有测试。

## 7. 运行方式

```sh
# 启动原型宿主(默认 8799;验收测试需先启动宿主)
cd prototype && PROTO_PORT=8799 node host/proto-host.cjs
# 浏览器打开 http://127.0.0.1:8799/

# 验收套件(宿主已启动时)
cd prototype && node host/acceptance-test.cjs      # Phase 1
cd prototype && node host/acceptance-phase2.cjs    # Phase 2

# Phase 3 对照(自动起宿主/静态服务)
node phase3/compare.cjs baseline 1                 # 路线 A:main 基线
node phase3/compare.cjs prototype 1                # 路线 C:本内核
# 产物:phase3/artifacts/<target>/run-<n>/measurements.jsonl + 截图

# 已知问题复现
node phase3/repro-paste.cjs
```

## 8. 已知限制(截至 2026-12-02)

1. **粘贴/撤销/重做后的引擎源码分歧(未修复,复现稳定)**。序列:
   跨段删除 → Ctrl+Z(复合逆操作触发
   `rebuildSourceFromModel` → `set_document`)→ Ctrl+Y → 全选/复制/
   End/Enter/粘贴 → CJK 连打。症状:重做后引擎侧源码丢失
   `\end{document}` 的反斜杠,此后每次 spans 回复都把尾行
   `end{document}\n` 报为 Body 段;`reconcileSpans` 永远无法再与模型
   对齐(`bodyParIds` 保持空);LayoutUpdate 不再携带 pages_changed;
   连打段落的几何停留在合成空行(`coversText()` 为 false),settle
   门控失败。字节级证据与复现见 `phase3/repro-paste.cjs`。这是
   Phase 3 对照验收(compare.cjs)未全绿的唯一阻断项;修复方向应从
   set_document 与紧随其后的 edit 在引擎侧的落点差异入手。
2. **空段落几何是合成的**(引擎不输出任何行),权威帧对空段永不出现
   ——按设计如此;预测度量取最近邻非空段。
3. 原型仅取第 1 页 dl,无分页。
4. IME 组合路径已覆盖验收测试,但长组合串的边缘行为未穷尽。

## 9. Phase 3 状态

对照基础设施完成:compare.cjs(同机同文档同操作序列、延迟 P50/P95、
字形位移、wrap 稳定性、截图、内存/CPU),baseline 路线 run-1 产物已
留存;prototype 路线因 §8.1 的已知问题在连打 settle 处失败。ADR
最终裁决(可行/终止)待该问题修复后按 `docs/02-adr-editor-core.md`
的判据给出。
