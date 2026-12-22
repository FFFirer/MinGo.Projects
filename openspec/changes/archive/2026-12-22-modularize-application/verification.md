# 验证记录

2026-12-22

- 变更前 P4 REST/MCP 基线：15 组全部通过。
- 变更后服务器构建：零警告、零错误。
- P1、P2、P3、P4、P4B、P4C、P4D 全部通过；P4 增至 16 组。
- 新增同账户 REST/MCP 移动成功、版本冲突和 Viewer 拒绝验证，沿用各自传输契约。
- 新增保存完成、事务提交前注入异常验证：字段、排序、版本和活动回滚，事件总线没有成功事件。
- 新增真实启动后的 scoped 服务解析、共享数据库/身份/权限策略检查，旧 Workspace 类型移除检查，以及应用层参数传输依赖检查。
- `pwsh -NoProfile -File scripts/check-application-boundaries.ps1` 通过，并接入 `scripts/verify.ps1`。
- `openspec validate modularize-application --strict` 与 `git diff --check` 通过。

构建与回归使用 `-p:UseAppHost=false -p:BaseOutputPath=bin/modular/`，避免覆盖本地正在运行的服务器可执行文件。未改动数据库结构、前端或令牌权限范围；未运行浏览器 UI 回归。原有 EF 多集合 Include 查询性能提示仍会在部分运行测试中出现。
