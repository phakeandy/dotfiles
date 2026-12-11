import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * 直接加载真实扩展（只用 type import，所以不需要解析 pi 的运行时包），
 * 用假的 pi / ctx 驱动事件，验证三条不变量：
 *  - 只读第一轮；
 *  - 自动命名每个 session 只发生一次，且在第一个 agent_settled 之后；
 *  - 手动名（/name、别人设的）永远赢；非交互会话不命名。
 */
const extension = await import(new URL("../extensions/session-title.ts", import.meta.url).href);

const user = (text) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
const assistant = (text) => ({ type: "message", message: { role: "assistant", content: [{ type: "text", text }] } });

function harness({ ui = true, credentials = true, prompt = "Fix the login redirect loop in the auth middleware" } = {}) {
	const handlers = new Map();
	const commands = new Map();
	const entries = [];
	const calls = [];
	const notes = [];
	let sessionName;

	const pi = {
		on: (event, handler) => {
			if (!handlers.has(event)) handlers.set(event, []);
			handlers.get(event).push(handler);
		},
		registerCommand: (name, definition) => commands.set(name, definition),
		appendEntry: (customType, data) => entries.push({ type: "custom", customType, data }),
		getSessionName: () => sessionName,
		setSessionName: (value) => {
			sessionName = value.trim() || undefined;
			for (const handler of handlers.get("session_info_changed") ?? []) handler({ name: sessionName });
		},
	};

	const branch = [user(prompt), assistant("Tightened the cookie scope and dropped the redirect hop.")];
	const ctx = {
		hasUI: ui,
		cwd: "/home/andy/proj",
		model: { provider: "keylights", id: "code-deepseek-orig" },
		modelRegistry: {
			hasConfiguredAuth: () => credentials,
			streamSimple: (model, context, options) => {
				calls.push({ model, context, options });
				return { result: async () => ({ content: [{ type: "text", text: "Fix login redirect loop" }] }) };
			},
		},
		sessionManager: {
			isPersisted: () => true,
			getBranch: () => [...branch, ...entries],
		},
		ui: { notify: (text) => notes.push(text) },
	};

	extension.default(pi);

	const fire = async (event, payload = {}) => {
		for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
	};

	return {
		pi,
		ctx,
		branch,
		entries,
		calls,
		notes,
		commands,
		fire,
		name: () => sessionName,
		command: (name) => commands.get(name),
	};
}

test("the first round is one user message plus one assistant reply", () => {
	const round = extension.firstRound([
		user("first"),
		assistant("reply one"),
		user("second"),
		assistant("reply two"),
	]);
	assert.deepEqual(round, { user: "first", assistant: "reply one" });
});

test("an empty session has an empty first round", () => {
	assert.deepEqual(extension.firstRound([]), { user: "", assistant: "" });
});

test("the prompt carries the language rule and the first round only", () => {
	const round = { user: "fix login", assistant: "done" };
	const prompt = extension.titlePrompt(round, "/home/andy/proj");
	assert.match(prompt, /3-8 words/);
	assert.match(prompt, /language the user writes in/);
	assert.match(prompt, /Working directory: \/home\/andy\/proj/);
	assert.ok(prompt.includes("fix login"));
	assert.ok(!prompt.includes("second"));
});

test("a title is cleaned, and a non-title is rejected", () => {
	assert.equal(extension.cleanTitle("Fix login redirect loop"), "Fix login redirect loop");
	assert.equal(extension.cleanTitle('Title: "Fix login redirect loop."'), "Fix login redirect loop");
	assert.equal(extension.cleanTitle("```text\n修复登录跳转\n```"), "修复登录跳转");
	assert.equal(extension.cleanTitle("untitled"), undefined);
	assert.equal(extension.cleanTitle(""), undefined);
	assert.equal(extension.cleanTitle("x".repeat(61)), undefined);
});

test("after the first turn the session is named, cheaply", async () => {
	const run = harness();
	await run.fire("session_start");
	await run.fire("agent_settled");

	assert.equal(run.calls.length, 1, "one model call");
	assert.equal(run.name(), "Fix login redirect loop");
	const { options, context } = run.calls[0];
	// 关思考，而不是 low：推理模型会把整个输出预算用在 thinking 上，然后给空文本。
	assert.equal(options.reasoning, "off");
	// 标题不该进入主对话的 prompt cache，也不该按 high 思考。
	assert.equal(options.cacheRetention, "none");
	assert.ok(options.maxTokens <= 32);
	assert.equal(context.messages.length, 1);
	// 名字本身就是状态；自动命名不写额外标记，resume 时看 session_info 就够。
	assert.equal(run.entries.length, 0);
});

test("a second settle does not call the model again", async () => {
	const run = harness();
	await run.fire("session_start");
	await run.fire("agent_settled");
	await run.fire("agent_settled");
	assert.equal(run.calls.length, 1);
});

test("a manual name wins and stops auto-naming", async () => {
	const run = harness();
	await run.fire("session_start");
	run.pi.setSessionName("my own name");
	await run.fire("agent_settled");
	assert.equal(run.calls.length, 0);
	assert.equal(run.name(), "my own name");
	assert.deepEqual(run.entries.at(-1)?.data, { manual: true });
});

test("a cleared name stays cleared", async () => {
	const run = harness();
	await run.fire("session_start");
	run.pi.setSessionName("");
	await run.fire("agent_settled");
	assert.equal(run.calls.length, 0);
	assert.equal(run.name(), undefined);
});

test("the state is restored on resume, so a manual name is never overwritten", async () => {
	const run = harness();
	run.entries.push({ type: "custom", customType: "session-title", data: { manual: true } });
	await run.fire("session_start");
	await run.fire("agent_settled");
	assert.equal(run.calls.length, 0);
});

test("print mode, subagents and a missing model are skipped", async () => {
	const headless = harness({ ui: false });
	await headless.fire("session_start");
	await headless.fire("agent_settled");
	assert.equal(headless.calls.length, 0);

	const unauthenticated = harness({ credentials: false });
	await unauthenticated.fire("session_start");
	await unauthenticated.fire("agent_settled");
	assert.equal(unauthenticated.calls.length, 0);
});

test("a model failure leaves the session unnamed and is retried on the next turn", async () => {
	const run = harness();
	run.ctx.modelRegistry.streamSimple = () => {
		run.calls.push({});
		throw new Error("provider down");
	};
	await run.fire("session_start");
	await run.fire("agent_settled");
	await run.fire("agent_settled");
	await run.fire("agent_settled");
	assert.equal(run.calls.length, 2, "two attempts, then it stops");
	assert.equal(run.name(), undefined);
});

test("PI_SESSION_TITLE=0 disables the whole thing", async () => {
	const run = harness();
	process.env.PI_SESSION_TITLE = "0";
	try {
		await run.fire("session_start");
		await run.fire("agent_settled");
	} finally {
		delete process.env.PI_SESSION_TITLE;
	}
	assert.equal(run.calls.length, 0);
});

test("/title shows, sets, clears, and can regenerate", async () => {
	const run = harness();
	await run.fire("session_start");
	const title = run.command("title");
	assert.ok(title, "the command is registered");

	await title.handler("", run.ctx);
	assert.match(run.notes.at(-1), /no title/i);

	await title.handler("my own name", run.ctx);
	assert.equal(run.name(), "my own name");
	assert.deepEqual(run.entries.at(-1)?.data, { manual: true });

	await title.handler("clear", run.ctx);
	assert.equal(run.name(), undefined);
	assert.equal(run.calls.length, 0, "clearing does not call the model");

	await title.handler("auto", run.ctx);
	assert.equal(run.name(), "Fix login redirect loop");
	assert.equal(run.calls.length, 1);
});
