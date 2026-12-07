---
name: qingzhi-ui
description: >-
  Design and restyle UI for 青枝 (qingzhi), a Tauri + React Git desktop app.
  Use when redesigning panes, controls, empty states, compare/diff chrome,
  settings, history, stash, or when the user says 界面、样式、不好看、重设计、UI.
---

# 青枝 UI 设计

本仓库是 **Git 桌面工具**，不是营销落地页。默认视觉是 **青枝**：清透纸感、无特效、内容优先。

## 何时启用

用户要求改界面、重做样式、对比框/列表/面板不清晰、空状态弱、按钮层级乱、或提到「按项目 UI 规范」时，先读本 skill 再改。

## 开工前必做

1. 先看现有实现，不要另起视觉语言：
   - 样式主文件：`src/App.css`
   - Token / 主题包：`src/themeCatalog.ts`
   - 主题应用到 DOM：`src/settingsStore.ts` → `applyPrefsToDocument`
   - 相关组件：`src/components/*.tsx`（尤其 `ExtraPane.tsx`、`DiffView.tsx`、`OverviewPane.tsx`）
2. 用现有 CSS 变量，禁止写死一套只适配浅色的颜色（除非改的是某个主题包本身）。
3. 优先复用已有类名与模式：`.pane-btn`、`.panel`、`.split-pane`、`.history-*`、`.diff-*`。

## 产品 UI 原则

1. **工具密度**：信息优先，装饰其次。一屏一个主任务，不要做成仪表盘拼贴。
2. **层级靠结构**：用分区、字重、间距、边框建立层级；少用大阴影、发光、渐变堆叠。
3. **状态可辨**：hover / focus / active / disabled / selected / empty / busy 都要可见。
4. **左右对照要醒目**：比较框、并排 diff、list/detail 分栏必须一眼能分清两侧，可用标签色、边框色、方向符号区分，但仍走 token。
5. **主题兼容**：改完后至少心中过一遍默认「青枝」+ 一个深色主题（如科技感/赛博）。样式应靠 `var(--*)` 与 `color-mix`，避免只在一种主题好看。

## 设计 Token（必须用）

| 变量 | 用途 |
|------|------|
| `--bg` | 应用底 |
| `--panel` | 主面板 |
| `--surface` | 次级条带 / 工具条底 |
| `--header-bg` | 区头 |
| `--control-bg` | 输入框、内嵌控件底 |
| `--line` | 分割线、描边 |
| `--text` / `--muted` | 主/次文字 |
| `--accent` / `--accent-hover` | 主操作、选中、焦点 |
| `--danger` | 破坏性操作 |
| `--add` / `--del` / `--hunk` | diff 语义色 |

圆角习惯：控件约 `7–8px`，小标签可略小。不要突然上很大圆角或 `rounded-full` 胶囊群。

## 控件约定

- 主操作：`.pane-btn.pane-btn--primary`
- 次操作：`.pane-btn.pane-btn--soft` 或 `--ghost`
- 危险：`.pane-btn.pane-btn--danger`
- 紧凑：加 `--sm`
- 输入：浅描边 + `--control-bg`；focus 用 accent 边框 + 淡外圈，不要粗黑框
- 列表选中：`color-mix(... accent ...)` 浅底，而不是重阴影卡片

## 常见面板模式

### 分栏（历史 / 详情）

- 外层：`.split-pane` + 明确左右职责
- 区头：短标题 + 必要操作，背景 `--header-bg`，底边 `--line`
- 分隔条可拖时，hover 用 accent 提示

### 比较 / 对照输入

- 左右各自成「带标签的框」，不要两个裸 `input` 并排难以分辨
- 左/右可用不同语义色（如 `--hunk` vs `--accent`），中间保留方向提示
- 结果区高度有上限，避免挤掉主列表

### Diff

- 统一/并排都要保住行号与增删底色可读性
- 并排两栏边界要清晰；滚动联动时不要引入额外装饰层

### 空状态

- 一句人话说明「为什么空」+「下一步做什么」
- 不要插大插画、不要 emoji 堆、不要假统计卡

## 明确禁止

- 另起 Inter / Roboto / Arial 作为新的品牌字体方向（保持现有字体栈，除非用户要求换字）
- 紫色渐变、万能玻璃拟态、大面积 glow、多层阴影秀
- 把工具页做成落地页 hero（大图、品牌口号、营销 CTA）
- 无交互意义的卡片化（能去掉 border/shadow/背景还不损理解，就去掉）
- 为「好看」牺牲 diff/提交信息的可读密度
- 只改一个主题、写死 `#hex` 导致其他主题包崩坏

## 实施步骤

1. 确认改的是哪块界面（组件 + CSS 选择器）。
2. 用现有 token 画出更清晰的层级：区头 / 控件组 / 主内容 / 空状态。
3. 增强可发现性：标签、分组、选中态、focus，而不是加装饰。
4. 保持改动局部：优先改相关 class，避免无关重构。
5. 自检：
   - [ ] 主操作是否一眼可见
   - [ ] 左右/多栏是否可分辨
   - [ ] focus/disabled/empty 是否成立
   - [ ] 是否仍走 CSS 变量
   - [ ] 深浅主题是否都不会糊成一片
   - [ ] 窄分栏下是否还能用（历史左栏尤其）

## 文案语气

中文界面用语保持短、直接、动作明确，例如「比较」「储藏」「应用」「弹出」。占位符写例子（`main` / `HEAD`），不要写长说明塞进 placeholder。
