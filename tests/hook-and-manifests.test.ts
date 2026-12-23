import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractHookPayload, processHookInput } from "../src/cli/hook.js";
import { runCli } from "../src/cli/run.js";
import { CORE_VERSION } from "../src/core/engine.js";
import { VERSION } from "../src/index.js";
import { FAKE_STRIPE_KEY } from "./test-secrets.js";

const tempDirs: string[] = [];

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir !== undefined) {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	}
});

describe("PostToolUse hook contract", () => {
	it("extracts Antigravity and Claude Code tool payloads safely", () => {
		expect(extractHookPayload("")).toEqual({});
		expect(extractHookPayload("not-json")).toEqual({});
		expect(extractHookPayload("null")).toEqual({});

		const agy = extractHookPayload(
			JSON.stringify({
				toolCall: {
					name: "write_file",
					args: { Path: "src/a.ts", Content: "const x = 1;" },
				},
			}),
		);
		expect(agy).toEqual({ filePath: "src/a.ts", content: "const x = 1;" });

		const claude = extractHookPayload(
			JSON.stringify({
				tool_input: { file_path: "src/b.py", content: "x = 1" },
			}),
		);
		expect(claude).toEqual({ filePath: "src/b.py", content: "x = 1" });
	});

	it("returns non-blocking systemMessage only on CRITICAL findings and stays silent otherwise", () => {
		expect(processHookInput("")).toEqual({ continue: true });
		expect(
			processHookInput(
				JSON.stringify({
					tool_input: { file_path: "logo.png", content: "abc" },
				}),
			),
		).toEqual({ continue: true });

		const highOnly = processHookInput(
			JSON.stringify({
				tool_input: { file_path: "src/a.ts", content: "try { a(); } catch {}" },
			}),
		);
		expect(highOnly).toEqual({ continue: true });

		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtp-hook-test-"));
		tempDirs.push(dir);
		const filePath = path.join(dir, "server.ts");
		fs.writeFileSync(filePath, `const k = "${FAKE_STRIPE_KEY}";\n`);

		const critical = processHookInput(
			JSON.stringify({
				toolCall: { name: "write_file", args: { Path: filePath } },
			}),
			dir,
		);
		expect(critical.continue).toBe(true);
		expect(critical.systemMessage).toContain("VTP-SEC-001");
		expect(critical.systemMessage).not.toContain("OpQrStUvWxYz");

		const out: string[] = [];
		const code = runCli(["hook"], {
			cwd: dir,
			stdin: JSON.stringify({
				toolCall: { name: "write_file", args: { Path: filePath } },
			}),
			stdout: (s) => out.push(s),
		});
		expect(code).toBe(0);
		expect(JSON.parse(out[0] ?? "{}").continue).toBe(true);
	});
});

describe("multi-platform storefront & version sync contract", () => {
	it("keeps all 6 platform manifests and TS constants synced with package.json", () => {
		const root = process.cwd();
		const pkg = JSON.parse(
			fs.readFileSync(path.join(root, "package.json"), "utf8"),
		);
		const expected = pkg.version as string;

		expect(VERSION).toBe(expected);
		expect(CORE_VERSION).toBe(expected);

		const singleVersionManifests = [
			".antigravity-plugin/plugin.json",
			".claude-plugin/plugin.json",
			".cursor-plugin/plugin.json",
			".codex-plugin/plugin.json",
			"gemini-extension.json",
		];

		for (const rel of singleVersionManifests) {
			const data = JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
			expect(data.version, `${rel} version mismatch`).toBe(expected);
		}

		const marketplace = JSON.parse(
			fs.readFileSync(
				path.join(root, ".claude-plugin/marketplace.json"),
				"utf8",
			),
		);
		expect(marketplace.metadata.version).toBe(expected);
		expect(marketplace.plugins[0].version).toBe(expected);
	});

	it("enforces Antigravity strict storefront invariants (no root plugin.json or AGENTS.md)", () => {
		const root = process.cwd();
		expect(fs.existsSync(path.join(root, "plugin.json"))).toBe(false);
		expect(fs.existsSync(path.join(root, "AGENTS.md"))).toBe(false);
		expect(fs.existsSync(path.join(root, "assets/logo.svg"))).toBe(true);
		expect(fs.existsSync(path.join(root, "hooks.json"))).toBe(true);
		expect(fs.existsSync(path.join(root, "scripts/vibetoprod-hook"))).toBe(
			true,
		);

		const rule = fs.readFileSync(
			path.join(root, "rules/vibetoprod.md"),
			"utf8",
		);
		expect(rule).toContain("trigger: always_on");

		const skill = fs.readFileSync(
			path.join(root, "skills/vibetoprod/SKILL.md"),
			"utf8",
		);
		expect(skill).toContain("name: vibetoprod");
	});
});
