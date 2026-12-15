# Tmux Config Usage

The active config is `tmux.conf` in this directory. tmux 3.x reads
`$XDG_CONFIG_HOME/tmux/tmux.conf`, which is `~/.config/tmux/tmux.conf` when
`XDG_CONFIG_HOME` is unset, and this directory is a stow symlink into the
dotfiles repo:

    cd ~/dotfiles && stow tmux

A tmux server reads the config only once, when the server starts, so after
editing it either restart the server (`tmux kill-server`) or reload it:

    tmux source-file ~/.config/tmux/tmux.conf   # or prefix + r

## Plugins

`tmux.conf` expects tpm plus the plugins declared with `@plugin`, all under
`~/.tmux/plugins`. `install-plugins.sh` clones them and reloads the config:

    bash ~/.config/tmux/install-plugins.sh

`prefix + I` (tpm install) still works on its own on a machine with network.

## Theme

Colours live in `themes/<flavour>.conf`, one palette file per flavour
(currently `gruvbox`, `latte` and `mocha`; gruvbox is the active one, the two
Catppuccin palettes are kept so `theme mocha` / `theme latte` still switch
back). Each file holds style options only; the formats (`status-left`,
`window-status-format`, lengths) stay in `tmux.conf`, so adding a flavour means
copying a file and changing hex values.

Switching is one command, and it is the same one tmux's `prefix + T` menu runs:

    theme gruvbox
    theme            # show the current flavour and the available ones

The script is `bin/bin/theme`. It writes the flavour to
`~/.config/theme/flavour` (read by neovim), points `~/.tmux/theme.conf` at the
palette, and reloads the running server, since tmux reads its config only once.
`tmux.conf` sources `~/.tmux/theme.conf` and falls back to `themes/latte.conf`
when the link does not exist yet.

The terminal emulator is not touched; ghostty already switches itself with
`theme = light:Catppuccin Latte,dark:Catppuccin Mocha`, and the script's names
are chosen to match that pair.

The status line's leftmost right-hand segment is `@app_title`: the title the
program in the pane asked the terminal for (OSC 0/2), which tmux keeps in
`pane_title` and otherwise never shows, because `set-titles` sends the window
name outward. `@app_title` itself is defined in `tmux.conf` (one dim, 40-cell
run before the hostname, hidden while a shell owns the pane); each palette only
splices it in with its dim colour and `#{E:...}`, so a new flavour needs
the same one-line `status-right` prefix.

`fancy.conf.sh` is an alternative plugin-based config (tpm + catppuccin/tmux).
tmux does not read it; it is a reference copy, and both the plugin's status
formats and its `set -g status-left ""` would fight the palettes above, so do
not run it on top of `tmux.conf`.
