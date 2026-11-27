# dsh-context-readout

DSH Web 的 composer 上下文表插件：把 `38%` 改成 `38% · ~96.2K / 256K`。

宿主自带的表只显示百分比，已用 / 总 token 数藏在点开的弹层里。这个 bundle 在
`conversation.composer.dock` 里注册自己的读数（同样的圆环、同样的构成明细弹层），
并隐藏宿主那个。为什么必须隐藏、什么时候能删掉那条规则，见 `docs/DETAIL.md`。

## 安装

```sh
dsh plugin --profile web add file:~/dotfiles/dsh-context-readout
```

`file:` 是链接安装（不是拷贝），改完 `client.js` 由 `dsh-client-hmr` 半秒内热重载，
不用重启 `dsh web`。

## 迭代

| 想法 | 改哪里 |
| --- | --- |
| 文案 / 分隔符 / 字号 | `client.js` 里的 `CSS` 与 trigger 的文本拼接 |
| 加语言 | `client.js` 的 `DICTS` |
| 多显示一项（token/s、成本…） | 同一个组件里再吃一个 projection |

改完跑测试：

```sh
node --test tests/client.test.mjs
```

测试用一个 30 行的 React shim 直接跑 `client.js` 的 factory，覆盖：注册到的
slot / id / order、渲染出的读数文本、圆环 dasharray、样式表里的字号与隐藏规则、
以及没数据 / 没注入 `useProjection` 时渲染 `null`。
