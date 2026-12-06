# DSH 设置

DeepSeek Harness 的 profile 状态跟着 dotfiles 走；插件代码在私有仓库
[dsh](https://github.com/phakeandy/dsh)（`~/dsh`）。

## 布局

```
dsh/
  .dsh/
    profiles/web/          # 共享：装了什么插件 + 所有机器通用的设置
      package.json         #   dsh plugin add/remove 改它
      cordis.patch.yml     #   设置页保存时写它
      pnpm-lock.yaml
  hosts/
    default.yml            # 本机覆盖层；没有 hosts/<主机名>.yml 时用它（空）
    <主机名>.yml           # 这台机器特有的覆盖，例如公司机器走 KeyLights
  install.sh
```

`~/.dsh/profiles` 是指向这里 `.dsh/profiles` 的软链；`~/.dsh/cordis.patch.yml`
是指向 `hosts/<主机名>.yml` 的软链；`~/.dsh` 本身仍是真目录，`sessions/`、
`storages/`、`attachments/`、`.credentials.yaml` 留在本地。

## 三层，谁管什么

DSH 按顺序叠：bundle 层 → profile 层 → home 层（`~/.dsh/cordis.patch.yml`）。

- **profile 层**是主力：所有机器通用的设置、lite preset、模型 provider 定义。
  设置页保存的就是它，所以两台机器共享（改完 `git pull` 就同步）。
- **home 层**是机器差异：默认模型、走哪个 provider。按 id **整块替换** config，
  页面里改同一个 id 会被拒绝（"更高层覆盖"）——要改就改 hosts 文件。
- 密钥不在仓库里：`.credentials.yaml` 每台机器各录一次（家里 `DEEPSEEK_API_KEY`，
  公司 `KEYLIGHTS_API_KEY`）。

## 为什么整目录软链

`~/.dsh/profiles/<name>/` 里的两个文件是 DSH 自己会回写的：

- `package.json` —— `dsh plugin add/remove` 改它（装了什么插件、bundle 顺序）
- `cordis.patch.yml` —— 设置页每次保存都用 `writeFileAtomic` 改它

`writeFileAtomic` 是「写临时文件再 rename」，rename 会**替换软链本身**而不是写穿到
refernet。所以单文件软链会在第一次保存设置时静默断开。目录软链没有这个问题。

## 部署

```sh
cd ~/dotfiles && ./dsh/install.sh
```

依次做：停 `dsh-web` → `stow -t ~ dsh` → 把 home 层软链到 `hosts/<主机名>.yml`
→ `dsh plugin --profile web install` → `dsh --dump-config --profile web` 校验 →
起 `dsh-web`。校验不过就保持停止，不带着坏配置启动。

不能在 DSH 会话里跑（它会停掉你正在用的服务）；真要从会话里跑就 `FORCE=1`。

## 加一台机器

```sh
git clone git@github.com:phakeandy/dotfiles ~/dotfiles
git clone git@github.com:phakeandy/dsh ~/dsh
hostname -s                                   # 本机主机名
cd ~/dotfiles && ./dsh/install.sh
```

`install.sh` 会提示没有 `hosts/<主机名>.yml` 时用了 default。公司机器建一个：

```yaml
# hosts/<主机名>.yml
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: keylights
    model: code-deepseek-orig
    reasoningEffort: low
```

然后录 `KEYLIGHTS_API_KEY`，重跑 `install.sh`。家和其他机器不用建文件，共享层默认
就是 DeepSeek 官方（`deepseek-official/deepseek-flash`）。

## 同步怎么用

- 在一台机器上 `dsh plugin add/remove`、改设置，`git status` 里就是
  `package.json` / `pnpm-lock.yaml` / `cordis.patch.yml` 的 diff，提交推上去。
- 另一台 `git pull`：设置（profile 层）会热重载；**插件清单变了**才需要跑一次
  `install.sh`（或 `dsh plugin --profile web install`）。
- 改了 `hosts/*.yml` 要重启服务才生效：`systemctl --user restart dsh-web`。

## 注意

- **别在依赖没装好时让 dsh-web 看到新 profile**：DSH 会监听 profile 并热重载插件，
  新 profile 没有 `node_modules` 时，重载后整张工具表（bash/read/edit…）会当场消失，
  正在跑的会话也会卡成「没有工具」，只能重启服务恢复。`install.sh` 已经处理：
  停服务 → stow → 装依赖 → 校验 → 启动。
- `dsh-web.service` 的 PATH 由 `~/.local/bin/dsh-web-serve` 自己拼：启动时向交互 zsh
  要一份 PATH（所以 `~/bin`、`~/.local/bin` 里的 gh、nvim、uv 都在），剔掉不存在的目录
  和 `fnm_multishells`，再补上 fnm 的 node/dsh。systemd 那只给
  `/usr/local/bin:/usr/bin:/bin`，别再往 unit 里写 `Environment=PATH=`——两处会打架。
  要给服务加工具目录，改 shell 配置就行，不用动这个脚本。
- `dsh plugin … install` 需要 PATH 上有 pnpm。`install.sh` 会给非交互环境补
  `~/.local/share/pnpm/bin` 作兜底。
- `package.json` 里的 `file:` 依赖被 DSH 记成**绝对路径**（`file:/home/andy/dsh/...`）。
  另一台机器 home 路径不同就改成对应路径，或者改成相对 profile 目录的写法再
  `dsh plugin --profile web install`。
- dotfiles 是公开仓库。`cordis.patch.yml` 里有 keylights 的 baseURL 和模型名，
  确认可以公开。
- `--from-default-profile` 会把 profile 目录换成真目录（内容不丢，软链失效），事后
  重新 `./dsh/install.sh`。
- 不跟踪：`node_modules/`、`.plugin-manager/`（日志）、`cordis.yml`（每次启动重写成
  `[]`）。见仓库根 `.gitignore`。
