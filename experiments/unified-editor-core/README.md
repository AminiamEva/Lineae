# 统一编辑器内核实验 (experimental/unified-editor-core)

本目录是 Lineae 编辑器内核重构实验的全部工程产物。实验分支
`experimental/unified-editor-core` 独立于 main 与所有在开发分支
(尤其是 PR #81 及其分支),不合并、不修改、不干扰它们;main 的现有实现
与历史实现均保留作为对照基线,不预设 PR #81 的技术路线必须被继承。

## 目标

探索并验证一个"新一代编辑器内核":基础正文编辑体验与正确性优先于功能
覆盖率。判断标准是真实输入路径下的可测量指标,而非代码行数、测试数量
或语料通过率。

## 目录

- `docs/` — 工程文档:架构分析、ADR(技术路线决策)、阶段报告;
  `docs/03-kernel-reuse-guide.md` 是内核复用指南(模块地图、必须保持
  的不变量、rtex 协议契约、接入检查清单、已知限制),供其他引擎复用
  本内核代码时阅读
- `baseline/` — Phase 0 基线复现脚本与产物
  - `baseline-web.cjs` — 用 Playwright 驱动 web 版编辑器,走真实输入
    路径,记录输入延迟、光标几何、字形稳定性、结构编辑、撤销重做、
    剪贴板往返
  - `stall-probe.cjs` / `input-disambiguation.cjs` — 输入卡顿问题的
    定位探针
  - `artifacts/` — 截图与 `measurements.jsonl`(所有测量原始数据)
- `prototype/` — 单权威编辑内核原型(Phase 1-3)
  - `web/kernel/` — 内核模块:session(协议)、engine(引擎状态与版本
    门控)、model(事务模型与撤销)、editor(编排)、geometry/predict
    (几何与断行预测)、projection(源码映射)、renderer(单层绘制)、
    input(真实输入面)
  - `host/proto-host.cjs` — 宿主:静态页 + rtex serve 桥 + 字体服务
  - `host/acceptance-test.cjs` — Phase 1 验收(14 项真实输入路径)
  - `host/acceptance-phase2.cjs` — Phase 2 验收(frame 生命周期)
- `phase3/` — Phase 3 新旧架构对照验收
  - `compare.cjs` — 同机同文档同操作序列对照(baseline/prototype),
    产物为延迟分位、字形位移、wrap 稳定性、截图、内存/CPU
  - `probe-par-shapes.cjs` — dl `par` 编号与空段塌缩探针
  - `repro-paste.cjs` — 已知问题(粘贴/撤销/重做后引擎源码分歧)的
    最小复现,见 `docs/03-kernel-reuse-guide.md` §8
  - `artifacts/` — 运行产物(不入库,可重现)

## 复现方式

```sh
node baseline/baseline-web.cjs          # web 基线(产物写入 baseline/artifacts/)
node baseline/stall-probe.cjs           # 输入卡顿探针
node baseline/input-disambiguation.cjs  # 输入落点诊断
```

内核原型:

```sh
cd prototype && PROTO_PORT=8799 node host/proto-host.cjs   # 启动宿主
# 浏览器打开 http://127.0.0.1:8799/

# 验收套件(宿主已启动;须串行运行,共用同一 rtex 工程目录)
node prototype/host/acceptance-test.cjs       # Phase 1:14 项真实输入路径
node prototype/host/acceptance-phase2.cjs     # Phase 2:frame 生命周期

# Phase 3 对照(自动起宿主/静态服务)
node phase3/compare.cjs baseline 1            # 路线 A:main 基线
node phase3/compare.cjs prototype 1           # 路线 C:本内核

# 已知问题复现(引擎源码分歧,见 docs/03-kernel-reuse-guide.md §8)
node phase3/repro-paste.cjs
```

桌面基线(真实 LuaLaTeX 引擎)在 Xvfb 下运行 Tauri 桌面应用,用 xdotool
驱动真实 X11 输入路径;见各阶段报告中的具体步骤。

## 复用

其他引擎复用本内核代码时,从 `docs/03-kernel-reuse-guide.md` 开始:
模块地图与替换点(renderer 是唯一必须替换的绘制后端)、必须保持的
结构不变量(段落无内嵌换行、UTF-8 字节偏移、空段塌缩对齐、修订号
单调门控)、rtex 协议契约与接入检查清单。

## 纪律

- 小步可审查增量提交;每个独立模块/功能完成即 commit + push 到本分支
- 不修改 main、不删除旧架构、不触碰其他开发分支
- 测试必须通过真实用户输入路径执行,不直接修改内部模型绕过交互缺陷
- 不为通过测试而降低断言标准、扩大容差、增加无依据等待或删除既有测试
- 若路线被证明不可行:终止时须提供可复现的失败证据与替代方案
