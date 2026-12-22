# design-system Specification

## Purpose

本规格定义design-system能力的现行行为与验收边界，作为产品实现、自动化回归和后续增量提案的共同基线。系统应统一语义变量及 SolidJS 控件，保留 Tailwind 4、DaisyUI 5 和 Lucide。使用本地 Inter、系统中文字体、单色几何 Logo 与 favicon，正文 14px、按钮高 32px、控件圆角 6px、卡片 8px、弹窗 12px。

## Requirements
### Requirement: 设计系统与公共组件

系统 SHALL 统一语义变量及 SolidJS 控件，保留 Tailwind 4、DaisyUI 5 和 Lucide。使用本地 Inter、系统中文字体、单色几何 Logo 与 favicon，正文 14px、按钮高 32px、控件圆角 6px、卡片 8px、弹窗 12px。

#### Scenario: 打开登录页与工作区

- **WHEN** 打开登录页与工作区
- **THEN** 黑白灰为主，主要操作黑白反转，链接与焦点用蓝色，图标默认 16px。

#### Scenario: 断开外网

- **WHEN** 断开外网
- **THEN** 字体和图标可用，无外部 CDN 依赖。

### Requirement: 全站统一顶部导航

系统 SHALL 让项目列表、项目工作区、个人设置、项目设置、系统管理、后台管理入口与 404 页面共用同一顶部导航条：48px 高、左右 20px 内边距、底部 1px 分隔线、左侧 Logo 与“MinGo Projects”、右侧页面级操作与账户菜单；工作区在该导航条之下保留 44px 工具行。

#### Scenario: 在不同页面之间切换

- **WHEN** 在项目列表、工作区与设置页之间切换
- **THEN** 各页顶部导航条的高度、内边距、品牌与账户入口一致，设置页返回入口位于导航条右侧。

#### Scenario: 窄屏打开页面

- **WHEN** 窄屏打开任意页面
- **THEN** 顶部导航条收起品牌文字但保留品牌图标、页面级操作与账户菜单。
