# Pi

Personal [Pi](https://pi.dev) configuration for `~/.pi/agent`.

## Deploy

On a personal machine:

```sh
cd ~/dotfiles
stow -t ~ pi
```

Stow links tracked files into `~/.pi/agent`; runtime state (`sessions/`, `npm/`,
`subagents/`, `tmp/`, caches) stays local.

## Tracked

| Path | Purpose |
| --- | --- |
| `settings.json` | Personal defaults, packages, TUI options |
| `keybindings.json` | Personal key bindings |
| `APPEND_SYSTEM.md` | Extra system-prompt instructions |
| `extensions/alias.ts` | Shell-style aliases inside Pi |
| `extensions/my-powerline.ts` | Status line / editor chrome, one rule tall: the status rides in the editor's top border and the prompt hangs under it (no second rule, no side bars, `POWERLINE_COMPOSER_RULE=both` restores the second rule). One left-anchored run of segments (`session`, `model:effort` as one token — effort dropped when `off` —, folder, then the live counters last so their changing width only eats the rule): output speed (`⚡ 42.0 tok/s`, whole-response average, `POWERLINE_SPEED=0` hides it), context usage, and round time (prompt to `agent_settled`, tool calls included; it rides on the spinner as `⠹ Working 9m19s` while the round runs and keeps its own `◷ 9m19s` segment once it settles, `POWERLINE_TURN=0` hides it); the working / retry / compaction spinner is embedded in the rule (`embedWorkingStatus`), because pi's own dock row for it is a `Loader` that paints a blank line above the spinner; no git branch; collapses the composer while scrolled and steps the transcript with `shift+↑` / `shift+↓` / `ctrl+p` / `ctrl+n` (fullscreen); `←` on a blank prompt opens pi-session-archive's `/agents` agent view (falls back to `/resume` when that command is not registered; `POWERLINE_SESSIONS_COMMAND=<name>` swaps the command, empty forces `/resume`) |
| `extensions/thinking-step.ts` | `alt+,` / `alt+.` step the thinking level up/down |
| `extensions/quiet-tools.ts` | Collapsed tool output: intent + count instead of raw text (`ctrl+o` expands) |
| `extensions/multi-skill.ts` | `/skill:a /skill:b …` expands several skills in one message; pi itself only expands the first |
| `extensions/transcript.ts` | `/transcript` / `ctrl+s` renders the current branch as Markdown in `$EDITOR`: skeleton is `<turn1>` / `<user>` / `<assistant>` tags (so every `#` heading in the file is the model's own), all tool activity of a turn is swept into one `{{{ tools … }}}` fold, and thinking / tool results are dropped; `/transcript all` keeps them. Vim family opens at the last line. Snapshot lives at `$TMPDIR/pi-transcript/<session-id>.md` |
| `extensions/session-title.ts` | Names a session after its first turn, so `/resume`, the footer and the terminal title stop showing a truncated first message. Reads only the first round (user message + first reply), ~1–2k input tokens and ≤32 output, `reasoningEffort: low`, `cacheRetention: none`. `/name`, `--name` and a cleared name always win; `PI_SESSION_TITLE=0` disables it. The terminal title is pi's own (`π - <name> - <dir>` on `session_info_changed`) |
| `extensions/paste-image.ts` | Ctrl-G 的外部编辑器只能文本往返（pi 只 `readFileSync` 那个 `prompt.md`），塞不进位图；所以在 `input` 事件里把文本中的图片引用（`![alt](/abs/x.png)`、裸路径、`@~/.…`）读成真正的 image block，效果等同输入框里按 alt-v。配合 dotfiles 的 nvim 侧 `img-clip.nvim`（`<M-v>` 把图存到 `/tmp/pi-paste/` 再插绝对路径）。没装它也不会坏——路径留在 prompt 里，agent 自己用 `read` 看一眼（多一次工具调用）。单张上限 20MB |
| `tests/transcript.test.mjs` | Renderer / tag-nesting / editor-arg tests for transcript (`node tests/transcript.test.mjs`) |
| `tests/quiet-tools.test.mjs` | Renderer tests for quiet-tools (`node tests/quiet-tools.test.mjs`) |
| `tests/multi-skill.test.mjs` | Chain parsing / expansion tests for multi-skill (`node tests/multi-skill.test.mjs`) |
| `tests/my-powerline.test.mjs` | Collapse-decision, output-speed, round-time, model-label, blank-line-`←`, status-rule layout and composer-row-count tests for my-powerline (`node tests/my-powerline.test.mjs`) |
| `tests/session-title.test.mjs` | Event-driven tests for session-title: first-round prompt, one call per session, manual names winning, `PI_SESSION_TITLE=0`, `/title` (`node tests/session-title.test.mjs`) |
| `tests/paste-image.test.mjs` | input 事件的图片引用解析：markdown / 裸路径 / `@` / `~/` 展开、已有图片必须保留（runner 是整体替换语义）、缺文件与非图片原样放行、`source=extension` 不自噬（`node tests/paste-image.test.mjs`） |

## Company relay (KeyLights)

`models.json` and the `keylights` `defaultProvider`/`defaultModel` only exist
because of the company LLM relay. They are intentionally **not tracked** here.

On the company machine, keep `~/.pi/agent/settings.json` and
`~/.pi/agent/models.json` as local files (do not link them to this repo) and add
the credential to the untracked `auth.json`:

```json
{
  "keylights": {
    "type": "api_key",
    "key": "<key>"
  }
}
```

Keep `auth.json` at `chmod 600` and verify with
`pi auth check --provider keylights`. Set `defaultProvider` to `keylights` and
`defaultModel` to `code-deepseek-flash` in the local `settings.json`.

Because `settings.json` is not linked there, keep the local copy aside while
stowing the remaining files:

```sh
cd ~/dotfiles
mv ~/.pi/agent/settings.json ~/.pi/agent/settings.local.json
stow -t ~ pi
mv ~/.pi/agent/settings.local.json ~/.pi/agent/settings.json
```

## Not tracked

- `auth.json` — credentials (see above).
- `models.json` — company relay provider (see above).
- `trust.json`, `sessions/`, `subagents/`, `npm/`, `pi-web-access/`, `tmp/`,
  `web-search-cache/`, `models-store.json`, `*.bak-*` — machine state.
- `extensions/herdr-agent-state.ts` — installed and overwritten by the Herdr
  integration, not by hand.
- `extensions/subagent/` and `bin/subagent` — upstream clone, pinned at
  `4fc1fe5` (`earendil-works/pi-subagent`):

  ```sh
  git clone git@github.com:earendil-works/pi-subagent.git \
    ~/.pi/agent/extensions/subagent
  ln -sfn ../extensions/subagent/subagent.ts ~/.pi/agent/bin/subagent
  ```

- `~/.agents/skills/` — managed separately by the skills CLI.

## Tip

On machines where `settings.json` is linked, Pi updates such as
`lastChangelogVersion` show up as changes in this repo.
