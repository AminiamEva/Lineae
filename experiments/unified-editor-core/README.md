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

- `docs/` — 工程文档:架构分析、ADR(技术路线决策)、阶段报告
- `baseline/` — Phase 0 基线复现脚本与产物
  - `baseline-web.cjs` — 用 Playwright 驱动 web 版编辑器,走真实输入
    路径,记录输入延迟、光标几何、字形稳定性、结构编辑、撤销重做、
    剪贴板往返
  - `stall-probe.cjs` / `input-disambiguation.cjs` — 输入卡顿问题的
    定位探针
  - `artifacts/` — 截图与 `measurements.jsonl`(所有测量原始数据)
- `prototype/` — Phase 1 最小正文编辑内核原型(后续阶段加入)

## 复现方式

```sh
node baseline/baseline-web.cjs          # web 基线(产物写入 baseline/artifacts/)
node baseline/stall-probe.cjs           # 输入卡顿探针
node baseline/input-disambiguation.cjs  # 输入落点诊断
```

桌面基线(真实 LuaLaTeX 引擎)在 Xvfb 下运行 Tauri 桌面应用,用 xdotool
驱动真实 X11 输入路径;见各阶段报告中的具体步骤。

## 纪律

- 小步可审查增量提交;每个独立模块/功能完成即 commit + push 到本分支
- 不修改 main、不删除旧架构、不触碰其他开发分支
- 测试必须通过真实用户输入路径执行,不直接修改内部模型绕过交互缺陷
- 不为通过测试而降低断言标准、扩大容差、增加无依据等待或删除既有测试
- 若路线被证明不可行:终止时须提供可复现的失败证据与替代方案
