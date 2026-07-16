# DESIGN.md — Yimo 智控

## 1. Objective

Yimo 智控应该让用户感受到**友好、亲切、易于使用**的智能家居控制体验。设计应该像一位贴心的朋友，用温暖的视觉语言和直观的交互，让技术变得平易近人。质量标准：用户无需学习即可完成80%的日常操作。

## 2. Product Context

- **What the product does:** 通过微信小程序远程控制智能家居设备，包括灯光、传感器、开关等
- **Who it's for:** 普通家庭用户，年龄25-55岁，对技术不太熟悉，希望简单直观地控制家中设备
- **Adjacent brands (feel like these):** Duolingo（友好引导）、Headspace（温暖平静）、小红书（亲切社区感）
- **Distant brand (do not feel like this):** Vercel（极简技术感）— 太冷峻，缺乏人情味
- **Cultural register:** 友好、平易近人 — 像邻居小孩教你用新玩具

## 3. Visual Foundations

### 3a. Color

- **Neutral scale:** `--n-50: #fafafa, --n-100: #f5f5f5, --n-200: #e5e5e5, --n-300: #d4d4d4, --n-400: #a3a3a3, --n-500: #737373, --n-600: #525252, --n-700: #404040, --n-800: #262626, --n-900: #171717`
- **Accent(s):** `--accent-primary: #FF6B6B`（珊瑚红，温暖友好）、`--accent-secondary: #4ECDC4`（薄荷绿，清新平衡）
- **Semantic:** `--success: #51cf66, --warning: #fcc419, --error: #ff6b6b, --info: #339af0`
- **Usage rules:** 珊瑚红用于主要操作按钮和重要状态；薄荷绿用于成功状态和在线设备；避免大面积使用高饱和色，保持整体温暖柔和

### 3b. Typography

- **Display face:** `Nunito, 700 weight` — 圆润友好的无衬线字体
- **Body face:** `Nunito, 400/500 weight`
- **Fallback stack:** `Nunito, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **Type scale:** `12rpx / 14rpx / 16rpx / 18rpx / 24rpx / 32rpx / 40rpx / 48rpx`
- **Weight discipline:** 标题用700，正文用400，强调用500，避免使用过细字体

### 3c. Spacing & rhythm

- **Base unit:** `8rpx`
- **Spacing scale:** `8rpx, 16rpx, 24rpx, 32rpx, 48rpx, 64rpx, 96rpx`
- **What "generous" whitespace means in numbers:** 卡片内边距 ≥ 32rpx，区块间距 ≥ 48rpx，保持呼吸感

### 3d. Component seeds

- **Button:** 3种变体 — 主要（珊瑚红填充）、次要（薄荷绿边框）、文本（无边框），圆角24rpx
- **Card / container:** 圆角32rpx，柔和阴影（0 4rpx 20rpx rgba(0,0,0,0.06)），背景纯白或浅灰
- **Iconography:** 使用emoji作为主要图标，保持亲切感；必要时使用手绘风格SVG
- **Switch:** 圆润设计，开启状态使用渐变色（珊瑚红→薄荷绿），增加趣味性

## 4. Accessibility

- **Text contrast:** 正文4.5:1最小对比度，大文本/UI 3:1最小对比度
- **Motion:** 默认减少动画，提供关闭选项，动画时长 ≤ 300ms
- **Focus indicators:** 使用2rpx珊瑚红边框，确保焦点可见
- **Alt text policy:** 功能性图片提供描述性文字，装饰性图片提供空alt
- **Touch targets:** 最小触摸区域48rpx × 48rpx

## 5. Voice & Tone

- **Register:** 友好、口语化 — 像朋友在聊天
- **Sentence rhythm:** 短句为主，偶尔长句增加节奏感
- **Words this brand uses:** "小助手"、"贴心"、"轻松"、"温暖"
- **Words this brand refuses:** "智能"、"高效"、"无缝"、"革命性"、"赋能"
- **Address:** "你" — 直接与用户对话

## 6. Implementation Practices

- **Token format:** CSS变量，命名规范：`--color-[类别]-[变体]`
- **Component library convention:** 微信小程序原生组件 + 自定义组件
- **Image treatment rules:** 使用emoji和简笔画风格插图，避免写实照片；插图使用圆角和柔和阴影
- **Grid system:** 2列网格为主，卡片间距20rpx
- **Motion rules:** 缓动曲线 `cubic-bezier(0.16, 1, 0.3, 1)`，时长200-300ms，仅用于状态切换和反馈

## 7. Anti-Patterns

- **No cold gradients.** 避免蓝紫色渐变，会显得技术感过强，破坏温暖氛围
- **No sharp corners.** 所有容器圆角 ≥ 16rpx，直角会显得生硬不友好
- **No complex data tables.** 用卡片和可视化替代表格，保持信息易于扫视
- **No tiny touch targets.** 所有可交互元素 ≥ 48rpx，确保手指易触达
- **No jargon.** 避免技术术语，用日常语言描述功能

## 8. Decision-Making

1. **友好优先.** 当美观与友好冲突时，选择更亲切的设计
2. **简单至上.** 当功能复杂时，分解为简单步骤，而非堆砌界面
3. **温暖色彩.** 当配色犹豫时，选择暖色调（珊瑚红、橙色、米色）
4. **大触摸区.** 当布局紧张时，优先保证触摸目标大小
5. **减少文字.** 当需要解释时，用图标和动画替代长文本

## 9. Workflow

1. 确定页面目标：用户需要完成什么任务？
2. 绘制信息架构：什么信息最重要，什么可以次要？
3. 选择组件：使用预定义的按钮、卡片、开关等组件
4. 应用配色：确保对比度符合标准，色彩温暖友好
5. 添加交互：为所有可交互元素添加触摸反馈
6. 测试可用性：确保80%用户无需学习即可使用
7. 优化性能：确保动画流畅，响应及时