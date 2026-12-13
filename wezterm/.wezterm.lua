local wezterm = require("wezterm")
local act = wezterm.action
local config = wezterm.config_builder()

-- Platform
local is_windows = wezterm.target_triple:find("windows") ~= nil
local is_macos = wezterm.target_triple:find("darwin") ~= nil
local is_linux = not is_windows and not is_macos

-- Appearance
config.color_scheme = "GruvboxDark"
-- config.color_scheme = "Tango"
-- config.color_scheme = "Catppuccin Mocha"
config.window_decorations = "TITLE | RESIZE"
config.adjust_window_size_when_changing_font_size = false
config.hide_mouse_cursor_when_typing = true

config.window_padding = { left = 0, right = 0, top = 0, bottom = 0 }

-- Tab
config.hide_tab_bar_if_only_one_tab = true
config.use_fancy_tab_bar = false
config.tab_max_width = 50

-- Font
-- Windows 上是 Noto Sans SC，Linux 上可能是 Noto Sans CJK SC
config.font =
	wezterm.font_with_fallback({ "Maple Mono NF CN", "Iosevka Nerd Font Mono", "Noto Sans SC", "Noto Sans CJK SC" })
-- wezterm.font_with_fallback({ "Iosevka Nerd Font Mono", "Noto Sans SC", "Noto Sans CJK SC" })
config.font_size = is_windows and 16 or 12
-- config.line_height = 0.9 -- ghostty: adjust-cell-height = -10%
-- 关掉连字
config.harfbuzz_features = { "calt=0", "liga=0", "dlig=0" }

config.default_cursor_style = "BlinkingBlock"
config.cursor_blink_rate = 500
config.scrollback_lines = 10000

if is_windows then
	config.default_domain = "WSL:Debian"
end

-- Keymapping
config.keys = {
	-- ghostty: keybind = ctrl+shift+l=goto_split:previous
	-- { key = "l", mods = "CTRL|SHIFT", action = act.ActivatePaneDirection("Prev") },

	{ key = "Enter", mods = "SHIFT", action = act.SendString("\x1b\r") },
	{ key = "6", mods = "CTRL|SHIFT", action = act.DisableDefaultAssignment },
	{ key = "_", mods = "CTRL|SHIFT", action = act.DisableDefaultAssignment },
}

config.mouse_bindings = {
	-- Ctrl-click will open the link under the mouse cursor
	{ event = { Up = { streak = 1, button = "Left" } }, mods = "CTRL", action = act.OpenLinkAtMouseCursor },

	-- Ctrl + 滚轮缩放字号（一次一格 = 字号 ±1）。
	-- 按钮名要写成 { WheelUp = 1 } 这种表形式，wezterm 的滚轮按钮带滚动量参数，
	-- 直接写字符串 "WheelUp" 会报 “not a valid MouseButton variant”。
	-- 窗口大小不变（config.adjust_window_size_when_changing_font_size = false），
	-- 滚太多了就重开一个窗口，字号会回到 config.font_size。
	{ event = { Down = { streak = 1, button = { WheelUp = 1 } } }, mods = "CTRL", action = act.IncreaseFontSize },
	{ event = { Down = { streak = 1, button = { WheelDown = 1 } } }, mods = "CTRL", action = act.DecreaseFontSize },
}

return config
