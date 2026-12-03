#!/bin/bash
# 把 ~/.dsh 里由 dotfiles 管的设置接上（profile + 本机覆盖层），并还原依赖。
# 说明见同目录 README.md。可重复执行。
set -euo pipefail

ROOT=$(cd "$(dirname "$0")" && pwd)
DSH_HOME=${DSH_HOME:-$HOME/.dsh}
PROFILE=${PROFILE:-web}
WEB_UNIT=${WEB_UNIT:-dsh-web.service}
SITE=${SITE:-$(hostname -s)}

# 服务停掉会把 DSH 会话一起杀掉，别在会话里跑这个脚本。
if [ -n "${DSH_SHELL:-}" ] && [ "${FORCE:-0}" != 1 ]; then
    echo "错误：本脚本会停 $WEB_UNIT，不能在 DSH 会话里运行。" >&2
    echo "请在普通终端里执行；确实要从会话里跑就加 FORCE=1（当前会话会中断）。" >&2
    exit 1
fi

mkdir -p "$DSH_HOME"

if [ -d "$DSH_HOME/profiles" ] && [ ! -L "$DSH_HOME/profiles" ]; then
    echo "错误：$DSH_HOME/profiles 是真目录，不是指向 dotfiles 的软链。" >&2
    echo "先把它挪开再重跑：mv \"$DSH_HOME/profiles\" \"$DSH_HOME/profiles.bak\"" >&2
    exit 1
fi

# 本机覆盖层：hosts/<主机名>.yml，没有就用 default.yml。
HOST_PATCH="$ROOT/hosts/$SITE.yml"
if [ ! -f "$HOST_PATCH" ]; then
    HOST_PATCH="$ROOT/hosts/default.yml"
    echo "提示：没有 hosts/$SITE.yml，用 default.yml（无本机覆盖）。"
    echo "      公司机器建 hosts/$SITE.yml 再重跑，片段见 hosts/default.yml。"
fi

# 先停服务。stow 换掉 profile 目录会立刻触发插件热重载，依赖没装好时整张
# 工具表会当场消失（正在跑的会话也一样）。装好并校验通过后才重新启动。
stopped=0
ok=0
finish() {
    if [ "$stopped" != 1 ]; then
        return 0
    fi
    if [ "$ok" = 1 ]; then
        echo "启动 $WEB_UNIT"
        if ! systemctl --user start "$WEB_UNIT"; then
            echo "错误：启动 $WEB_UNIT 失败，检查：systemctl --user status $WEB_UNIT" >&2
        fi
    else
        echo "失败：$WEB_UNIT 保持停止，避免带着坏配置启动。" >&2
        echo "修好后重跑本脚本，或手动 systemctl --user start $WEB_UNIT" >&2
    fi
}
trap finish EXIT

if systemctl --user is-active --quiet "$WEB_UNIT" 2>/dev/null; then
    echo "停 $WEB_UNIT"
    systemctl --user stop "$WEB_UNIT"
    stopped=1
fi

echo "stow"
cd "$ROOT/.."
stow -t ~ dsh

# home 层 patch：DSH 只读它，软链安全。指向本机覆盖层。
if [ -e "$DSH_HOME/cordis.patch.yml" ] && [ ! -L "$DSH_HOME/cordis.patch.yml" ]; then
    mv "$DSH_HOME/cordis.patch.yml" "$DSH_HOME/cordis.patch.yml.bak"
fi
ln -sfn "$HOST_PATCH" "$DSH_HOME/cordis.patch.yml"

# 非交互环境的 PATH 里通常没有 pnpm（systemd 服务的 PATH 里就没有）。
if ! command -v pnpm >/dev/null 2>&1; then
    for dir in "$HOME/.local/share/pnpm/bin" "$HOME/.local/share/pnpm"; do
        if [ -x "$dir/pnpm" ]; then
            PATH="$dir:$PATH"
            break
        fi
    done
fi
if ! command -v pnpm >/dev/null 2>&1; then
    echo "错误：找不到 pnpm，无法安装 profile 依赖。" >&2
    exit 1
fi

echo "安装 profile 依赖"
dsh plugin --profile "$PROFILE" install

# 依赖装好后先验证配置能组合，再放服务起来。配置坏了宁可停着。
echo "校验配置"
dsh --dump-config --profile "$PROFILE" >/dev/null

ok=1
echo "完成："
ls -l "$DSH_HOME/profiles" "$DSH_HOME/cordis.patch.yml"
