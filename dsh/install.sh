#!/bin/bash
# 把 ~/.dsh 里由 dotfiles 管的设置接上（profile + home 层 patch），并还原依赖。
# 说明见同目录 README.md。可重复执行。
set -euo pipefail

DOTFILES=${DOTFILES:-$HOME/dotfiles}
DSH_HOME=${DSH_HOME:-$HOME/.dsh}

mkdir -p "$DSH_HOME"

if [ -d "$DSH_HOME/profiles" ] && [ ! -L "$DSH_HOME/profiles" ]; then
    echo "错误：$DSH_HOME/profiles 是真目录，不是指向 dotfiles 的软链。" >&2
    echo "先把它挪开再重跑：mv \"$DSH_HOME/profiles\" \"$DSH_HOME/profiles.bak\"" >&2
    exit 1
fi

cd "$DOTFILES"
stow -t ~ dsh

echo "--- 状态 ---"
ls -l "$DSH_HOME/profiles" "$DSH_HOME/cordis.patch.yml"

if command -v dsh >/dev/null 2>&1; then
    dsh plugin --profile web install
else
    echo "警告：PATH 里没有 dsh，跳过依赖安装（装好 DSH 后跑 dsh plugin --profile web install）" >&2
fi
