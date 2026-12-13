 ### 1. double_pinyin_flypy.custom.yaml — vmode 开关

在 `xx.custom.yaml` 中更改即可。注意 rime 用户目录有两份，实际生效的是 fcitx5 那份：

    ~/.local/share/fcitx5/rime/     # fcitx5-rime，当前在用
    ~/.config/ibus/rime/            # ibus-rime 时代的旧目录

当前状态：**已关闭**（esc 不再自动切英文）。

   patch:
     translator/preedit_format: []

     engine/processors/@before 0: lua_processor@*vim_mode
     switches/+:
       - name: vmode
         reset: 0   # 0 = 关闭，1 = 全局启用（esc 切英文、i/a/o/c 切回中文）

改完要重新部署才生效：fcitx5 托盘图标右键 → “重新部署”（或 `fcitx5-remote -r`，
ibus 则是 `ibus restart`）。

lua/vim_mode.lua 是 vmode 的实现（来自 rime-ice），留在这里备查；关闭 vmode 后
它仍然会被加载，但 `env.engine.context:get_option("vmode")` 为假，直接跳过。
