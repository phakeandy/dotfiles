import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

/**
 * input 事件的 transform 逻辑：文本里的图片引用 → image block。
 * 扩展只 import 类型（运行时被剥掉），所以不需要像 quiet-tools 那样搭 node_modules 作用域。
 */
const extension = resolve(import.meta.dirname, "../extensions/paste-image.ts");
const { default: register } = await import(pathToFileURL(extension).href);

let handler;
register({ on: (name, fn) => { if (name === "input") handler = fn; } });

// 1x1 红点 png，够用来验证 base64 是不是原样带上了。
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

const dir = mkdtempSync(join(tmpdir(), "paste-image-test-"));
const imagePath = join(dir, "shot.png");
writeFileSync(imagePath, PNG);
writeFileSync(join(dir, "notes.md"), "not an image");

const notifications = [];
const ctx = {
  cwd: dir,
  hasUI: true,
  ui: { notify: (message) => notifications.push(message) },
};

const send = (text, images, source = "interactive") =>
  handler({ type: "input", text, images, source }, ctx);

test.after(() => rmSync(dir, { recursive: true, force: true }));

test("markdown 引用变成 image block，路径换成 alt 文本", async () => {
  const result = await send(`看看这个 ![截图](${imagePath}) 哪里不对`);
  assert.equal(result.action, "transform");
  assert.equal(result.text, "看看这个 [截图] 哪里不对");
  assert.equal(result.images.length, 1);
  assert.equal(result.images[0].mimeType, "image/png");
  assert.equal(result.images[0].data, PNG.toString("base64"));
  assert.equal(notifications.at(-1), "已附加 1 张图片");
});

test("没有 alt 时用文件名兜底", async () => {
  const result = await send(`![](${imagePath})`);
  assert.equal(result.text, "[image: shot.png]");
});

test("已有的图片（alt-v 贴的）必须原样保留", async () => {
  const existing = { type: "image", data: "EXISTING", mimeType: "image/jpeg" };
  const result = await send(`![x](${imagePath})`, [existing]);
  assert.deepEqual(result.images[0], existing);
  assert.equal(result.images.length, 2);
});

test("裸路径、~/ 展开、@ 前缀都认", async () => {
  const relative = await send("解释 shot.png 旁边的 ./shot.png");
  assert.equal(relative.action, "transform");
  assert.match(relative.text, /\[image: shot\.png\]/);

  const at = await send(`@${imagePath}`);
  assert.equal(at.action, "transform");
  assert.equal(at.text, "[image: shot.png]");
});

test("文件不存在 / 不是图片 / 普通文本：原样放行", async () => {
  assert.equal((await send("![x](/nope/missing.png)")).action, "continue");
  assert.equal((await send(`![x](${join(dir, "notes.md")})`)).action, "continue");
  assert.equal((await send("帮我改一下这个函数")).action, "continue");
});

test("扩展自己发的消息不再处理，避免自噬", async () => {
  const result = await send(`![x](${imagePath})`, undefined, "extension");
  assert.equal(result.action, "continue");
});
