import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CliUsageError, parseCliArgs } from "../src/cli/args.js";
import {
	loadProjectConfig,
	scanWorkspaceFiles,
} from "../src/cli/fs-scanner.js";
import { runCli } from "../src/cli/run.js";
import { FAKE_STRIPE_KEY } from "./test-secrets.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtp-cli-test-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir !== undefined) {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	}
});

describe("CLI argument parser", () => {
	it("parses commands and all supported flags cleanly", () => {
		const defaults = parseCliArgs([]);
		expect(defaults.command).toBe("audit");
		expect(defaults.format).toBe("text");
		expect(defaults.failOn).toBe("critical");

		const complex = parseCliArgs([
			"diff",
			"--staged",
			"--base=main",
			"-f",
			"json",
			"--fail-on=high",
			"--min-severity",
			"medium",
			"--disable",
			"empty-catch-block,VTP-OPS-004",
			"--include-tests",
			"--no-project-checks",
			"-o",
			"OUT.md",
			"src/api.ts",
		]);
		expect(complex.command).toBe("diff");
		expect(complex.staged).toBe(true);
		expect(complex.base).toBe("main");
		expect(complex.format).toBe("json");
		expect(complex.failOn).toBe("high");
		expect(complex.minSeverity).toBe("medium");
		expect(complex.disabledChecks).toEqual([
			"empty-catch-block",
			"VTP-OPS-004",
		]);
		expect(complex.includeTests).toBe(true);
		expect(complex.noProjectChecks).toBe(true);
		expect(complex.output).toBe("OUT.md");
		expect(complex.paths).toEqual(["src/api.ts"]);

		expect(parseCliArgs(["-h"]).command).toBe("help");
		expect(parseCliArgs(["--version"]).command).toBe("version");
	});

	it("throws CliUsageError on invalid or missing flag values", () => {
		expect(() => parseCliArgs(["--format"])).toThrow(CliUsageError);
		expect(() => parseCliArgs(["--format="])).toThrow(CliUsageError);
		expect(() => parseCliArgs(["--format", "xml"])).toThrow(CliUsageError);
		expect(() => parseCliArgs(["--fail-on", "extreme"])).toThrow(CliUsageError);
		expect(() => parseCliArgs(["--min-severity", "urgent"])).toThrow(
			CliUsageError,
		);
		expect(() => parseCliArgs(["--wat"])).toThrow(CliUsageError);
	});
});

describe("workspace scanner, config loading & CLI runner", () => {
	it("respects .gitignore, .vibetoprodignore, .vibetoprod.json, and default ignored dirs", () => {
		const dir = makeTempDir();
		fs.mkdirSync(path.join(dir, "src"), { recursive: true });
		fs.mkdirSync(path.join(dir, "ignored-dir"), { recursive: true });
		fs.mkdirSync(path.join(dir, "node_modules/pkg"), { recursive: true });

		fs.writeFileSync(
			path.join(dir, ".gitignore"),
			"ignored-dir/\nsecret.generated.ts\n",
		);
		fs.writeFileSync(
			path.join(dir, ".vibetoprodignore"),
			"# comment\nskip-me.ts\n",
		);
		fs.writeFileSync(
			path.join(dir, ".vibetoprod.json"),
			JSON.stringify({
				disabledChecks: ["empty-catch-block"],
				minSeverity: "high",
				ignore: ["extra-ignored.ts"],
			}),
		);
		fs.writeFileSync(path.join(dir, "src/app.ts"), "export const ok = 1;\n");
		fs.writeFileSync(path.join(dir, "src/skip-me.ts"), "eval(x);\n");
		fs.writeFileSync(path.join(dir, "src/extra-ignored.ts"), "eval(x);\n");
		fs.writeFileSync(path.join(dir, "src/secret.generated.ts"), "eval(x);\n");
		fs.writeFileSync(path.join(dir, "ignored-dir/bad.ts"), "eval(x);\n");
		fs.writeFileSync(path.join(dir, "node_modules/pkg/bad.ts"), "eval(x);\n");
		fs.writeFileSync(path.join(dir, "src/binary.ts"), "abc\0def");

		const config = loadProjectConfig(dir);
		expect(config.disabledChecks).toEqual(["empty-catch-block"]);
		expect(config.minSeverity).toBe("high");

		const files = scanWorkspaceFiles(dir, [], config);
		const paths = files.map((f) => f.path);
		expect(paths).toContain("src/app.ts");
		expect(paths).toContain(".gitignore");
		expect(paths).not.toContain("src/skip-me.ts");
		expect(paths).not.toContain("src/extra-ignored.ts");
		expect(paths).not.toContain("ignored-dir/bad.ts");
		expect(paths).not.toContain("node_modules/pkg/bad.ts");
		expect(paths).not.toContain("src/binary.ts");
	});

	it("handles malformed .vibetoprod.json safely without crashing", () => {
		const dir = makeTempDir();
		fs.writeFileSync(path.join(dir, ".vibetoprod.json"), "{ invalid json");
		expect(loadProjectConfig(dir)).toEqual({});

		fs.writeFileSync(path.join(dir, ".vibetoprod.json"), "null");
		expect(loadProjectConfig(dir)).toEqual({});
	});

	it("runs audit, checklist, help, version, and exit codes end-to-end", () => {
		const dir = makeTempDir();
		fs.mkdirSync(path.join(dir, "src"), { recursive: true });
		fs.writeFileSync(
			path.join(dir, "src/leaky.ts"),
			`const key = "${FAKE_STRIPE_KEY}";\n`,
		);

		const out: string[] = [];
		const err: string[] = [];
		const io = {
			cwd: dir,
			stdout: (s: string) => out.push(s),
			stderr: (s: string) => err.push(s),
		};

		expect(runCli(["--help"], io)).toBe(0);
		expect(out.at(-1)).toContain("Usage:");

		expect(runCli(["--version"], io)).toBe(0);
		expect(out.at(-1)).toContain("vibe-to-prod v");

		expect(runCli(["--unknown"], io)).toBe(2);
		expect(err.at(-1)).toContain("Unknown flag");

		expect(runCli(["audit", "src/leaky.ts", "--format", "json"], io)).toBe(1);
		const parsed = JSON.parse(out.at(-1) ?? "{}");
		expect(parsed.summary.critical).toBe(1);

		expect(runCli(["audit", "src/leaky.ts", "--fail-on", "none"], io)).toBe(0);

		expect(
			runCli(
				[
					"checklist",
					"src/leaky.ts",
					"-o",
					"CUSTOM_CHECKLIST.md",
					"--fail-on",
					"none",
				],
				io,
			),
		).toBe(0);
		const checklistContent = fs.readFileSync(
			path.join(dir, "CUSTOM_CHECKLIST.md"),
			"utf8",
		);
		expect(checklistContent).toContain(
			"# VibeToProd Production Readiness Checklist",
		);
		expect(checklistContent).toContain("VTP-SEC-001");
	});
});
