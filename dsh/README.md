# DSH 设置

DeepSeek Harness 的 profile 状态跟着 dotfiles 走；插件代码在私有仓库
[dsh](https://github.com/phakeandy/dsh)（`~/dsh`）。

## 为什么是整目录软链

`~/.dsh/profiles/<name>/` 里的两个文件是 DSH 自己会回写的：

- `package.json` —— `dsh plugin add/remove` 改它（装了什么插件、bundle 顺序）
- `cordis.patch.yml` —— 设置页每次保存都用 `writeFileAtomic` 改它

`writeFileAtomic` 是「写临时文件再 rename」，rename 会**替换软链本身**而不是写穿到
refernet。所以单文件软链会在第一次保存设置时静默断开：dotfiles 里停在旧内容，
`~/.dsh` 里出现一个新的普通文件。目录软链没有这个问题——临时文件和 rename 都发生在
被链接的真实目录内。

## 布局

```
dsh/
  .dsh/
    cordis.patch.yml        # home 层，DSH 只读，软链安全
    profiles/
      web/                  # 常用 profile：package.json + cordis.patch.yml + lock
      dsh-tui/
```

`~/.dsh/profiles` 和 `~/.dsh/cordis.patch.yml` 是指向这里的软链；`~/.dsh` 本身仍是真
目录，`sessions/`、`storages/`、`attachments/`、`.credentials.yaml` 留在本地。

不跟踪：`node_modules/`、`.plugin-manager/`（日志）、`cordis.yml`（每次启动重写成
`[]`）。见仓库根 `.gitignore`。

## 部署

```sh
cd ~/dotfiles
stow -t ~ dsh
dsh plugin --profile web install
```

第一次在新机器上部署时，如果 DSH 已经跑过、`~/.dsh/profiles` 是真目录，先把它挪开
（`mv ~/.dsh/profiles ~/.dsh/profiles.bak`）再 stow，否则 stow 会报冲突。`install.sh`
做同样的事并检查这个前提。

## 同步怎么用

在一台机器上装插件、改设置，`git status` 里就是 `package.json` / `pnpm-lock.yaml` /
`cordis.patch.yml` 的 diff，提交推上去；另一台 `git pull` 就知道该不该跟进，需要时跑一次
`dsh plugin --profile web install` 还原依赖。

## 注意

- `package.json` 里的 `file:` 依赖被 DSH 记成**绝对路径**（`file:/home/andy/dsh/...`）。
  另一台机器 home 路径不同就改成对应路径，或者改成相对 profile 目录的写法再
  `dsh plugin --profile web install`。
- 密钥不在仓库里：`.credentials.yaml` 和 provider 的 api key 每台机器各录一次。
- dotfiles 是公开仓库。`cordis.patch.yml` 里有 keylights 的 baseURL 和模型名，确认可以公开。
- `--from-default-profile` 会把 profile 目录换成真目录（内容不丢，软链失效），事后重新
  `stow -t ~ dsh`。
