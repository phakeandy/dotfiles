/**
 * session-title — 第一轮结束后给 session 起一个名字。
 *
 * 为什么需要：pi 只在 /name 之后才显示标题，否则 /resume、footer、终端标题都是
 * 截断的第一句话。一个 6 个词的标题把"翻历史"变成"扫一眼"。
 *
 * 只读第一轮：用户的第一条 + 助手的第一条回复。一句话定题最便宜（约 1–2k token，
 * 输出 < 20 token），也最准；跑到一半需求已经变了的长会话，由 pi-session-archive
 * 的 `R` 用完整上下文重命名，那里才有它的成本模型。
 *
 * 三条不变量：
 *  - 手动名永远赢。`/name`、`--name` 或别的扩展设过名字（以及用户清空过名字）之后，
 *    自动命名不再发生。
 *  - 自动名只跑一次。resume / reload 时名字已经在 session_info 里，不会重跑。
 *  - 终端标题不在这里设置。pi 自己在 `session_info_changed` 时写成
 *    `π - <name> - <dir>`（dist/modes/interactive/interactive-mode.js），扩展再设
 *    一次只是跟它抢同一个位置。
 *
 * 关闭：`PI_SESSION_TITLE=0`（放在 settings.json 的 env 或 shell 里都行）。
 */

import type {
	ExtensionAPI,
	ExtensionContext,
	ExtensionCommandContext,
	SessionEntry,
} from "@earendil-works/pi-coding-agent";

/** 标题上限，与 pi 的 session 选择器一行的余量对齐。 */
const MAX_TITLE_LENGTH = 60;
/** 输入预算：标题只需要"在做什么"，不需要把第一轮完整读一遍。 */
const USER_CHARS = 3000;
const ASSISTANT_CHARS = 1500;
/** 输出预算：一个标题就是十几个 token，给 32 留足多语言余量。 */
const MAX_TITLE_TOKENS = 32;
/** 失败后换一轮重试的次数上限，避免每次 agent_settled 都打一次模型。 */
const MAX_ATTEMPTS = 2;
/** 我们自己的状态条目；不进 LLM 上下文，但随 session 持久化。 */
const STATE_ENTRY = "session-title";

interface State {
	/** 名字是用户起的（或用户主动清空的），自动命名从此闭嘴。 */
	manual: boolean;
}

type TextPart = { type?: string; text?: string };

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((part): part is TextPart => Boolean(part) && typeof part === "object")
		.filter((part) => part.type === "text" && typeof part.text === "string")
		.map((part) => part.text ?? "")
		.join("\n");
}

export interface FirstRound {
	user: string;
	assistant: string;
}

/**
 * 第一轮 = 第一条有文本的用户消息，加上紧随其后的第一条有文本的助手回复。
 * 分支上可能有 compaction 摘要、skill 展开、tool 结果，这里只看对话本身。
 */
export function firstRound(entries: readonly SessionEntry[]): FirstRound {
	let user = "";
	let assistant = "";
	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const message = entry.message as { role?: string; content?: unknown };
		if (message.role === "user" && user.length === 0) {
			user = textOf(message.content).trim();
			continue;
		}
		if (message.role === "assistant" && user.length > 0) {
			assistant = textOf(message.content).trim();
			if (assistant.length > 0) break;
		}
	}
	return { user, assistant };
}

/** 一屏能读完的提示词。模型只需要知道"说什么语言、几个词、不要额外输出"。 */
export function titlePrompt(round: FirstRound, cwd: string): string {
	const lines = [
		"Name this coding session. Answer with the title only: 3-8 words, at most 60 characters,",
		"no quotes, no trailing punctuation, no explanation.",
		"Use the language the user writes in. Name the task or topic, not the tools.",
		`Working directory: ${cwd}`,
		"",
		"First user message:",
		round.user.slice(0, USER_CHARS),
	];
	if (round.assistant.length > 0) {
		lines.push("", "First assistant reply:", round.assistant.slice(0, ASSISTANT_CHARS));
	}
	return lines.join("\n");
}

/** 模型偶尔会返回围栏、引号、"Title:" 前缀或一整段话；只留第一行并校验。 */
export function cleanTitle(raw: string): string | undefined {
	const line = raw
		.replace(/^```[a-z]*\s*/i, "")
		.replace(/```\s*$/i, "")
		.split("\n")
		.map((candidate) => candidate.trim())
		.find((candidate) => candidate.length > 0);
	if (line === undefined) return undefined;

	const title = line
		.replace(/^(session\s+)?title\s*:\s*/i, "")
		.replace(/^["'“”「」]+|["'“”「」]+$/g, "")
		.replace(/\s+/g, " ")
		.replace(/[.。!！,，;；:：]+$/, "")
		.trim();

	if (title.length === 0 || title.length > MAX_TITLE_LENGTH) return undefined;
	if (/^(untitled|new session|session|conversation|无标题)$/i.test(title)) return undefined;
	return title;
}

function responseText(response: { content: readonly unknown[] }): string {
	return response.content
		.map((block) => {
			const typed = block as TextPart;
			return typed.type === "text" ? (typed.text ?? "") : "";
		})
		.join("\n")
		.trim();
}

async function generate(ctx: ExtensionContext): Promise<string | undefined> {
	const model = ctx.model;
	if (!model || !ctx.modelRegistry.hasConfiguredAuth(model)) return undefined;
	const round = firstRound(ctx.sessionManager.getBranch());
	if (round.user.length === 0) return undefined;

	// streamSimple 是 provider 中立的入口：`reasoning: "off"` 会经过模型的
	// thinkingLevelMap 变成该 provider 的"关思考"。不要用 low —— DeepSeek 这类模型
	// 会把 32 token 的预算全部花在 reasoning 上，返回 finish_reason=length 和空文本。
	// cacheRetention none：这次调用不能污染主对话的 prompt cache。
	const response = await ctx.modelRegistry
		.streamSimple(
			model,
			{
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: titlePrompt(round, ctx.cwd) }],
						timestamp: Date.now(),
					},
				],
			},
			{ maxTokens: MAX_TITLE_TOKENS, cacheRetention: "none", reasoning: "off" },
		)
		.result();
	return cleanTitle(responseText(response));
}

export default function sessionTitle(pi: ExtensionAPI): void {
	let state: State = { manual: false };
	/** 自己写名字时置位，用来区分 session_info_changed 是不是回声。 */
	let writing = false;
	let attempts = 0;

	const loadState = (ctx: ExtensionContext): void => {
		state = { manual: false };
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === STATE_ENTRY) {
				const data = entry.data as Partial<State> | undefined;
				state = { manual: data?.manual === true };
			}
		}
	};

	const saveState = (): void => {
		pi.appendEntry(STATE_ENTRY, { ...state });
	};

	const setName = (name: string): void => {
		writing = true;
		try {
			pi.setSessionName(name);
		} finally {
			writing = false;
		}
	};

	const disabled = (): boolean => process.env.PI_SESSION_TITLE === "0";
	pi.on("session_start", (_event, ctx) => {
		loadState(ctx);
		// 每个 session 实例重新计失败次数；resume 一个没名字的会话允许再试一次。
		attempts = 0;
	});

	pi.on("agent_settled", async (_event, ctx) => {
		if (disabled() || !ctx.hasUI) return; // 子代理、`-p`、JSON 模式都不需要标题
		if (!ctx.sessionManager.isPersisted()) return;
		if (state.manual || pi.getSessionName() !== undefined) return;
		if (attempts >= MAX_ATTEMPTS) return;
		attempts++;
		try {
			const title = await generate(ctx);
			// 生成期间用户可能已经 /name 过；那它就赢了。
			if (title === undefined || state.manual || pi.getSessionName() !== undefined) return;
			setName(title);
		} catch {
			// 标题是装饰，不是任务的一部分：失败就安静地等下一轮或下一次会话。
		}
	});

	pi.on("session_info_changed", (event) => {
		if (writing) return;
		// 任何来自外部的改名——包括用空名字清空——都是"人已经决定了"。清空也要落盘，
		// 否则 resume 之后自动命名会把它重新填上。
		state = { manual: true };
		saveState();
	});

	const show = (ctx: ExtensionCommandContext): void => {
		const name = pi.getSessionName();
		ctx.ui.notify(name === undefined ? "This session has no title" : `Session title: ${name}`, "info");
	};

	pi.registerCommand("title", {
		description: "Show, set, clear, or regenerate the session title",
		handler: async (args, ctx) => {
			const value = args.trim();
			if (value.length === 0 || value === "show") {
				show(ctx);
				return;
			}
			if (value === "clear") {
				state = { manual: true };
				saveState();
				setName("");
				ctx.ui.notify("Session title cleared", "info");
				return;
			}
			if (value === "auto" || value === "regen") {
				state = { manual: false };
				saveState();
				setName("");
				attempts = 0;
				try {
					const title = await generate(ctx);
					if (title === undefined) {
						ctx.ui.notify("Could not generate a title from the first round", "warning");
						return;
					}
					setName(title);
					ctx.ui.notify(`Session title: ${title}`, "info");
				} catch (error) {
					ctx.ui.notify(`Could not generate a title: ${(error as Error).message}`, "warning");
				}
				return;
			}
			state = { manual: true };
			saveState();
			setName(value.slice(0, MAX_TITLE_LENGTH));
			ctx.ui.notify(`Session title: ${pi.getSessionName() ?? value}`, "info");
		},
	});
}
