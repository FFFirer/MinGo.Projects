## REMOVED Requirements

### Requirement: 实现冲突比较和用户确认重提
**Reason**: 采用手动刷新策略，取消对比和原地重提。
**Migration**: 保持 If-Match 和 412 当前快照契约，改用以下冲突提示流程。

## ADDED Requirements

### Requirement: 冲突时保留输入并提示重新加载

系统 SHALL 在版本冲突时保留本地输入，暂停自动提交并明确提示重新加载会放弃输入。

#### Scenario: 两个窗口使用相同版本提交不同正文

- **WHEN** 后提交者收到 412
- **THEN** 输入可复制，无自动覆盖、对比或重提，确认重新加载后显示最新正文。

## MODIFIED Requirements

### Requirement: 实现重连同步和草稿保护

系统 SHALL 在恢复连接后同步授权数据并保留尚未提交的本地输入。

#### Scenario: 断网期间发生移动，本地存在未提交编辑

- **WHEN** 事件连接恢复且用户仍有权限
- **THEN** 看板同步最新位置，本地草稿可复制或放弃，不自动覆盖远端。
