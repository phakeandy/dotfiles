/**
 * paste-image — 把 prompt 文本里的图片引用换成真正的 image block。
 *
 * 为什么要这么绕：Ctrl-G 打开的外部编辑器是一次**纯文本往返**
 * （pi 只 writeFileSync/readFileSync 那个 prompt.md），编辑器里没法塞 image content
 * block；只有 alt-v 走的 app.clipboard.pasteImage 才能把位图直接挂到消息上。
 * 所以在编辑器里贴图时，nvim 侧（img-clip.nvim，见
 * dotfiles/nvim/.config/nvim/lua/plugins/img-clip.lua）只往文本里写一个路径：
 *
 *     ![截图](/tmp/pi-paste/20261102-101010-a1b2.png)
 *
 * 这里在 input 事件里把这种引用捞出来读成 base64，换成
 * `{ type: "image", data, mimeType }`，模型看到的效果和 alt-v 一样。
 *
 * 顺带的好处：没有这个扩展也不会坏。路径留在 prompt 里，agent 会用 read 工具去
 * 看（read 支持图片，返回的就是 image block），只是多一次工具调用。
 *
 * input 事件在 skill/template 展开之前触发，transform 会把 text/images 一起换掉；
 * 注意 runner 的合并逻辑是 `images = result.images ?? currentImages`（整体替换，
 * 不是追加），所以这里必须把 event.images 原样带上，否则 alt-v 贴的图会被吞掉。
 */

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, extname, isAbsolute, resolve } from "node:path";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** pi 支持的图片类型（见 dist 里的 SUPPORTED_IMAGE_MIME_TYPES）。 */
const MIME_BY_EXT: Record<string, string> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
};

/** 单张上限。更大的图 base64 之后会明显拖慢请求；pi 侧还会再压到 2000x2000。 */
const MAX_BYTES = 20 * 1024 * 1024;

/** `![alt](path)` / `![alt](path "title")` / `![alt](<path>)`。 */
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g;

/**
 * 裸路径：`@/abs/x.png`、`~/tmp/x.png`、`./x.png`、`/abs/x.png`。
 * 用 (^|\s) 保证只吃完整 token，避免从 `foo/bar.png` 中间截一段出来；
 * 结尾的 lookahead 允许路径后面紧跟标点或右括号。
 */
const BARE_PATH = /(^|[\s(])(@?)([~.]{0,2}\/[^\s()<>"'`]*\.(?:png|jpe?g|webp|gif))(?=$|[\s),.;:!?])/gi;

interface LoadedImage {
	name: string;
	image: ImageContent;
}

/** 路径展开成绝对路径：`~` 归 home，其余相对路径按 pi 的 cwd 解析。 */
function expandPath(raw: string, cwd: string): string {
	let path = raw;
	if (path.startsWith("~")) path = homedir() + path.slice(1);
	return isAbsolute(path) ? path : resolve(cwd, path);
}

/** 读一个文件成 image block；不是图片、不存在、太大都返回 null（调用方保持原文）。 */
function loadImage(raw: string, cwd: string): LoadedImage | null {
	const full = expandPath(raw, cwd);
	const mimeType = MIME_BY_EXT[extname(full).toLowerCase()];
	if (!mimeType) return null;
	try {
		const stat = statSync(full);
		if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BYTES) return null;
		return {
			name: basename(full),
			image: { type: "image", data: readFileSync(full).toString("base64"), mimeType },
		};
	} catch {
		// 路径写错/没权限：什么都不做，让原文照常发出去。
		return null;
	}
}

export default function (pi: ExtensionAPI) {
	pi.on("input", async (event, ctx) => {
		// 扩展自己发出去的消息不要再过一遍，否则 sendUserMessage 会反复自噬。
		if (event.source === "extension") return { action: "continue" };

		const text = event.text ?? "";
		if (!text) return { action: "continue" };

		const loaded: LoadedImage[] = [];
		let out = text;

		// 先处理 markdown 语法：替换成 alt 文本（没有 alt 就用文件名）。
		out = out.replace(MARKDOWN_IMAGE, (whole: string, alt: string, rawPath: string) => {
			const file = loadImage(rawPath, ctx.cwd);
			if (!file) return whole;
			loaded.push(file);
			return `[${alt.trim() || `image: ${file.name}`}]`;
		});

		// 再处理裸路径。上一步已经替换掉的不会带图片扩展名，不会重复命中。
		out = out.replace(BARE_PATH, (whole: string, lead: string, _at: string, rawPath: string) => {
			const file = loadImage(rawPath, ctx.cwd);
			if (!file) return whole;
			loaded.push(file);
			return `${lead}[image: ${file.name}]`;
		});

		if (loaded.length === 0) return { action: "continue" };

		// 带上已有图片：runner 是整体替换语义，漏掉就等于把 alt-v 贴的图删了。
		const images: ImageContent[] = [...(event.images ?? []), ...loaded.map((item) => item.image)];
		if (ctx.hasUI) {
			ctx.ui.notify(`已附加 ${loaded.length} 张图片`, "info");
		}
		return { action: "transform", text: out, images };
	});
}
