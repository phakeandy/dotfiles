/**
 * str_replace_editor — Anthropic / DeepSeek-Harness 风格的"先看再改"文件编辑器
 *
 * 为什么要有它：DeepSeek 系列（DSH minimal preset 就只给 bash + str_replace_editor）
 * 的训练语料里，改文件的手势是 view → str_replace（单处、全文唯一匹配）。
 * pi 的 `edit` 是 `edits[]` 批量流派。给模型一个它训练时见过的 verbatim schema，
 * 就不会退化成 `python3 <<'EOF'` 里自己实现 assert count==1 + replace。
 *
 * 语义与 dsh-tool-str-replace-editor 保持一致（含报错文案），差别只有：
 * - path 允许相对路径（相对 ctx.cwd），兼容以 @ 开头的路径
 * - prepareArguments 会把 null 占位参数、camelCase 别名折叠掉
 *
 * 用法：
 *   pi -e ~/.pi/agent/extensions/str-replace-editor.ts
 *   /sre            # 看状态
 *   /sre on|off     # 开关本工具
 *   /sre solo       # 只留 str_replace_editor，关掉 pi 的 edit/write（做对照实验用）
 *   /sre default    # 恢复 edit/write
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { withFileMutationQueue } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";

const MAX_OUTPUT_CHARS = 16_000;

const TRUNCATED_MESSAGE =
	"<response clipped><NOTE>To save on context only part of this file has been shown to you. " +
	"You should retry this tool after you have searched inside the file with `grep -n` " +
	"in order to find the line numbers of what you are looking for.</NOTE>";

const DESCRIPTION = `Custom editing tool for viewing, creating and editing files
* State is persistent across command calls and discussions with the user
* If \`path\` is a file, \`view\` displays the result of applying \`cat -n\`. If \`path\` is a directory, \`view\` lists non-hidden files and directories up to 2 levels deep
* The \`create\` command cannot be used if the specified \`path\` already exists as a file
* If a \`command\` generates a long output, it will be truncated and marked with \`<response clipped>\`
* A null placeholder for a parameter unused by the selected command is treated as omitted

Notes for using the \`str_replace\` command:
* The \`old_str\` parameter should match EXACTLY one or more consecutive lines from the original file. Be mindful of whitespaces!
* If the \`old_str\` parameter is not unique in the file, the replacement will not be performed. Make sure to include enough context in \`old_str\` to make it unique
* The \`new_str\` parameter should contain the edited lines that should replace the \`old_str\``;

const parameters = Type.Object({
	command: Type.Union(
		[
			Type.Literal("view"),
			Type.Literal("create"),
			Type.Literal("str_replace"),
			Type.Literal("insert"),
		],
		{ description: "The commands to run. Allowed options are: `view`, `create`, `str_replace`, `insert`." },
	),
	path: Type.String({
		description: "Absolute path to file or directory, e.g. `/repo/file.py` or `/repo`. Relative paths resolve against the session cwd.",
	}),
	file_text: Type.Optional(
		Type.String({ description: "Required string parameter of `create` command, with the content of the file to be created." }),
	),
	insert_line: Type.Optional(
		Type.Integer({
			description:
				"Required integer parameter of `insert` command. The `new_str` will be inserted AFTER the line `insert_line` of `path`.",
		}),
	),
	new_str: Type.Optional(
		Type.String({
			description:
				"Optional string parameter of `str_replace` command containing the new string (if omitted, no string will be added). Required string parameter of `insert` command containing the string to insert.",
		}),
	),
	old_str: Type.Optional(
		Type.String({ description: "Required string parameter of `str_replace` command containing the string in `path` to replace." }),
	),
	view_range: Type.Optional(
		Type.Array(Type.Integer(), {
			description:
				"Optional parameter of `view` command when `path` points to a file. If omitted, the full file is shown. If provided, the file will be shown in the indicated line number range, e.g. [11, 12] will show lines 11 and 12. Indexing at 1 to start. Setting `[start_line, -1]` shows all lines from `start_line` to the end of the file.",
		}),
	),
});

type EditorArgs = {
	command: "view" | "create" | "str_replace" | "insert";
	path: string;
	file_text?: string;
	insert_line?: number;
	new_str?: string;
	old_str?: string;
	view_range?: number[];
};

function fail(message: string): never {
	throw new Error(message);
}

function resolvePath(cwd: string, raw: string): string {
	const cleaned = raw.startsWith("@") ? raw.slice(1) : raw;
	if (cleaned.trim().length === 0) fail("path must be a non-empty string");
	return isAbsolute(cleaned) ? cleaned : resolve(cwd, cleaned);
}

function maybeTruncate(content: string): string {
	if (content.length <= MAX_OUTPUT_CHARS) return content;
	return content.slice(0, MAX_OUTPUT_CHARS) + TRUNCATED_MESSAGE;
}

function matchOffsets(content: string, search: string): number[] {
	const offsets: number[] = [];
	let offset = 0;
	for (;;) {
		const match = content.indexOf(search, offset);
		if (match < 0) return offsets;
		offsets.push(match);
		offset = match + search.length;
	}
}

function lineNumbersAt(content: string, offsets: number[]): number[] {
	let line = 1;
	let cursor = 0;
	return offsets.map((offset) => {
		while (cursor < offset) {
			if (content[cursor] === "\n") line += 1;
			cursor += 1;
		}
		return line;
	});
}

function formatFileView(path: string, content: string, viewRange?: number[]): string {
	const allLines = content.split("\n");
	let lines = allLines;
	let initialLine = 1;
	let finalLine: number | undefined;
	let prompt = `Here's the content of ${path} with line numbers (which has a total of ${allLines.length} lines)`;

	if (viewRange !== undefined) {
		const [requestedInitial, requestedFinal] = viewRange;
		if (viewRange.length !== 2 || requestedInitial === undefined || requestedFinal === undefined || !viewRange.every(Number.isInteger))
			fail(`Invalid \`view_range\`: [${viewRange.join(", ")}]. It should be a list of two integers.`);
		initialLine = requestedInitial;
		finalLine = requestedFinal;
		if (initialLine < 1 || initialLine > allLines.length)
			fail(
				`Invalid \`view_range\`: [${viewRange.join(", ")}]. Its first element \`${initialLine}\` should be within the range of lines of the file: [1, ${allLines.length}]`,
			);
		if (finalLine !== -1 && finalLine > allLines.length)
			fail(
				`Invalid \`view_range\`: [${viewRange.join(", ")}]. Its second element \`${finalLine}\` should be smaller than the number of lines in the file: \`${allLines.length}\``,
			);
		if (finalLine !== -1 && finalLine < initialLine)
			fail(
				`Invalid \`view_range\`: [${viewRange.join(", ")}]. Its second element \`${finalLine}\` should be larger or equal than its first \`${initialLine}\``,
			);
		lines = finalLine === -1 ? allLines.slice(initialLine - 1) : allLines.slice(initialLine - 1, finalLine);
		prompt += ` with view_range=[${initialLine}, ${finalLine}]`;
	}

	const numbered = lines.map((line, index) => `${String(initialLine + index).padStart(6, " ")}\t${line}`).join("\n");
	return maybeTruncate(`${prompt}:\n${numbered}\n`);
}

async function listDirectory(path: string): Promise<string> {
	const rows: string[] = [];
	async function visit(dir: string, depth: number): Promise<void> {
		const entries = await readdir(dir, { withFileTypes: true });
		for (const entry of entries) {
			if (entry.name.startsWith(".")) continue;
			if (entry.name === "node_modules" || entry.name === "__pycache__") continue;
			const full = resolve(dir, entry.name);
			const isDir = entry.isDirectory();
			rows.push(`${isDir ? "d" : "f"}\t${full}`);
			// 只跟随真实目录，不跟随符号链接，避免环
			if (isDir && !entry.isSymbolicLink() && depth < 2) {
				try {
					await visit(full, depth + 1);
				} catch {
					// 无权限的子目录直接跳过
				}
			}
		}
	}
	await visit(path, 1);
	rows.sort();
	const listing = maybeTruncate(rows.join("\n"));
	return `Here're the files and directories up to 2 levels deep in ${path}, excluding hidden items, node_modules, and Python cache directories:\n${listing}\n`;
}

export default function strReplaceEditorExtension(pi: ExtensionAPI) {
	pi.registerTool({
		name: "str_replace_editor",
		label: "Str Replace Editor",
		description: DESCRIPTION,
		promptSnippet: "View, create, and edit files by exact single-occurrence string replacement",
		promptGuidelines: [
			"Use str_replace_editor to change existing files, one place at a time, instead of bash heredocs, `cat >`, `sed -i`, or `python3 <<EOF` scripts that rewrite the file.",
			"If str_replace_editor reports that old_str is not unique, extend old_str with more surrounding context rather than switching tools.",
		],
		parameters,

		prepareArguments(args) {
			const input = { ...((args ?? {}) as Record<string, unknown>) };
			// 空值占位：模型常给未使用的参数传 null
			for (const key of Object.keys(input)) {
				if (input[key] === null) delete input[key];
			}
			// 别名折叠：不同 harness 训练出来的字段名
			const aliases: Record<string, string> = {
				file_path: "path",
				filepath: "path",
				filePath: "path",
				cmd: "command",
				fileText: "file_text",
				insertLine: "insert_line",
				oldString: "old_str",
				oldText: "old_str",
				old_string: "old_str",
				oldTextString: "old_str",
				newString: "new_str",
				newText: "new_str",
				new_string: "new_str",
				viewRange: "view_range",
				range: "view_range",
			};
			for (const [from, to] of Object.entries(aliases)) {
				if (input[to] === undefined && input[from] !== undefined) input[to] = input[from];
				if (from !== to) delete input[from];
			}
			if (typeof input.command === "string") input.command = input.command.toLowerCase().trim();
			if (typeof input.view_range === "string") {
				try {
					input.view_range = JSON.parse(input.view_range);
				} catch {
					// 留给 schema 校验报错
				}
			}
			return input as never;
		},

		async execute(_toolCallId, params: EditorArgs, _signal, _onUpdate, ctx) {
			const absolutePath = resolvePath(ctx.cwd, params.path);

			if (params.command === "view") {
				const info = await stat(absolutePath).catch(() => undefined);
				if (info === undefined) fail(`The path ${absolutePath} does not exist. Please provide a valid path.`);
				if (info.isDirectory()) {
					if (params.view_range !== undefined)
						fail("The `view_range` parameter is not allowed when `path` points to a directory.");
					const listing = await listDirectory(absolutePath);
					return { content: [{ type: "text" as const, text: listing }], details: { path: absolutePath, command: "view" } };
				}
				if (!info.isFile()) fail(`cannot view "${absolutePath}": not a regular file or directory`);
				const content = await readFile(absolutePath, "utf8");
				const text = formatFileView(absolutePath, content, params.view_range);
				return { content: [{ type: "text" as const, text }], details: { path: absolutePath, command: "view" } };
			}

			if (params.command === "create") {
				if (params.file_text === undefined) fail("Parameter `file_text` is required for command: create");
				const info = await stat(absolutePath).catch(() => undefined);
				if (info !== undefined)
					fail(`File already exists at: ${absolutePath}. Cannot overwrite files using command \`create\`.`);
				await withFileMutationQueue(absolutePath, async () => {
					await mkdir(dirname(absolutePath), { recursive: true });
					await writeFile(absolutePath, params.file_text as string, "utf8");
				});
				return {
					content: [{ type: "text" as const, text: `New file created successfully at: ${absolutePath}` }],
					details: { path: absolutePath, command: "create" },
				};
			}

			// 之后两个命令都需要文件已存在
			const info = await stat(absolutePath).catch(() => undefined);
			if (info === undefined) fail(`The path ${absolutePath} does not exist. Please provide a valid path.`);
			if (info.isDirectory())
				fail(`The path ${absolutePath} is a directory and only the \`view\` command can be used on directories`);
			if (!info.isFile()) fail(`cannot edit "${absolutePath}": not a regular file`);

			if (params.command === "str_replace") {
				if (params.old_str === undefined) fail("Parameter `old_str` is required for command: str_replace");
				if (params.old_str.length === 0) fail("Parameter `old_str` is empty for command: str_replace");
				const newValue = params.new_str ?? "";
				const result = await withFileMutationQueue(absolutePath, async () => {
					const before = await readFile(absolutePath, "utf8");
					const offsets = matchOffsets(before, params.old_str as string);
					const offset = offsets[0];
					if (offset === undefined)
						fail(`No replacement was performed, old_str \`${params.old_str}\` did not appear verbatim in ${absolutePath}.`);
					if (offsets.length > 1)
						fail(
							`No replacement was performed. Multiple occurrences of old_str \`${params.old_str}\` in lines [${lineNumbersAt(before, offsets).join(", ")}]. Please ensure it is unique`,
						);
					const after = before.slice(0, offset) + newValue + before.slice(offset + (params.old_str as string).length);
					await writeFile(absolutePath, after, "utf8");
					return { before, after, offset };
				});
				return {
					content: [
						{
							type: "text" as const,
							text: `The file ${absolutePath} has been edited successfully.\n\n${snippetAround(result.after, result.offset)}`,
						},
					],
					details: { path: absolutePath, command: "str_replace" },
				};
			}

			// insert
			if (params.insert_line === undefined) fail("Parameter `insert_line` is required for command: insert");
			if (params.new_str === undefined) fail("Parameter `new_str` is required for command: insert");
			const insertLine = params.insert_line;
			await withFileMutationQueue(absolutePath, async () => {
				const before = await readFile(absolutePath, "utf8");
				const lines = before.split("\n");
				if (!Number.isInteger(insertLine) || insertLine < 0 || insertLine > lines.length)
					fail(
						`Invalid \`insert_line\` parameter: ${insertLine}. It should be within the range of lines of the file: [0, ${lines.length}]`,
					);
				const inserted = (params.new_str as string).split("\n");
				lines.splice(insertLine, 0, ...inserted);
				await writeFile(absolutePath, lines.join("\n"), "utf8");
			});
			return {
				content: [{ type: "text" as const, text: `The file ${absolutePath} has been edited successfully.` }],
				details: { path: absolutePath, command: "insert" },
			};
		},
	});

	// ---- /sre：开关与 solo 模式 -------------------------------------------------
	const notify = (ctx: ExtensionContext, text: string) => ctx.ui.notify(text, "info");
	const isActive = () => pi.getActiveTools().includes("str_replace_editor");

	pi.registerCommand("sre", {
		description: "Toggle str_replace_editor (/sre on|off|solo|default|status)",
		getArgumentCompletions: (prefix: string) =>
			["on", "off", "solo", "default", "status"]
				.filter((v) => v.startsWith(prefix))
				.map((v) => ({ value: v, label: v })),
		handler: async (args, ctx) => {
			const arg = (args ?? "").trim().toLowerCase();
			const registered = new Set(pi.getAllTools().map((t) => t.name));
			const current = new Set(pi.getActiveTools());

			if (arg === "" || arg === "status") {
				const state = isActive() ? "on" : "off";
				const hidden = ["edit", "write"].filter((n) => !current.has(n));
				notify(
					ctx,
					`str_replace_editor: ${state}` +
						(hidden.length ? ` · 已关闭内置工具: ${hidden.join(", ")}` : " · 内置 edit/write 仍在") +
						` · active=${current.size} registered=${registered.size}`,
				);
				return;
			}

			if (arg === "on" || arg === "off") {
				if (arg === "on") current.add("str_replace_editor");
				else current.delete("str_replace_editor");
				pi.setActiveTools([...current]);
				notify(ctx, `str_replace_editor: ${arg}`);
				return;
			}

			if (arg === "solo") {
				current.add("str_replace_editor");
				current.delete("edit");
				current.delete("write");
				pi.setActiveTools([...current]);
				notify(ctx, "str_replace_editor 独占编辑：已关闭内置 edit / write");
				return;
			}

			if (arg === "default") {
				current.add("edit");
				current.add("write");
				pi.setActiveTools([...current]);
				notify(ctx, "已恢复内置 edit / write");
				return;
			}

			notify(ctx, `未知参数: ${arg}（可用 on|off|solo|default|status）`);
		},
	});
}

/** 编辑点前后各 3 行的 cat -n 片段，给模型确认改动落点 */
function snippetAround(content: string, offset: number): string {
	const lines = content.split("\n");
	const upto = content.slice(0, offset);
	const lineNo = upto.split("\n").length;
	const start = Math.max(1, lineNo - 3);
	const end = Math.min(lines.length, lineNo + 3);
	const rows = lines.slice(start - 1, end).map((line, i) => `${String(start + i).padStart(6, " ")}\t${line}`);
	return `Here's the result of running \`cat -n\` on a snippet of the edited file:\n${rows.join("\n")}`;
}
