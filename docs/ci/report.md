# CI/CD 重构交付审计

审计基线：`5c31e5c3fac616754785b5c05dc2798266190cbc`。所有测试、断言、容差、测试数据、产品代码、签名策略、CLA 和 Rulesets 均未由本次重构修改。期间 main 更新到 `29d2ff413c43b502e4e0a5aa952092de2ea72753`，已合入本分支，保留宣传页样式和 Pages 备案页脚，不覆盖协作者工作。

## 职责与依赖

| 原职责 | 新职责 |
|---|---|
| desktop.yml 在 Windows 串行运行全部 Web 验证、Rust、安装包和 Smoke | 保留手动入口；web-ci 的 editing/layout/project 三组与 desktop-ci 的 Rust/安装包并行，发布另设 Job |
| native-tex.yml 每个平台单个大 Job，浏览器失败延后报告 | 保留全部手动参数；native-ci 分为三平台 browser 和 geometry 两个矩阵；内部引擎、Rust、记录页和 WebView 按实际依赖分阶段，失败直接报告 |
| macos-release.yml 自动预览、Tag、手动构建混合 | 因现有 native-math-baseline 测试明确冻结入口和 Job 依赖，保留真实协调器，加入变更检测；实现复用 web-ci、desktop-ci、native-ci、macos-build、desktop-preview、desktop-release |
| pages.yml 重跑 Linux 测试并部署；成功后仍重复部署 | 保留手动入口；自动调用复用同次运行、同一 SHA 的已验证 Web Artifact，严格校验后部署一次 |
| linux-release.yml | 保留原 Linux 包构建、版本、架构及校验和验证 |
| cla.yml | 字节及行为不变 |
| 无统一 PR Gate / Nightly / Benchmark 入口 | ci.yml 协调 PR、手动及可复用验证；nightly 全量验证并补齐 macOS/Linux 包；benchmark 保留原性能测量参数和全部正确性前置验证 |

PR / 手动完整验证：

```mermaid
flowchart LR
  D[Change impact] --> L[Linux Web]
  D --> W[Windows: editing / layout / project]
  D --> N[Native: browser x 3 + geometry x 3]
  D --> P[Windows Rust + packages + smoke]
  L --> G[CI Gate: always]
  W --> G
  N --> G
  P --> G
```

main 与 Tag 仍从 macos-release 的现有入口进入，复用相同子系统实现。main 的预览依赖仍为 `[web, build, windows, native]`；Tag 正式发布依赖仍为 `[web, build, windows, linux]`。Windows 的三组通用测试和安装包并行，macOS 包同时构建。Pages 仅依赖 Linux Web 成功，保持原有独立 Web 部署门槛。所有出版 Job 均保持不可自动取消；普通 PR/分支验证按事件、PR/ref、子系统取消过期任务，Nightly 和手动 Benchmark 独立。

## 测试守恒与去重

完整、可复核的迁移表见 [migration.md](migration.md)，每项的命令、参数、平台、环境、原触发条件、发布门槛、前置资源、递归测试模块和新位置见 [migration.json](migration.json)。原始六个 Workflow、npm 入口、全部被调用脚本源文、50 个 Rust 测试声明和 511 个测试资源的哈希见 [baseline.json](baseline.json)。

`node scripts/ci/inventory.mjs` 与 `node scripts/ci/conservation.mjs` 通过：77 个平台/步骤记录全部映射。后者还逐段验证原 Native 大脚本拆分后的每一段命令和环境，保留普通 Cargo lib、显式 ignored real_native（包括 test-threads=1）、内联 raster 断言、Recorded Pages、三个原生 WebView 以及两个 Windows 嵌入模式。

仅消除同一运行、同一 SHA 的 Linux Pages 与 Linux release Web 交集：相同 Ubuntu 24.04、Node 22、lockfile、MathLive、前端构建、Chromium 和无区别环境下的 Node 文件级测试及 editor/shortcuts/shortcut-priority 浏览器调用。保留两套入口测试的并集，包括 enable-ctex、math-editing、release-policy、native bridge。不同平台、TL_REPO 环境、PDF.js 前置资源和原生 WebView 的测试均未以“重复”为由移除。

## 变更路由

| 路径 / 事件 | 选择 |
|---|---|
| README、许可/贡献文档、docs 下明确的文档/图片 | 无产品验证，Gate 明确记录合法跳过 |
| app 宣传页及备案资源 | Linux Web；main 更新 Pages；不构建桌面预览 |
| XeLaTeX、LuaLaTeX、rtex、共享编辑器、数学、混合引擎 | 全量；这些代码互相导入，尚无证据支持更窄隔离 |
| Rust/Tauri、共享构建脚本、依赖/lockfile、测试/fixture、CI/发布配置 | 全量 |
| docs 中 JSON/HTML、未知路径、空/失败/不完整 diff | 全量 |
| 新分支、手动完整验证、Tag、Nightly | 全量；发布策略另由既有发布入口决定 |

PR 使用实际 base/head 的 merge-base 到 head；Push 使用 before..after，覆盖多提交和强制更新。`--no-renames --name-only -z` 同时覆盖重命名前后路径及删除，避免特殊文件名拆分；SHA 校验、历史缺失或 Git 错误均扩大范围。输出文件只写布尔标志，文件名不能通过换行伪造选择结果。Checkout 本身失败时 Gate 失败，绝不会生成绿色跳过。

临时基础设施验证覆盖 26 个路由/传输场景和 389 个 Gate 状态组合，见 [routing-verification.json](routing-verification.json)。必需 Job 的失败、取消、非法 skipped、未完成或缺失结果均拒绝；只有明确未选择且实际 skipped 才合法。没有将必要 PR 测试挪到 Nightly。

## 缓存与 Artifact

* npm 使用 setup-node 的 lockfile 缓存；不缓存 node_modules。Rust 继续使用原 rust-cache 工具链/依赖缓存，Native debug 和平台包维持独立上下文，所有测试仍执行。
* Playwright 使用 OS、CPU 架构及 lockfile 的精确 key，并继续执行原 Chromium 安装命令。Linux Native 继续安装其系统依赖。
* TeX Live 固定 2025 tlnet-final；缓存绑定目标架构、安装脚本和 Native Workflow，去掉过宽恢复前缀；安装、format 和字体准备仍验证执行。
* rtex 仅缓存固定发行归档，key 包含 OS、架构和预期 SHA256，每次命中仍校验归档，再提取并供桌面 staging 复用。PDF.js 的原 SHA512 和 MathLive 的原集成检查均保留。
* Web Artifact 名称绑定 SHA 和 run_attempt；manifest 还绑定 run ID、Node 主版本、OS、架构、lockfile 和每个资源 SHA256。只从当前运行下载，不使用 workflow_run、不从 PR 或其他 commit 搜索发布产物。Pages 的缓存版本化和宣传页/备案资源 staging 发生在恢复验证后。
* 已实际下载初轮的 17 MB Web Artifact，验证 GitHub ZIP 摘要及 295 个资源，见 [artifact-verification.json](artifact-verification.json)。已验证错误 SHA、错误 attempt 和文件损坏都会拒绝。
* Windows 与 Native 前端打包仍保留各自生成环境。esbuild 本身约一秒；未为节省这一秒引入跨平台大 Artifact 传输或推断其等价性。当前拆分增加了一些初始化成本，见下述实测限制。

## 实测时间与资源

原始 Job/Step 记录在 runs-before 和 run-full-*.json，汇总见 [timings.json](timings.json)。Runner Time 为所有实际运行 Job 的 startedAt..completedAt 之和，不是计费倍率，不计 skipped Job。缓存冷暖未做受控实验，失败提前退出的全局运行不可直接当作性能提升。

| 运行 | Wall-clock | 累计 Runner Time | 结论与限制 |
|---|---:|---:|---|
| 原成功 PR 46272658952 | 716 s | 708 s | 旧单 Windows 串行路径，源码较早 |
| 原基线 main 46274419557 | 769 s | 1702 s | Native 失败提前退出；Windows 全部成功 |
| 原基线 Pages 46274419443 | 168 s | 161 s | 与上一运行重复 Linux 通用验证，且执行两次部署 |
| 初轮全量 46276774852 | 390 s | 2239 s | 新增全量 Linux 包；Native 仍在前部产品失败处退出，不能与原全局总数作等价比较 |
| 最终全量 46277730834 | 756 s | 3527 s | 原先被回放失败阻断的 Rust/编译/WebView 已执行；仍有产品失败，不能声称全局资源下降 |

可比较的**成功 Windows 验证+打包子图**：原基线串行 Job 766 s；初轮三个 Web 分组加桌面 Job 同时运行，最长 Job 356 s，累计 812 s。观察到关键等待减少约 410 s（53.5%），累计 Runner 增加 46 s（约 6%）。这说明并行化减少等待，并不自动节省计算资源；不是受控的冷/热缓存性能保证。

减少重复 Linux 测试、避免纯文档/宣传页触发桌面矩阵、取消旧 PR，以及复用已校验 rtex/Pages 资源，会按执行结构减少计算和下载。但当前没有同路径、同缓存、同成功终点的新旧受控运行对照，**不宣称已测得全局 Runner Time 净节省**。最终全量反而执行了更多原本被产品失败阻断的既有验证；该资源投入是正确性要求。

## 结果、失败与未验证范围

本地 1473 项现有单元测试全部通过。actionlint 1.7.7 通过；Bash -n、PowerShell AST 解析覆盖全部 Workflow run blocks，原发布脚本语法通过。两轮真实 Actions 展开了完整矩阵、Reusable Workflow、缓存、Web Artifact 和三平台包；Windows 包装后 WebView2/离线 PDF smoke、macOS ad-hoc 签名/DMG/ZIP/离线 smoke、Linux 版本/架构/Checksums 均成功。

最终运行中，三个平台的 rtex probe 和常规 Rust 测试均成功；显式 real_native 在 Windows/macOS 成功，Linux real_native_session 在 tex_session.rs:1852 报告 revision 1 未收敛。三个原生 engine-off WebView smoke 均成功。Windows Native 输入和嵌入编辑未通过；Native-only 三平台失败；Windows 分页测试在初轮成功、最终轮失败。失败继续反映为红色 CI Gate，没有允许失败、降低阈值或将 Gate 绕绿。

基线 46274419557 已在 native-hybrid-baseline-browser.cjs:356 出现同样的 60 s 回放超时；更早运行 46273383831 已有分页失败。固定原始 commit 的 browser-only 复现运行 46277262390 三平台均失败于旧组合步骤。新拆分使 Native-only 的 :317 空 model 访问、Linux 原生 session 未收敛和 Windows 输入失败可以被独立报告；这些路径此前往往未到达，**不能声称每一项都已有单独的基线复现证据**。产品代码和测试未改变，这些问题保留待产品开发处理；不会通过改断言来解决。

真实 Tag/Release Assets 发布和签名凭据流程未执行；没有为验证创建正式 Tag 或真实 Release。1000 次编辑及 10/100/300 页性能测量未重跑，其原命令、输入、环境、超时表达式及输出保留。

Pages 已在合并后的 main（5b3980036ecf627d2f72fc3fc091419787d2a9a1）通过现有手动入口完成生产部署：[46280595837，含完整 Job/Step 记录](https://github.com/AminiamEva/Lineae/actions/runs/46280595837)。相同 Linux 测试、只读权限审计、同次运行 Artifact 下载与 manifest 校验、版本化、宣传页/备案资源 staging、上传和单次 deploy 均成功。本机读取正式站点 HTTPS 时遇到 EOF，因此直接网络访问和现场浏览器体验不列为已验证。

自动 main 运行 46280287540 的 Linux editor.cjs:1976 曾在原 4000 ms 等待处失败，阻止其 Pages Job；该记录保留。随后独立手动入口成功不能证明这个间歇性产品问题已修复。为释放 Runner 给最新 main，已取消本任务已合并 PR 的过期验证及已确认启动成功的无发布手动协调器运行；它们不作为成功样本，前述两轮已完成全量和失败证据均保留。

正式 Tag 缺少 Native TeX 门槛、独立 Windows 手动发布只要求原 Windows 门槛，是既有政策，未擅自收紧或弱化。未来可以由维护者另行决定是否统一。默认分支上的定时 Nightly 要合并后才会生效。运行部分失败 Job 后，若 Web 产物 attempt 已变化，应重跑完整验证，不复用旧 attempt Artifact。

## 明确答复

合并后核对发现一个基础设施启动问题（46279773454）：GitHub 即使跳过正式发布 Job，也会校验其可复用调用链；macos-release → desktop-release 的父调用缺少子层已有的 `actions: read`。已补齐这个只读能力，发布写权限不变。新增 `workflow-permissions.mjs` 在 Linux Web 的轻量验证阶段递归检查所有调用边（包括未执行的 Tag/发布路径），静态复现原错误并验证修复；这补足 actionlint 和手动完整测试未覆盖的权限校验。该错误与上述产品失败分开记录。

| 问题 | 答复 |
|---|---|
| 遗漏测试 / 新增测试用例 / 修改断言？ | 均为 0；77 项执行记录全部映射，511 个测试资源保持不变。新增的是 CI 基础设施检查，不是产品测试用例。 |
| 丢失平台或引擎模式？ | 未丢失，所有原矩阵、环境变体和可选性能/输入探针保留。 |
| 弱化发布门槛？ | 没有；签名、Tag/版本、校验和、草稿后发布以及原 Native 门槛差异均保留。 |
| 错误跳过可能？ | 当前审查和场景未发现；未知/歧义默认全量，Gate 拒绝非法跳过。未来新增文档依赖仍需维护影响分析，不能保证任意未来依赖绝无误判。 |
| 全量模式覆盖原语义？ | 执行图和命令守恒检查通过；实际运行仍有失败，因此不等于全部测试已成功。依赖缺失的 Recorded Pages/raster 下游合法阻塞，不会被 Gate 视为成功。 |
| 实际节省什么？ | 已观察到成功 Windows 子图等待明显减少；其 Runner Time 未减少。全局计算净节省尚无可比实测证据；路径过滤、去重、过期取消和资源复用的计算收益按结构成立，金额/比例不作虚构。 |
