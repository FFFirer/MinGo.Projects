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
