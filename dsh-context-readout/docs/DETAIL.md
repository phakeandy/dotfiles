# Context readout

在 composer 卡片下方的 dock 里显示上下文占用：圆环 + `38% · ~96.2K / 256K`。
点开是同一份构成明细（系统提示词 / 工具定义 / 对话消息）与三段色条。

## 数据来源

只用公开的 session projection，不读别人的 store：

- `contextPressure` — `projectedTokens ?? pressureTokens` 与 `contextWindow`，百分比按两者算出（上限 100）
- `contextBreakdown` — `systemTokens` / `toolsTokens` / `messageTokens`，只用于给色条按比例分配

两者都由 `@deepseek-ai/dsh-token-meter` 的 host 半边计算后下发，客户端不折事件、不轮询。

## 为什么它会隐藏宿主那个表

宿主的 `ContextMeter` 不是 slot 的内容，而是 `InputBar` 直接渲染在 dock 末尾的
（`dsh-client-ui-conversation/src/client/skeleton/InputBar.tsx` 里那一行 `{activity ? null : <ContextMeter …/>}`）。
slots 服务只有 `register` / `registerFactory` / `inject`，没有 replace 或 wrap；
`ui-conversation` 也没有关掉它的配置项。所以插件没法"接管"它，只能：

1. 在 `conversation.composer.dock` 里注册自己的读数；
2. 用一条样式规则把宿主那个藏掉 —

```css
[data-composer-dock]>span[style*="--dsh-context-"]{display:none!important}
```

选择器锚的是宿主表根节点的 CSS `anchor-name` 前缀（`--dsh-context-`），不是哈希过的
class 名，也不依赖兄弟顺序；本插件自己的锚名用 `--dsh-readout-`，不会被误伤。

**上游一旦把宿主表改成 dock 的一个 slot entry（或给它加开关），删掉这条规则、
把 `order` 让开即可。** 在那之前，如果 DSH 换了 dock 属性名或锚名前缀，宿主那个表
会重新出现 —— 表现是**两个读数并排**，不会写坏状态，看到就改选择器。

## 已知取舍

- 语言只带 `en` / `zh`；其他语言回落到默认语言。
- 宿主表原本的 hover tooltip 用按钮的 `title` 代替，读屏仍用 `aria-label`。
- 没有 `Config`：所有可调项就是 `client.js` 里的 `CSS` 常量与 `DICTS`。链接安装下改完自动热重载。
