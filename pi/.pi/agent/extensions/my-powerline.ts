// Personal status-line and editor-chrome adaptation of nicobailon/pi-powerline-footer (MIT).
// Only editor chrome, status display and fullscreen scroll steps change.
//
// Shape: one rule carries the status and the prompt hangs under it, with no
// second rule and no side bars. Vertical space is the scarce axis (screens are
// wide), and this is the thinnest chrome that still separates the composer from
// the transcript: the rule on top, the prompt on the rows below it, and the
// screen edge underneath. The working spinner is embedded in that rule because
// pi's dock otherwise spends two more rows on it (a blank one plus the spinner),
// and the round clock rides on that spinner: one token answers both "is it
// alive" and "how long".
import { basename } from "node:path";
import {
  CustomEditor,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
  isKeyRelease,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type TuiMouseEvent,
} from "@earendil-works/pi-tui";

const WIDGET = "my-powerline-status"; // Remove the previous version’s widget on reload.
const RESET = "\x1b[0m";
// Restore the original Nerd Font icons; allow a plain fallback if needed.
const icon = process.env.POWERLINE_NERD_FONTS === "0"
  ? { pi: "π", model: "", folder: "▱", context: "◫", speed: "~", turn: "◷" }
  : { pi: "\uE22C", model: "\uEC19", folder: "\uF115", context: "\uF1C0", speed: "\uF0E7", turn: "\uF017" };
// The rule itself, and the quiet separator between segments of one cluster.
const RULE = "#215477";
const SEP = () => ` ${color("#6c6c6c", "·")} `;
// The status indicator rides in the rule only if pi is told to embed it;
// otherwise pi parks its two-row Loader above the editor.
// `both` adds a second rule under the prompt — the look before this version. It
// costs one row and buys nothing back, so it is an escape hatch, not the
// default: the screen edge is the second line.
const FOOTER_RULE = () => process.env.POWERLINE_COMPOSER_RULE === "both";
// Fullscreen transcript hint. The stock one is a selected-bg pill reading
// "↓ Jump to latest message · Ctrl+End" pinned to the last transcript row;
// a single dim glyph (or nothing) is enough once scrolling hides the composer.
const SCROLL_HINT = process.env.POWERLINE_SCROLL_HINT ?? "off"; // off | glyph | full
const HIDE_EDITOR_ON_SCROLL = process.env.POWERLINE_HIDE_EDITOR !== "0";
// Fullscreen: shift+up/down (and ctrl+p/ctrl+n) walk the transcript this many
// lines per press (ctrl+up/down jump to the ends, bound in keybindings.json).
// ctrl+p/ctrl+n replaced alt+k/alt+j because alt is taken by tmux/nvim pane
// movement (M-hjkl). In fullscreen the editor sees ctrl+p before the
// historyPrevious binding, so prompt history there falls back to up/down;
// regular (non-alt-screen) mode still gets the binding unchanged.
const SCROLL_LINES = 2;
// Output-speed readout (see speedReading). Segments give way in this order on a
// narrow terminal; the context segment is never dropped.
const SPEED = process.env.POWERLINE_SPEED !== "0";
// How long the current round has been running: from the prompt going out until
// Pi has no automatic work left (`agent_settled`), tool calls and retries
// included. That is the wall-clock cost of one prompt, not of one response.
const TURN = process.env.POWERLINE_TURN !== "0";
// Dropped left to right on a narrow terminal; the round timer outlives the rest
// because it is the number that is expensive to reconstruct after the fact.
const TRIM_ORDER = ["folder", "model", "speed", "session", "turn"] as const;
// `context` is deliberately outside the trim list: it is the segment worth
// keeping when the terminal is narrow. The embedded working / retry / compaction
// indicator is outside it too: that is the only thing answering "is it alive".
type SegmentKey = (typeof TRIM_ORDER)[number] | "context" | "indicator" | "scroll";
// The session list a blank-prompt `←` opens. `agents` is pi-session-archive's
// vim-like agent view (archive, live state, new session); an extension command
// is the only handle on it, so it is dispatched as text rather than through an
// app action handler. Empty string, or the command missing, falls back to the
// native `/resume` picker.
const SESSION_VIEW_COMMAND = process.env.POWERLINE_SESSIONS_COMMAND ?? "agents";

// Fullscreen renderer surface we touch. The getters are public on TuiAltScreen,
// and the object handed to the editor/footer factories is a proxy over the live
// renderer, so this stays valid across fullscreen <-> regular switches.
type ScrollViewLike = {
  scrollTop: number;
  viewportHeight: number;
  contentHeight?: number;
  isFollowingEnd?: boolean;
};

type AltScreenChrome = {
  scrollToEndIndicator?: (() => string) | undefined;
  // Private on TuiAltScreen, but the dock hands us the live instance.
  getPrimaryScrollView?: () => ScrollViewLike | undefined;
  scrollBy?: (lines: number) => void;
};

function isAltScreen(tui: unknown): boolean {
  return "scrollToEndIndicator" in (tui as AltScreenChrome);
}

const HINT_GLYPH = () => color("#6c6c6c", " ↓ ");

function patchScrollHint(tui: unknown): void {
  const alt = tui as AltScreenChrome;
  if (SCROLL_HINT === "full" || !isAltScreen(tui)) return; // Regular mode has no pill.
  alt.scrollToEndIndicator = SCROLL_HINT === "glyph" ? HINT_GLYPH : undefined;
}

function compact(n: number): string {
  if (n < 1000) return `${n}`;
  if (n < 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

function color(hex: string, text: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `\x1b[38;2;${r};${g};${b}m${text}${RESET}`;
}

function rainbow(text: string): string {
  const palette = [
    "#b281d6",
    "#d787af",
    "#febc38",
    "#e4c00f",
    "#89d281",
    "#00afaf",
    "#178fb9",
  ];
  return [...text]
    .map((char, i) => color(palette[i % palette.length]!, char))
    .join("");
}

/**
 * Output speed is a whole-response average: the clock starts when the request
 * goes out and stops when the response ends.
 *
 * Decode-only timing was tried first and does not survive contact with real
 * providers. KeyLights (anthropic-messages) delivers a 700-token Chinese reply
 * as ~200 deltas inside 13-16ms while the response actually takes 7-9s, so a
 * first-delta-to-last-delta clock reported either nothing or ~19000 tok/s. The
 * provider's own `durationMs` is the only honest denominator, and averaging
 * over it keeps one meaning instead of switching clock per provider.
 *
 * Below these bounds a reading describes the sample, not the model: a 15-token
 * reply that took 80ms would report several hundred tok/s.
 */
export const SPEED_MIN_TOKENS = 20;
export const SPEED_MIN_MS = 400;

/**
 * Token estimate for streamed text, used until the provider reports real usage
 * (Anthropic does mid-stream, OpenAI-compatible endpoints only on the last
 * chunk). Latin text runs ~4 chars/token; CJK and other full-width glyphs are
 * about one token each, so counting them as 4 characters undercounts ~4x.
 */
export function estimateTokens(text: string): number {
  let narrow = 0;
  let wide = 0;
  for (const char of text) {
    if (isWideCodePoint(char.codePointAt(0) ?? 0)) wide += 1;
    else narrow += 1;
  }
  return narrow / 4 + wide;
}

function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
    (cp >= 0x2600 && cp <= 0x27bf) || // Dingbats/emoji-ish symbols that render full width
    (cp >= 0x2e80 && cp <= 0x303e) || // CJK radicals, Kangxi, CJK punctuation
    (cp >= 0x3041 && cp <= 0x33ff) || // Kana, CJK compatibility
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) || // Yi
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) || // Full-width forms
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f000 && cp <= 0x1faff) || // Emoji
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

export function formatSpeed(tokensPerSecond: number): string {
  return `${tokensPerSecond.toFixed(1)} tok/s`;
}

/** Briefer effort labels; every other level speaks for itself. */
export const LEVEL_SHORT: Record<string, string> = {
  minimal: "min",
  medium: "med",
};

/**
 * Model and effort as one token, `code-deepseek-orig:high`. Effort is dropped
 * at `off`: no reasoning needs no label. The model name is left whole — the id
 * already says what it is, and nothing here shortens it.
 */
export function modelLabel(
  model: string,
  level: string,
): { model: string; level?: string } {
  return level === "off"
    ? { model }
    : { model, level: LEVEL_SHORT[level] ?? level };
}

/** Seconds, then minutes with padded seconds, then hours with padded minutes. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m${String(total % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * One response's speed sample, timed from the request leaving to the response
 * ending. `estimate` accumulates streamed text and `actual` is the
 * provider-reported output count (0 while unknown); a reading takes whichever
 * is larger until the response ends, where `actual` wins.
 */
export type SpeedTracker =
  | { phase: "idle"; startedAt: number }
  | {
      phase: "streaming" | "done";
      startedAt: number;
      at: number;
      estimate: number;
      actual: number;
    };

export type SpeedReading = { tps: number; streaming: boolean };

/** Arm a new response at `startedAt`. The previous reading stays on screen until output resumes. */
export function speedBegin(startedAt: number): SpeedTracker {
  return { phase: "idle", startedAt };
}

export function speedDelta(
  tracker: SpeedTracker,
  delta: string,
  at: number,
  actual: number,
): SpeedTracker {
  const prior = tracker.phase === "idle" ? undefined : tracker;
  return {
    phase: "streaming",
    startedAt: tracker.startedAt,
    at,
    estimate: (prior?.estimate ?? 0) + estimateTokens(delta),
    actual: Math.max(prior?.actual ?? 0, actual),
  };
}

export function speedEnd(
  tracker: SpeedTracker,
  at: number,
  actual: number,
): SpeedTracker {
  // No delta ever arrived: there is no sample, and any tokens the provider
  // reports for an empty response describe nothing worth a rate.
  if (tracker.phase === "idle") return tracker;
  return {
    phase: "done",
    startedAt: tracker.startedAt,
    at,
    estimate: tracker.estimate,
    // A completed response's provider count is authoritative; keep the estimate
    // only when the provider reported nothing at all.
    actual: actual > 0 ? actual : tracker.actual,
  };
}

/** Reading for the status line, or undefined when the sample cannot support one. */
export function speedReading(tracker: SpeedTracker): SpeedReading | undefined {
  if (tracker.phase === "idle") return undefined;
  const tokens =
    tracker.phase === "done" && tracker.actual > 0
      ? tracker.actual
      : Math.max(tracker.estimate, tracker.actual);
  const elapsed = tracker.at - tracker.startedAt;
  if (tokens <= 0 || elapsed <= 0) return undefined;
  if (tokens < SPEED_MIN_TOKENS || elapsed < SPEED_MIN_MS) return undefined;
  return {
    tps: (tokens * 1000) / elapsed,
    streaming: tracker.phase === "streaming",
  };
}

export type ComposerVisibilityState = {
  hidden: boolean;
  lastViewportTop: number;
};

/**
 * The dock's minimum height for the editor: zero while collapsed, otherwise
 * never more rows than the editor actually paints. pi hard-codes `minSize: 3`
 * (`chat-viewport.js`), but this editor paints one rule plus the prompt, so an
 * empty composer is two rows — the unclamped minimum leaves a blank row below.
 */
export function composerMinSize(
  hidden: boolean,
  renderedRows: number,
  original: number | undefined,
): number {
  if (hidden) return 0;
  return Math.min(original ?? 0, renderedRows);
}

export type RulePart = { key: SegmentKey; text: string };

export type RuleOptions = {
  /** Colored separator between two segments. */
  sep: string;
  /** Paints the rule that follows the text. */
  fill: (text: string) => string;
  /** Columns of rule kept before segments start giving way. */
  minGap?: number;
};

/**
 * Lay out the status rule as one left-aligned run of segments with the rule
 * filling whatever is left of the row.
 *
 * Everything sits on the left on purpose. Right-aligning the live counters was
 * tried and rejected: on a wide screen that is two anchors at opposite edges,
 * and reading "what model, how fast, how long" cost a saccade across the whole
 * terminal. One anchor at the start of the line is the cheap one; the tail
 * numbers moving their own width around costs nothing because nothing follows
 * them.
 *
 * While the line does not fit, segments give way in TRIM_ORDER and the rule
 * keeps at least `minGap` columns; when even that fails (a terminal narrower
 * than one segment) the line is truncated.
 */
export function composeRule(parts: RulePart[], width: number, options: RuleOptions): string {
  const minGap = options.minGap ?? 4;
  const kept = parts.map((part) => ({ ...part }));
  const body = () => kept.filter((part) => part.text).map((part) => part.text).join(options.sep);
  const fits = () => visibleWidth(body()) + (body() ? 1 : 0) + minGap <= width;

  for (const key of TRIM_ORDER) {
    if (fits()) break;
    for (const part of kept) if (part.key === key) part.text = "";
  }

  const text = body();
  if (!text) return options.fill("─".repeat(Math.max(0, width)));
  const line = ` ${text} `;
  const room = width - visibleWidth(line);
  if (room < minGap) return truncateToWidth(line, Math.max(0, width), "…");
  return line + options.fill("─".repeat(room));
}

/**
 * Decide whether the collapsed composer hides itself on this frame.
 *
 * Hiding now really returns the rows to the transcript instead of rendering
 * blank ones; the catch is that the transcript viewport grows. Once it is tall
 * enough to fit everything, pi clamps the scroll position back to the end and
 * flips `isFollowingOutput` back on, so the composer pops back and the scroll
 * position is lost — the reason the old version could only blank the rows.
 *
 * So collapse only when more than `composerRows` lines sit below the viewport:
 * after growing, the view still ends before the transcript end and the state is
 * stable. Collapsing also only triggers on an upward scroll, so typing does not
 * bring the composer back just to have it vanish on the next frame.
 */
export function stepComposerVisibility(
  state: ComposerVisibilityState,
  view: ScrollViewLike,
  composerRows: number,
): ComposerVisibilityState & { hide: boolean } {
  const below =
    typeof view.contentHeight === "number"
      ? view.contentHeight - view.viewportHeight - view.scrollTop
      : undefined;

  if (state.hidden) {
    // Back at the live end (Ctrl+End, scrolling down, or new output catching up).
    if (view.isFollowingEnd === true || below === undefined || below <= 0) {
      return { hidden: false, lastViewportTop: view.scrollTop, hide: false };
    }
    return { ...state, hide: true };
  }

  const hide =
    state.lastViewportTop >= 0 &&
    view.scrollTop < state.lastViewportTop &&
    below !== undefined &&
    below > composerRows;
  return { hidden: hide, lastViewportTop: view.scrollTop, hide };
}

/**
 * pi's fullscreen dock hard-codes `minSize: 3` for the editor
 * (`chat-viewport.js`), so returning zero lines only paints the rows blank —
 * they are still reserved. Reclaiming them means clearing that layout entry's
 * minSize too; `Stack.entries` is read by both VStack.render and the layout
 * tree, so one mutation covers both.
 */
export type StackEntryLike = { component: unknown; minSize?: number };
export type StackLike = { entries?: StackEntryLike[] };
export type LayoutBoxLike = {
  component?: StackLike;
  children?: LayoutBoxLike[];
};
export type LayoutFrameLike = { root?: LayoutBoxLike };

/** Whether `component` is `editor` or wraps it (pi puts the editor in a Container). */
export function wrapsEditor(
  component: unknown,
  editor: unknown,
  depth = 0,
): boolean {
  if (component === editor) return true;
  if (depth > 8) return false;
  const children = (component as { children?: unknown[] } | undefined)
    ?.children;
  return (
    Array.isArray(children) &&
    children.some((child) => wrapsEditor(child, editor, depth + 1))
  );
}

/**
 * The innermost stack entry that wraps `editor` — that is the fullscreen dock's
 * editor slot, whose `minSize: 3` is what keeps the rows reserved. The editor
 * itself never shows up in the layout tree (the dock renders it inside a plain
 * Container), so the match has to go through `children`.
 */
export function findDockEntry(
  root: LayoutBoxLike | undefined,
  editor: unknown,
): { stack: StackLike; entry: StackEntryLike } | undefined {
  const search = (
    box: LayoutBoxLike,
  ): { stack: StackLike; entry: StackEntryLike } | undefined => {
    // Deeper wins: the root stack also wraps the editor through the dock.
    for (const child of box.children ?? []) {
      const deeper = search(child);
      if (deeper) return deeper;
    }
    const stack = box.component;
    if (!stack?.entries) return undefined;
    const entry = stack.entries.find((candidate) =>
      wrapsEditor(candidate.component, editor),
    );
    return entry ? { stack, entry } : undefined;
  };
  return root ? search(root) : undefined;
}

/**
 * 空白输入行（prompt 里一个字都还没写）按左方向键 = 打开会话列表
 * （默认是 pi-session-archive 的 `/agents`，没装则退回 `/resume`）。
 * 空行上左键本来无事可做（光标已经在第 0 列），所以不抢任何正常操作；
 * 一有内容就还给编辑器的光标左移。补全菜单打开时也不抢，否则左键不能退出候选。
 */
export function blankLineOpensSessions(
  data: string,
  text: string,
  autocompleteOpen: boolean,
): boolean {
  if (autocompleteOpen || text.length > 0) return false;
  return matchesKey(data, "left");
}

export default function (pi: ExtensionAPI) {
  let active: ExtensionContext | undefined;
  let sessionTag = "";
  let redraw: (() => void) | undefined;
  // The reading is kept across messages: `message_start` only arms the reset so
  // the last number stays on screen instead of blinking out during prefill.
  let speed: SpeedTracker = speedBegin(0);
  let awaitingFirstDelta = false;
  let requestedAt = 0;
  // Live round timer. No event fires while a long tool runs, so a one-second
  // interval redraws the status line to keep the number counting.
  let turnStartedAt: number | undefined;
  let lastTurnMs: number | undefined;
  let turnTicker: ReturnType<typeof setInterval> | undefined;

  const stopTurnTicker = () => {
    if (turnTicker) clearInterval(turnTicker);
    turnTicker = undefined;
  };

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    active = ctx;
    // Session ids are UUIDv7: the first 6 hex chars are the top 24 bits of the
    // millisecond timestamp, so every session started within the same ~4.7h
    // window shares that prefix. The trailing chars are pure randomness, and 8
    // hex chars is the shortest token tmux-fingers will pick up.
    sessionTag = ctx.sessionManager.getSessionId().slice(-8) || icon.pi;

    // The status rule is the editor's top border (see renderTopBorder below).
    // Hide Pi's separate native footer to avoid a second status line.
    ctx.ui.setFooter(() => ({ render: () => [], invalidate() {} }));

    ctx.ui.setWidget(WIDGET, undefined);
    ctx.ui.setEditorComponent((tui, theme, kb) => {
      redraw = () => tui.requestRender();
      return new class extends CustomEditor {
        // Rows the base editor hid above / below the visible prompt. The two
        // rules that used to report them are one rule now, so they are reported
        // side by side on it.
        private hiddenAbove = 0;
        private hiddenBelow = 0;
        private visibleInputRows = 1;

        /**
         * The status indicator pi would otherwise park in a dock row above the
         * editor (see the `embedWorkingStatus` option at the bottom of this
         * factory). Private on CustomEditor, but the setter is the public handle
         * on it, so a cast is all it takes to read it back.
         */
        private statusIndicator(): { renderInBorder(width: number): string } | undefined {
          return (this as unknown as {
            workingStatusIndicator?: { renderInBorder(width: number): string };
          }).workingStatusIndicator;
        }

        /**
         * The rule is rebuilt in render(): the marker for prompt rows hidden
         * *below* is only known once the base editor has laid the prompt out. The
         * border hooks just record what they are told.
         */
        protected override renderTopBorder(_width: number, hiddenLineCount: number): string {
          this.hiddenAbove = hiddenLineCount;
          return "";
        }

        protected override renderBottomBorder(_width: number, hiddenLineCount: number): string {
          this.hiddenBelow = hiddenLineCount;
          return "";
        }

        /**
         * One left-anchored run: identity first, live counters last, then the
         * rule that separates the composer from the transcript.
         *
         * The spinner rides in this rule instead of pi's dock row above the
         * editor: that row is a `Loader`, which paints a blank line before the
         * spinner, so the embedded form buys two rows of transcript back. The
         * round clock rides on the spinner for the same reason in the other axis:
         * "how long has this been going" is one question, so `⠹ Working 9m19s` is
         * one token instead of two segments and a separator. The finished round
         * keeps its own `⏲ 9m19s`, where the spinner no longer is.
         */
        private statusRule(width: number): string {
          if (!active || width < 12) return color(RULE, "─".repeat(Math.max(0, width)));
          const parts: RulePart[] = [];
          const started = turnStartedAt;
          const elapsed = started === undefined ? lastTurnMs : Date.now() - started;
          const indicator = this.statusIndicator()?.renderInBorder(Math.max(1, Math.min(width - 2, 72)));
          // Only a live round moves onto the spinner: a finished one keeps its own
          // segment, because the spinner it would ride on is gone.
          const clockOnSpinner = TURN && started !== undefined && elapsed !== undefined && Boolean(indicator);
          if (indicator) {
            const clock = clockOnSpinner && elapsed !== undefined
              ? ` ${color("#999999", formatElapsed(elapsed))}`
              : "";
            parts.push({ key: "indicator", text: indicator + clock });
          }
          parts.push({ key: "session", text: color("#febc38", sessionTag || icon.pi) });
          const rawLevel = pi.getThinkingLevel();
          const label = modelLabel(
            active.model?.name ?? active.model?.id ?? "no-model",
            rawLevel,
          );
          let modelText = `${icon.model ? icon.model + " " : ""}${color("#d787af", label.model)}`;
          if (label.level) {
            // Effort rides on the model: same token, one more colon instead of a
            // whole segment and separator.
            const hot =
              rawLevel === "high" || rawLevel === "xhigh" || rawLevel === "max";
            modelText +=
              color("#808080", ":") +
              (hot ? rainbow(label.level) : color("#b281d6", label.level));
          }
          parts.push({ key: "model", text: modelText });
          parts.push({ key: "folder", text: color("#00afaf", `${icon.folder} ${basename(active.cwd) || active.cwd}`) });
          const scroll = [
            this.hiddenAbove ? `↑${this.hiddenAbove}` : "",
            this.hiddenBelow ? `↓${this.hiddenBelow}` : "",
          ].filter(Boolean).join(" ");
          if (scroll) parts.push({ key: "scroll", text: color("#6c6c6c", scroll) });

          // Live counters go last: their width changes every second, and nothing
          // sits to their right, so the numbers may move without moving anything
          // else.
          const usage = active.getContextUsage();
          const window = usage?.contextWindow ?? active.model?.contextWindow;
          if (window) {
            const percent = usage?.percent;
            const tint =
              percent !== null && percent !== undefined && percent > 90
                ? "#e06060"
                : percent !== null && percent !== undefined && percent > 70
                  ? "#febc38"
                  : "#999999";
            const used = usage?.tokens == null ? "?" : compact(usage.tokens);
            parts.push({ key: "context", text: color(tint, `${icon.context} ${used}/${compact(window)}`) });
          }
          if (TURN && elapsed !== undefined && !clockOnSpinner) {
            const tint = started === undefined ? "#6c6c6c" : "#89d281";
            parts.push({ key: "turn", text: color(tint, `${icon.turn} ${formatElapsed(elapsed)}`) });
          }
          if (SPEED) {
            const reading = speedReading(speed);
            if (reading) {
              const tint = reading.streaming ? "#999999" : "#6c6c6c";
              parts.push({ key: "speed", text: color(tint, `${icon.speed} ${formatSpeed(reading.tps)}`) });
            }
          }
          return composeRule(parts, width, { sep: SEP(), fill: (text) => color(RULE, text) });
        }

        // Fullscreen only: while the transcript is scrolled away from the live
        // end, give the composer's rows back to the transcript and bring them
        // back on the next keystroke.
        private composer: ComposerVisibilityState = {
          hidden: false,
          lastViewportTop: -1,
        };

        private showComposer(): void {
          if (!this.composer.hidden) return;
          const view = (tui as AltScreenChrome).getPrimaryScrollView?.();
          this.composer = {
            hidden: false,
            lastViewportTop: view?.scrollTop ?? this.composer.lastViewportTop,
          };
        }

        private scrollView(): ScrollViewLike | undefined {
          if (!HIDE_EDITOR_ON_SCROLL || !isAltScreen(tui)) return undefined;
          return (tui as AltScreenChrome).getPrimaryScrollView?.();
        }

        private dockEntry: StackEntryLike | undefined;
        private dockStack: StackLike | undefined;
        private dockOriginalMinSize: number | undefined;

        /**
         * Keep the dock's minimum height for the editor in sync with what the
         * editor actually renders (and drop it to zero while collapsed).
         * Returns whether the dock was found: without it the rows would only go
         * blank, so the caller keeps the composer.
         */
        private applyDockMinSize(
          hidden: boolean,
          renderedRows: number,
        ): boolean {
          if (
            !this.dockEntry ||
            !this.dockStack?.entries?.includes(this.dockEntry)
          ) {
            const layout = (
              tui as unknown as { currentLayout?: LayoutFrameLike }
            ).currentLayout;
            const found = findDockEntry(layout?.root, this);
            this.dockStack = found?.stack;
            this.dockEntry = found?.entry;
            // Capture the baseline once: re-discovery may already see our value.
            if (found && this.dockOriginalMinSize === undefined) {
              this.dockOriginalMinSize = found.entry.minSize;
            }
          }
          if (!this.dockEntry) return false;
          this.dockEntry.minSize = composerMinSize(
            hidden,
            renderedRows,
            this.dockOriginalMinSize,
          );
          return true;
        }

        private renderComposer(width: number): string[] {
          // The base editor still owns text wrapping, cursor, history and autocomplete.
          const lines = super.render(width);
          // Row 0 is the rule (rebuilt below, once the layout knows about rows
          // hidden below), the next `renderedVisibleLineCount` rows are the
          // prompt, the row after them is the bottom border we drop, and the rest
          // is the autocomplete menu.
          const rows = (this as unknown as { renderedVisibleLineCount: number }).renderedVisibleLineCount || 1;
          const input = lines.slice(1, 1 + rows);
          this.visibleInputRows = input.length;
          const composer = [this.statusRule(width), ...input];
          if (FOOTER_RULE()) composer.push(color(RULE, "─".repeat(Math.max(0, width))));
          return [...composer, ...lines.slice(2 + rows)];
        }

        override render(width: number): string[] {
          const lines = this.renderComposer(width);
          const view = this.scrollView();
          if (view)
            this.composer = stepComposerVisibility(
              this.composer,
              view,
              lines.length,
            );
          else this.composer.hidden = false;

          // Without the dock, collapsing would only paint the rows blank.
          if (this.composer.hidden && !this.applyDockMinSize(true, 0))
            this.composer.hidden = false;
          if (!this.composer.hidden) this.applyDockMinSize(false, lines.length);
          patchScrollHint(tui);
          // No placeholder rows: the transcript grows by exactly these rows, so
          // scrolling up buys readable lines instead of blank space.
          return this.composer.hidden ? [] : lines;
        }

        /**
         * Dispatch a slash command through the normal submit path, without leaving
         * its text in the editor. `onSubmit` is the same function a typed Enter
         * calls, so pi still owns the command context and selector lifecycle.
         * Returns false when the command is not registered in this session —
         * `pi.getCommands()` also drops commands disabled in settings.
         */
        private submitCommand(name: string): boolean {
          if (!name) return false;
          let registered = false;
          try {
            registered = pi
              .getCommands()
              .some((command) => command.name === name);
          } catch {
            return false; // Runtime torn down; leave the key alone.
          }
          if (!registered) return false;
          const submit = this.onSubmit;
          if (!submit) return false;
          this.setText("");
          try {
            void Promise.resolve(submit(`/${name}`)).catch(() => {});
          } catch {
            return false; // Sync throw: let the caller fall back to /resume.
          }
          return true;
        }

        override handleInput(data: string): void {
          // 空白行按左键 = 打开会话列表：装了 pi-session-archive 就走它的
          // /agents 归档视图，否则退回 actionHandlers 里的 app.session.resume
          // （原生 /resume）。扩展命令没有 app action，只能按命令文本提交。
          if (
            !isKeyRelease(data) &&
            blankLineOpensSessions(
              data,
              this.getText(),
              this.isShowingAutocomplete(),
            )
          ) {
            // 装了 pi-session-archive 就用它的 /agents 视图（归档 + 会话列表）。
            // 走 sendUserMessage + expandPromptTemplates 而不是直接调 UI：
            // 只有命令上下文才有 switchSession，而展开扩展命令不会触发一轮模型调用。
            if (pi.getCommands().some((command) => command.name === "agents")) {
              this.showComposer();
              void Promise.resolve(
                pi.sendUserMessage("/agents", { expandPromptTemplates: true }),
              ).catch(() => {});
              return;
            }
            const openResume = this.actionHandlers.get("app.session.resume");
            if (openResume) {
              openResume();
              return;
            }
          }
          // Scroll keys must not resurrect the collapsed composer: scrolling up
          // would only hide it again, and scrolling down should keep it hidden
          // until the live end is reached.
          if (this.scrollViewByKey(data)) return;
          this.showComposer(); // Any other keystroke brings the composer back.
          super.handleInput(data);
        }

        /**
         * Fullscreen only: shift+up/down and ctrl+p/ctrl+n step the transcript a
         * few lines at a time. The keys are deliberately not bound to an
         * alt-screen action in keybindings.json, so they reach the editor; the
         * built-in alt-screen actions can only move one line. ctrl+p is
         * otherwise `tui.editor.historyPrevious`, which this shadows only while
         * fullscreen is active.
         */
        private scrollViewByKey(data: string): boolean {
          const alt = tui as AltScreenChrome;
          if (!isAltScreen(tui) || !alt.scrollBy || isKeyRelease(data))
            return false;
          for (const [key, lines] of [
            ["shift+up", -SCROLL_LINES],
            ["ctrl+p", -SCROLL_LINES],
            ["shift+down", SCROLL_LINES],
            ["ctrl+n", SCROLL_LINES],
          ] as const) {
            if (matchesKey(data, key)) {
              alt.scrollBy(lines);
              return true;
            }
          }
          return false;
        }

        override insertTextAtCursor(text: string): void {
          this.showComposer(); // Programmatic insert (clipboard image, paste).
          super.insertTextAtCursor(text);
        }

        override handleMouse(event: TuiMouseEvent) {
          // While the composer is blanked out, stay out of the way: wheel events over
          // these rows must keep scrolling the transcript, and a click has nothing to
          // hit.
          if (this.composer.hidden) return undefined;
          // The base Editor counts a bottom-border row between the prompt and the
          // autocomplete menu; this render omits it, so the menu sits one row
          // higher than it thinks. No side bars, so x/width pass through.
          const autocompleteStart = this.visibleInputRows + 1;
          return super.handleMouse({
            ...event,
            y: event.y >= autocompleteStart ? event.y + 1 : event.y,
          });
        }
      }(tui, theme, kb, {
        // Take the working spinner into the top border instead of letting pi put
        // it in a dock row above the editor. That row is a Loader — a blank line
        // plus the spinner line — and those two rows are the point of all this.
        embedWorkingStatus: true,
      });
    });
  });

  pi.on("message_start", (event) => {
    if (event.message.role === "user") {
      // A queued message arriving mid-round steers the same round; only a prompt
      // sent while idle starts a new clock.
      if (turnStartedAt === undefined) {
        turnStartedAt = Date.now();
        stopTurnTicker();
        turnTicker = setInterval(() => redraw?.(), 1000);
      }
      return;
    }
    if (event.message.role !== "assistant") return;
    // Average over the whole response: `timestamp` is when the request went
    // out, which is also where the provider's own `durationMs` starts. The
    // reading stays on screen until output resumes.
    requestedAt = event.message.timestamp ?? Date.now();
    awaitingFirstDelta = true;
  });

  if (SPEED) {
    pi.on("message_update", (event) => {
      const update = event.assistantMessageEvent;
      const delta =
        update.type === "text_delta" ||
        update.type === "thinking_delta" ||
        update.type === "toolcall_delta"
          ? update.delta
          : undefined;
      if (delta === undefined) return;
      if (awaitingFirstDelta) {
        speed = speedBegin(requestedAt);
        awaitingFirstDelta = false;
      }
      // `usage.output` reaches us mid-stream on Anthropic and only on the last
      // chunk elsewhere; speedReading prefers it as soon as it exceeds the estimate.
      speed = speedDelta(
        speed,
        delta,
        Date.now(),
        event.message.usage?.output ?? 0,
      );
      redraw?.();
    });

    pi.on("message_end", (event) => {
      if (event.message.role !== "assistant") return;
      // Aborted before the first delta: there is no sample for this response, and
      // the tracker still holds the previous one — finalizing it with this
      // response's end time would stretch its elapsed time into a wrong number.
      if (awaitingFirstDelta) {
        awaitingFirstDelta = false;
        return;
      }
      speed = speedEnd(speed, Date.now(), event.message.usage?.output ?? 0);
      redraw?.();
    });
  }

  pi.on("agent_settled", () => {
    if (turnStartedAt === undefined) return;
    lastTurnMs = Date.now() - turnStartedAt;
    turnStartedAt = undefined;
    stopTurnTicker();
    redraw?.();
  });

  pi.on("session_shutdown", () => stopTurnTicker());

  pi.on("message_update", () => redraw?.());
  pi.on("turn_end", () => redraw?.());
  pi.on("model_select", () => redraw?.());
  pi.on("thinking_level_select", () => redraw?.());
}
