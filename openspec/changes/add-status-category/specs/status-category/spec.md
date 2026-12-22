## ADDED Requirements

### Requirement: 状态语义分类的基本约定

系统 SHALL 为状态选项增加 StatusCategory，向配置界面、REST 与 MCP 字段发现公开分类。

#### Scenario: 新建采用默认模板的项目

- **WHEN** 新建采用默认模板的项目
- **THEN** 三个默认选项依次属于 Unstarted、Active、Completed，自定义状态可选上述分类或 Canceled，也可留空。

### Requirement: 状态语义分类的切换约束

系统 SHALL 状态选项写入必须显式提供 statusCategory，允许 null 表示未分类。

#### Scenario: 完整提交状态选项时省略 statusCategory

- **WHEN** 完整提交状态选项时省略 statusCategory
- **THEN** 返回 400 并拒绝整次修改，显式 null 可清空分类。

### Requirement: 保留状态语义

系统 SHALL 同一 ID 在 REST 和 MCP 中仍返回 Completed，工作项引用不变。

#### Scenario: 将 Completed 选项改名并提交相同分类

- **WHEN** 将 Completed 选项改名并提交相同分类
- **THEN** 同一 ID 在 REST 和 MCP 中仍返回 Completed，工作项引用不变。

### Requirement: 迁移存量项目

系统 SHALL 旧选项显示未分类，管理员可设为 Canceled，归档标记不变。

#### Scenario: 升级含自定义状态的项目

- **WHEN** 升级含自定义状态的项目
- **THEN** 旧选项显示未分类，管理员可设为 Canceled，归档标记不变。

### Requirement: 校验分类

系统 SHALL 整次字段更新被拒绝，原选项及引用不变。

#### Scenario: 提交未知分类或给非状态字段设置分类

- **WHEN** 提交未知分类或给非状态字段设置分类
- **THEN** 整次字段更新被拒绝，原选项及引用不变。
