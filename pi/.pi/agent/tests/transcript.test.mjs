import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

/**
 * 加载真实扩展（用已安装的 pi 提供的包），然后直接调用渲染函数。
 * pi 的扩展加载器会给扩展注入 @earendil-works/pi-tui 的别名，
 * 这里用 node_modules 软链模拟同样的解析环境。
 */
const cli = realpathSync(execFileSync("which", ["pi"], { encoding: "utf8" }).trim());
const packageDir = dirname(dirname(dirname(cli)));
const extension = resolve(import.meta.dirname, "../extensions/transcript.ts");
const piTui = join(packageDir, "node_modules", "@earendil-works", "pi-tui");

const temp = mkdtempSync(join(tmpdir(), "transcript-test-"));
let transcript;
try {
  const scope = join(temp, "node_modules", "@earendil-works");
  mkdirSync(scope, { recursive: true });
  symlinkSync(packageDir, join(scope, "pi-coding-agent"));
  symlinkSync(piTui, join(scope, "pi-tui"));
  const copy = join(temp, "transcript.ts");
  copyFileSync(extension, copy);
  transcript = await import(pathToFileURL(copy).href);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

const at = (hhmmss) => new Date(`2026-01-02T${hhmmss}`).getTime();

const user = (text) => ({ type: "message", message: { role: "user", content: text, timestamp: at("09:00:00") } });
const assistant = (content) => ({ type: "message", message: { role: "assistant", content, timestamp: at("09:00:05") } });
const toolResult = (text, { error = false, toolName = "bash" } = {}) => ({
  type: "message",
  message: { role: "toolResult", toolName, content: [{ type: "text", text }], isError: error, timestamp: at("09:00:06") },
});

const branch = [
  user("帮我看看这个文件"),
  assistant([
    { type: "text", text: "## 模型的标题\n\n正文一段" },
    { type: "thinking", thinking: "先读文件" },
    { type: "toolCall", name: "read", arguments: { path: "a.md" } },
    { type: "toolCall", name: "read", arguments: { path: "b.md" } },
    { type: "toolCall", name: "bash", arguments: { command: "ls -la" } },
  ]),
  toolResult("a.md 的内容"),
  assistant([{ type: "text", text: "读完了" }]),
  toolResult("bash 炸了", { error: true }),
  { type: "model_change", provider: "keylights", modelId: "code" },
  user("再来一次"),
  assistant([{ type: "text", text: "好的" }]),
];

const render = (detail) =>
  transcript.renderTranscript({ entries: branch, header: { id: "s1", cwd: "/tmp", timestamp: at("08:59:00") }, detail });

test("compact：所有工具调用收进一个折叠块，正文里看不见它们", () => {
  const md = render("compact");
  assert.match(md, /^\{\{\{ tools 3 · read ×2, bash · 09:00:05$/m);
  assert.match(md, /^09:00:05 a\.md$/m);
  assert.match(md, /^09:00:05 ls -la$/m);
  assert.equal(md.match(/^\{\{\{ /gm).length, 1, "一次工具活动一个折叠块");
  assert.ok(!md.includes("a.md 的内容"), "工具结果应该被丢掉");
  assert.ok(!md.includes("先读文件"), "thinking 应该被丢掉");
});

test("折叠块收在 turn 末尾，正文不被折进去", () => {
  const md = render("compact");
  const fold = md.indexOf("{{{ tools");
  const close = md.indexOf("\n}}}", fold);
  assert.ok(fold < close);
  assert.ok(fold > md.indexOf("读完了"), "turn 里所有工具活动汇总在正文之后");
  assert.ok(close < md.indexOf("</turn1>"), "折叠块在 turn 里面闭合");
});

test("失败的工具结果留在正文里，不被折进工具块", () => {
  const md = render("compact");
  const error = md.indexOf('<tool-error name="bash">');
  assert.ok(error > md.indexOf("{{{ tools"), "工具块先落盘，错误再出现");
  assert.ok(error > md.indexOf("\n}}}" + ""));
  assert.match(md, /<tool-error name="bash">\nbash 炸了\n<\/tool-error>/);
});

test("compact：模型自己的 Markdown 标题原样保留，是文档里唯一的 #", () => {
  const headings = render("compact")
    .split("\n")
    .filter((row) => row.startsWith("#"));
  assert.deepEqual(headings, ["## 模型的标题"]);
});

test("骨架用标签：turn1 这种直写编号，成对出现", () => {
  const md = render("compact");
  assert.match(md, /^<turn1 ts="09:00:00">$/m);
  assert.match(md, /^<\/turn1>$/m);
  assert.match(md, /^<turn1 ts="09:00:00">\n<user>$/m, "turn 标签紧贴第一块");
  assert.match(md, /^<\/turn1>$/m);
  assert.equal(md.match(/<turn\d+/g).length, 2);
  assert.equal(md.match(/<\/turn\d+>/g).length, 2);
});

test("标签紧贴内容，块与块之间一个空行", () => {
  const md = render("compact");
  assert.match(md, /<user>\n帮我看看这个文件\n<\/user>/, "开头结尾不留空行");
  assert.match(md, /<assistant>\n## 模型的标题\n\n正文一段\n<\/assistant>/, "段内空行保留");
  assert.match(md, /<\/assistant>\n\n<assistant>\n读完了\n<\/assistant>/, "两个块之间一个空行");
  assert.ok(!/<(user|assistant|thinking|tool-error)>\n\n/.test(md), "标签后面不该跟空行");
  assert.ok(!/\n\n<\/(user|assistant|thinking|tool-error)>/.test(md), "标签前面不该跟空行");
  assert.ok(!/\n\n\n/.test(md), "不该出现连续空行");
  assert.ok(!/\n\n<\/turn\d+>/.test(md), "turn 闭合标签前不留空行");
});

test("full：展开工具参数和原始输出，thinking 也在", () => {
  const md = render("full");
  assert.match(md, /^\{\{\{ tools 3 · read ×2, bash · 09:00:05$/m);
  assert.match(md, /<tool-call name="read">/);
  assert.match(md, /<tool-result name="bash">/);
  assert.ok(md.includes("a.md 的内容"));
  assert.ok(md.includes("```sh\nls -la\n```"));
  assert.ok(md.includes("先读文件"));
  assert.match(md, /<model provider="keylights" id="code"\/>/);
});

test("detail 和隐去了什么写进 front matter", () => {
  const md = render("compact");
  assert.match(md, /^detail: compact$/m);
  assert.match(md, /^elided: "1 thinking blocks, 1 tool results"$/m);
  assert.match(render("full"), /^detail: full$/m);
});

test("只有 vim 家族才加跳到末行的参数", () => {
  assert.deepEqual(transcript.editorJumpArgs("nvim"), ["+normal G"]);
  assert.deepEqual(transcript.editorJumpArgs("/usr/local/bin/vim -u NONE"), ["+normal G"]);
  assert.deepEqual(transcript.editorJumpArgs("code -w"), []);
  assert.deepEqual(transcript.editorJumpArgs("micro"), []);
});
