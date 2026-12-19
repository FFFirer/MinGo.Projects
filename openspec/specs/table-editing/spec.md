# table-editing Specification

## Purpose

支持表格行内编辑和工作项详情维护。用户可以快速添加工作项、取消未提交的修改，并在详情中安全查看 Markdown 正文。

## Requirements

### Requirement: 实现快速添加与行内键盘编辑

系统 SHALL 实现快速添加与行内键盘编辑。

#### Scenario: 输入标题按 Enter 添加，再编辑单元格按 Esc

- **WHEN** 输入标题按 Enter 添加，再编辑单元格按 Esc
- **THEN** 只创建一条记录，取消操作不发送更新请求。

### Requirement: 接入项目设置、字段配置及列显隐和宽度

系统 SHALL 接入项目设置、字段配置及列显隐和宽度。

#### Scenario: 新增数字字段并在表格提交非法值

- **WHEN** 新增数字字段并在表格提交非法值
- **THEN** 显示字段错误并保留草稿，修正后可重试并回读。

### Requirement: 实现详情抽屉及安全 Markdown 预览

系统 SHALL 实现详情抽屉及安全 Markdown 预览。

#### Scenario: 滚动筛选列表后打开含脚本的正文再关闭

- **WHEN** 滚动筛选列表后打开含脚本的正文再关闭
- **THEN** 脚本不执行，筛选、滚动和焦点保持。
