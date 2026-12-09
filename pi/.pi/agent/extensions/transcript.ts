/**
 * transcript — 把当前分支渲染成一份 Markdown，用 $EDITOR 打开。
 *
 * 为什么用 getBranch 而不是 getEntries：getEntries 是整个文件（含你切走的分支、
 * 被 /tree 遗弃的路径），getBranch 只走当前 leaf 到 root 这一条，也就是你实际看到的
 * 对话。因为它不经过 compaction 投影，历史上的原话仍然完整保留，适合搜索。
 *
 * 为什么每次覆盖同一个文件：这是一份快照，不是工作区。按行号/内容做缓存 key
 * 会在 session 文件被重写（v1→v3 迁移）后给出过期内容，故意不缓存。
 *
 * 骨架用标签而不是 Markdown 标题（<turn1> <user> <assistant>）：
 * 文档里的每个 `#` 标题都是模型自己写的，`grep '^#'` / 大纲视图不会被骨架污染。
 *
 * 工具活动不占正文位置：两次模型发言之间的所有工具调用收进一个 `{{{ tools …` / `}}}`
 * 折叠块。`foldmethod=marker` 下收起后一个块只剩一行摘要（几次调用、都是什么工具），
 * 整份文件读起来就是纯对话。块里的原文如果有 `{{{` / `}}}`，折叠会提前结束——只影响
 * 折叠观感，不影响内容。
 *
 * 默认只留用户输入和模型的正文：thinking、工具结果、扩展状态全丢（一次实测
 * 755k → 50k 字符）。`/transcript all` 才把参数、原始输出、thinking 全展开。
 * 丢掉多少写在 front matter 的 elided 里，免得误以为这就是全部。
 *
 * 打开后光标停在文件末尾：vim 家族加 `+normal G`，别的编辑器不加（不认 `+cmd`）。
 *
 * ctrl+s 原本是 app.models.save，不在保留键位表里，所以扩展会覆盖它
 * （pi 启动时给一条 diagnostic 警告，属预期）。不想要就把 SHORTCUT 改成别的。
 */

import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type {
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
	SessionEntry,
	SessionHeader,
} from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";

const COMMAND = "transcript";
const SHORTCUT = "ctrl+s";

/** compact：只有人的输入和模型的正文。full：再加上 thinking、工具参数与原始输出、扩展状态。 */
export type Detail = "compact" | "full";

type Attrs = Record<string, string | number | undefined>;

interface Render {
	detail: Detail;
	out: string[];
	/** 还没落盘的折叠块内容：调用在前，结果在后，按到达顺序。 */
	tools: string[];
	/** 折叠块里这些行对应哪些工具，用来写摘要头。 */
	names: string[];
	since: string;
	elided: { thinking: number; toolResults: number };
}

/** 围栏长度比内容里最长的反引号多一，内容里带 ``` 也不会提前闭合。 */
function fence(value: string, lang = ""): string {
	const longest = Math.max(3, ...Array.from(value.matchAll(/`+/g), (match) => match[0].length + 1));
	const ticks = "`".repeat(longest);
	return `${ticks}${lang}\n${value}\n${ticks}`;
}

function clock(timestamp: number | string | undefined): string {
	if (timestamp === undefined) return "";
	const date = new Date(timestamp);
	if (Number.isNaN(date.getTime())) return "";
	return date.toTimeString().slice(0, 8);
}

function quote(value: unknown): string {
	return JSON.stringify(value ?? null);
}

function attribute(name: string, value: string | number | undefined): string {
	if (value === undefined || value === "") return "";
	const text = String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
	return ` ${name}="${text}"`;
}

function open(name: string, attrs?: Attrs): string {
	return `<${name}${Object.entries(attrs ?? {}).map(([key, value]) => attribute(key, value)).join("")}>`;
}

function selfClosing(name: string, attrs?: Attrs): string {
	return `${open(name, attrs).slice(0, -1)}/>`;
}

/** 一段 = 一个标签块：标签紧贴内容，块与块之间才留空行。 */
function block(render: Render, name: string, attrs: Attrs | undefined, body: string): void {
	const content = body.trim();
	if (!content) return;
	render.out.push(`${open(name, attrs)}\n${content}\n</${name}>`);
}

/** 单行块：标签里塞一行文字，给一行就够了的骨架用。 */
function line(render: Render, name: string, attrs: Attrs | undefined, text: string): void {
	const content = text.trim();
	if (!content) return;
	render.out.push(`${open(name, attrs)}${content}</${name}>`);
}

/** message.content 既可能是字符串，也可能是内容块数组。 */
function textBlocks(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (block?.type === "text" && typeof block.text === "string") parts.push(block.text);
		else if (block?.type === "image") parts.push(`[image: ${String(block.mimeType ?? "unknown")}]`);
	}
	return parts.join("\n\n");
}

/** `bash ×2, read`，按首次出现排序，比一次一条更好扫。 */
function tally(names: string[]): string {
	const counts = new Map<string, number>();
	for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
	return [...counts].map(([name, count]) => (count === 1 ? name : `${name} ×${count}`)).join(", ");
}

/** 一行摘要里最有信息量的那个参数。 */
const ARGUMENT_KEYS = ["command", "path", "file_path", "pattern", "query", "url"];

function shorten(value: string): string {
	const flat = value.replace(/\s+/g, " ").trim();
	return flat.length <= 120 ? flat : `${flat.slice(0, 119)}…`;
}

function primaryArgument(args: Record<string, unknown> | undefined, name: string): string {
	for (const key of ARGUMENT_KEYS) {
		const value = args?.[key];
		if (typeof value === "string" && value.trim()) return shorten(value);
	}
	const entries = Object.entries(args ?? {});
	return entries.length === 0 ? name : shorten(JSON.stringify(Object.fromEntries(entries.slice(0, 3))));
}

function toolArguments(args: Record<string, unknown> | undefined, name: string): string {
	const entries = Object.entries(args ?? {});
	const command = entries.find(([key]) => key === "command")?.[1];
	if ((name === "bash" || name === "shell") && typeof command === "string") {
		const rest = Object.fromEntries(entries.filter(([key]) => key !== "command"));
		const body = Object.keys(rest).length === 0 ? "" : `\n\nArguments:\n\n${fence(JSON.stringify(rest, null, 2), "json")}`;
		return `${fence(command, "sh")}${body}`;
	}
	return fence(JSON.stringify(args ?? {}, null, 2), "json");
}

function pushTool(render: Render, chunk: string, name: string | undefined, timestamp: number | string | undefined): void {
	if (render.tools.length === 0) render.since = clock(timestamp);
	render.tools.push(chunk);
	if (name) render.names.push(name);
}

/** 把攒下的工具活动收成一个折叠块。空的时候什么都不写。 */
function flushTools(render: Render): void {
	if (render.tools.length === 0) return;
	const summary = render.names.length > 0 ? `tools ${render.names.length} · ${tally(render.names)}` : "tools";
	const head = [summary, render.since].filter(Boolean).join(" · ");
	render.out.push(`{{{ ${head}\n${render.tools.join(render.detail === "full" ? "\n\n" : "\n")}\n}}}`);
	render.tools = [];
	render.names = [];
	render.since = "";
}

function renderAssistant(message: Extract<AgentMessage, { role: "assistant" }>, render: Render): void {
	const thinking: string[] = [];
	const text: string[] = [];
	const calls: { name: string; arguments: Record<string, unknown> | undefined }[] = [];
	for (const item of message.content) {
		if (item.type === "text") text.push(item.text);
		else if (item.type === "thinking") thinking.push(item.thinking);
		else if (item.type === "toolCall") calls.push({ name: item.name, arguments: item.arguments as Record<string, unknown> | undefined });
	}
	// 一个 turn 的工具活动收成一个折叠块，所以这里不落盘，等 turn 结束时再写。
	// thinking 常常比正文多一个数量级（一次实测 400k vs 23k 字），compact 下不留。
	if (render.detail === "full") block(render, "thinking", { ts: clock(message.timestamp) }, thinking.join("\n\n"));
	else for (const chunk of thinking) if (chunk.trim()) render.elided.thinking += 1;
	block(render, "assistant", undefined, text.join("\n\n"));
	for (const call of calls) {
		if (render.detail === "full") pushTool(render, `${open("tool-call", { name: call.name })}\n\n${toolArguments(call.arguments, call.name)}\n\n</tool-call>`, call.name, message.timestamp);
		else pushTool(render, `${clock(message.timestamp)} ${primaryArgument(call.arguments, call.name)}`, call.name, message.timestamp);
	}
	if (message.errorMessage) block(render, "error", undefined, message.errorMessage);
}

function renderToolResult(message: Extract<AgentMessage, { role: "toolResult" }>, render: Render): void {
	const body = stripTerminalSequences(textBlocks(message.content)).trimEnd();
	if (render.detail === "full") {
		// 工具输出常常自带 Markdown 标题，包进围栏，避免污染本文档的目录结构。
		pushTool(render, `${open("tool-result", { name: message.toolName, error: message.isError ? "1" : undefined })}\n\n${fence(body, "text")}\n\n</tool-result>`, "", message.timestamp);
		return;
	}
	if (!message.isError) {
		render.elided.toolResults += 1;
		return;
	}
	// 失败要留在正文里，不能被折进工具块。
	flushTools(render);
	block(render, "tool-error", { name: message.toolName }, body.split("\n").find((row) => row.trim()) ?? "");
}

function renderMessage(message: AgentMessage, render: Render): void {
	switch (message.role) {
		case "user": {
			const body = message.content === undefined ? "" : typeof message.content === "string" ? message.content : textBlocks(message.content);
			block(render, "user", undefined, body);
			return;
		}
		case "assistant":
			renderAssistant(message, render);
			return;
		case "toolResult":
			renderToolResult(message, render);
			return;
		case "bashExecution": {
			flushTools(render);
			if (render.detail === "full") {
				block(render, "bash", { command: message.command }, fence(stripTerminalSequences(String(message.output ?? "")).trimEnd(), "text"));
				return;
			}
			line(render, "bash", undefined, message.command);
			return;
		}
		case "system":
			return;
		default: {
			flushTools(render);
			const custom = message as { role: string; content?: unknown; customType?: string };
			const label = custom.customType ? `${custom.role} · ${custom.customType}` : custom.role;
			block(render, "custom", { kind: label }, textBlocks(custom.content));
		}
	}
}

function renderEntry(entry: SessionEntry, render: Render): void {
	switch (entry.type) {
		case "message":
			renderMessage(entry.message, render);
			return;
		case "model_change":
			flushTools(render);
			render.out.push(selfClosing("model", { provider: entry.provider, id: entry.modelId }));
			return;
		case "thinking_level_change":
			flushTools(render);
			render.out.push(selfClosing("thinking-level", { value: entry.thinkingLevel }));
			return;
		case "compaction":
			flushTools(render);
			block(render, "compaction", { ts: clock(entry.timestamp) }, String(entry.summary));
			return;
		case "branch_summary":
			flushTools(render);
			block(render, "branch-summary", { ts: clock(entry.timestamp) }, String(entry.summary));
			return;
		case "custom":
			flushTools(render);
			if (render.detail === "full") block(render, "custom", { type: entry.customType }, fence(JSON.stringify(entry.data ?? null, null, 2), "json"));
			else render.out.push(selfClosing("custom", { type: entry.customType }));
			return;
		default:
			return;
	}
}

/** turn 只是个容器：它跟里面的第一块、上一块之间不需要空行。 */
function tightenTurns(body: string): string {
	return body.replace(/^(<turn\d+[^>]*>)\n\n/gm, "$1\n").replace(/\n\n(<\/turn\d+>)/g, "\n$1");
}

export interface TranscriptInput {
	entries: SessionEntry[];
	header: SessionHeader | null;
	name?: string;
	file?: string;
	model?: string;
	exportedAt?: Date;
	detail?: Detail;
}

/** 纯函数：给一份分支，返回 Markdown。方便单测和 CLI 复用。 */
export function renderTranscript(input: TranscriptInput): string {
	const detail = input.detail ?? "compact";
	const front = ["---"];
	if (input.header) {
		front.push(`session: ${quote(input.header.id)}`);
		front.push(`cwd: ${quote(input.header.cwd)}`, `started: ${quote(input.header.timestamp)}`);
	}
	if (input.name) front.push(`name: ${quote(input.name)}`);
	if (input.file) front.push(`file: ${quote(input.file)}`);
	if (input.model) front.push(`model: ${quote(input.model)}`);
	front.push(`detail: ${detail}`);
	front.push(`exported: ${quote((input.exportedAt ?? new Date()).toISOString())}`);
	front.push(`entries: ${input.entries.length}`);

	const render: Render = { detail, out: [], tools: [], names: [], since: "", elided: { thinking: 0, toolResults: 0 } };
	let turn = 0;
	let turnOpen = false;
	for (const entry of input.entries) {
		if (entry.type === "message" && entry.message.role === "user") {
			flushTools(render);
			if (turnOpen) render.out.push(`</turn${turn}>`);
			turn += 1;
			turnOpen = true;
			render.out.push(open(`turn${turn}`, { ts: clock(entry.message.timestamp) }));
			renderMessage(entry.message, render);
			continue;
		}
		renderEntry(entry, render);
	}
	flushTools(render);
	if (turnOpen) render.out.push(`</turn${turn}>`);

	const elided = [
		render.elided.thinking > 0 ? `${render.elided.thinking} thinking blocks` : "",
		render.elided.toolResults > 0 ? `${render.elided.toolResults} tool results` : "",
	].filter(Boolean);
	if (elided.length > 0) front.push(`elided: ${quote(elided.join(", "))}`);
	front.push("---");

	return `${front.join("\n")}\n\n${tightenTurns(render.out.join("\n\n"))}\n`;
}

function editorCommand(): string {
	return process.env.VISUAL?.trim() || process.env.EDITOR?.trim() || "vi";
}

/** 只对 vim 家族加"跳到末行"的参数；别的编辑器不认 `+cmd`。 */
const LAST_LINE_PROGRAMS = new Set(["vi", "vim", "nvim", "gvim", "vimx", "mvim", "view", "vimdiff", "nvim-qt"]);

export function editorJumpArgs(command: string): string[] {
	const program = basename(command.trim().split(/\s+/)[0] ?? "");
	return LAST_LINE_PROGRAMS.has(program) ? ["+normal G"] : [];
}

function shellQuote(value: string): string {
	return `'${value.replaceAll("'", `'\\''`)}'`;
}

function runEditor(command: string, args: string[], file: string): Promise<void> {
	return new Promise((resolve, reject) => {
		// command 来自用户自己的环境变量；文件和参数走位置参数，不会被当成 shell 代码。
		const invocation = args.length === 0 ? command : `${command} ${args.map(shellQuote).join(" ")}`;
		const child = spawn("sh", ["-c", `exec ${invocation} "$@"`, "sh", file], { stdio: "inherit" });
		child.once("error", reject);
		child.once("exit", (code, signal) => {
			if (code === 0) resolve();
			else reject(new Error(`editor exited with ${signal ?? `status ${code}`}`));
		});
	});
}

function parseDetail(args: string): Detail {
	const flag = args.trim().toLowerCase();
	return flag === "all" || flag === "full" || flag === "--all" || flag === "-a" ? "full" : "compact";
}

async function openTranscript(ctx: ExtensionContext | ExtensionCommandContext, detail: Detail): Promise<void> {
	if (ctx.mode !== "tui") {
		ctx.ui.notify(`/${COMMAND} needs the interactive terminal`, "warning");
		return;
	}
	const file = ctx.sessionManager.getSessionFile();
	if (!file) {
		ctx.ui.notify(`this session has no file on disk`, "warning");
		return;
	}

	const entries = ctx.sessionManager.getBranch();
	const header = ctx.sessionManager.getHeader();
	const model = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined;
	const markdown = renderTranscript({
		entries,
		header,
		name: ctx.sessionManager.getSessionName(),
		file,
		model,
		detail,
	});

	// 覆盖写：快照语义。0600 + 私有目录，path 只由 session id 决定。
	const target = join(tmpdir(), "pi-transcript", `${ctx.sessionManager.getSessionId()}.md`);
	await mkdir(dirname(target), { recursive: true, mode: 0o700 });
	await writeFile(target, markdown, { mode: 0o600 });

	const command = editorCommand();
	await ctx.ui.custom<void>((tui, _theme, _keys, done) => {
		tui.stop();
		void runEditor(command, editorJumpArgs(command), target)
			.catch((error: unknown) => {
				ctx.ui.notify(`${COMMAND}: ${error instanceof Error ? error.message : String(error)}`, "error");
			})
			.finally(() => {
				tui.start();
				tui.requestRender(true);
				done();
			});
		return { render: () => [], invalidate: () => {} };
	});
}

export default function transcript(pi: ExtensionAPI): void {
	pi.registerCommand(COMMAND, {
		description: "Render this branch as Markdown and open it in $EDITOR (`all` keeps tool output)",
		handler: (args, ctx) => openTranscript(ctx, parseDetail(args)),
	});
	pi.registerShortcut(SHORTCUT, {
		description: "Open transcript in $EDITOR",
		handler: (ctx) => openTranscript(ctx, "compact"),
	});
}
