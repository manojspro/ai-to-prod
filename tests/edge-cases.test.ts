import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	loadProjectConfig,
	scanWorkspaceFiles,
} from "../src/cli/fs-scanner.js";
import { runCli } from "../src/cli/run.js";
import { auditCode, auditFiles, maskSource } from "../src/index.js";
import { FAKE_GEMINI_KEY, FAKE_STRIPE_KEY } from "./test-secrets.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atp-edge-test-"));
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

describe("maskSource & parser edge cases", () => {
	it("handles escaped quotes, regex character classes, unterminated strings, and block comments in TS/JS", () => {
		const tsSample = [
			'const escaped = "hello \\"eval()\\" world";',
			"const re = /[a-z\\/\"'`]+/g;",
			"const div = a / b / c;",
			'const broken = "unclosed string',
			"const ok = 42;",
		].join("\n");

		const masked = maskSource(tsSample, "typescript");
		expect(masked.codeMasked).not.toContain("eval()");
		expect(masked.commentMasked).toContain("hello");
		expect(masked.codeMasked.split("\n")).toHaveLength(
			tsSample.split("\n").length,
		);

		const csMasked = maskSource(
			'var a = "escaped \\"quote\\"";\n/* multi\nline */\nvar b = 10 / 2;',
			"csharp",
		);
		expect(csMasked.codeMasked).not.toContain("quote");
		expect(csMasked.commentMasked).not.toContain("multi");
	});

	it("handles Python triple single-quoted docstrings, assigned multiline strings, and escaped quotes", () => {
		const pySample = [
			"'''",
			"Docstring mentioning verify=False and eval(x)",
			"'''",
			'msg = "escaped \\"verify=False\\""',
			'assigned = """keep assigned string"""',
			"broken = 'unclosed line",
			"x = 1",
		].join("\n");

		const masked = maskSource(pySample, "python");
		expect(masked.commentMasked).not.toContain("Docstring mentioning");
		expect(masked.commentMasked).toContain("keep assigned string");
		expect(masked.commentMasked).toContain("escaped");
		expect(masked.codeMasked).not.toContain("keep assigned string");
		expect(masked.codeMasked).not.toContain("verify=False");

		const unknownMasked = maskSource("plain text", "unknown");
		expect(unknownMasked.codeMasked).toBe("plain text");
	});

	it("truncates snippets over 140 characters cleanly and handles frontend-only / backend-only error boundary messages", () => {
		const longComment = `// ${"x".repeat(160)}`;
		const longLine = `${'const pad = "a"; '.repeat(8)}const k = "${FAKE_STRIPE_KEY}"; ${longComment}`;
		const longReport = auditCode(longLine, "src/long.ts", {
			includeProjectChecks: false,
		});
		expect(longReport.findings).toHaveLength(1);
		expect(longReport.findings[0]?.snippet.endsWith("...")).toBe(true);
		expect(longReport.findings[0]?.snippet.length).toBeLessThanOrEqual(140);

		const frontendOnly = auditCode(
			"import React from 'react'; export const View = () => <div>Hi</div>;",
			"src/View.tsx",
		);
		const feBoundary = frontendOnly.findings.find(
			(f) => f.checkId === "missing-error-boundary",
		);
		expect(feBoundary?.title).toContain("React/Next.js Error Boundary");

		const backendOnly = auditCode(
			"import express from 'express'; const app = express(); app.get('/x', (req, res) => res.send('ok'));",
			"src/api.ts",
		);
		const beBoundary = backendOnly.findings.find(
			(f) => f.checkId === "missing-error-boundary",
		);
		expect(beBoundary?.title).toContain("global backend exception handler");

		const dupSecretsSameLine = auditCode(
			`const pair = ["${FAKE_STRIPE_KEY}", "${FAKE_GEMINI_KEY}"];`,
			"src/pair.ts",
			{ includeProjectChecks: false },
		);
		expect(dupSecretsSameLine.findings).toHaveLength(1);

		const sameLineCors = auditCode(
			'res.setHeader("Access-Control-Allow-Origin", "*"); const o = { origin: "*" };',
			"src/cors-dup.ts",
			{ includeProjectChecks: false },
		);
		expect(sameLineCors.findings).toHaveLength(1);

		const envGuardOnSecretLine = auditFiles([
			{
				path: "src/env-fallback.ts",
				content: `const k = process.env.KEY || "${FAKE_STRIPE_KEY}";`,
			},
		]);
		expect(envGuardOnSecretLine.findings).toHaveLength(0);
	});
});

describe("scanner & CLI branch coverage", () => {
	it("supports negated ignore patterns, leading slashes, explicit file targets, and missing paths", () => {
		const dir = makeTempDir();
		fs.mkdirSync(path.join(dir, "src/sub"), { recursive: true });
		fs.writeFileSync(
			path.join(dir, ".gitignore"),
			"/root-only.ts\n*.gen.ts\n!keep.gen.ts\n",
		);
		fs.writeFileSync(
			path.join(dir, ".ai-to-prod.json"),
			JSON.stringify({
				ignoreTestFiles: false,
				includeProjectChecks: false,
				minSeverity: "invalid-ignored",
			}),
		);
		fs.writeFileSync(path.join(dir, "root-only.ts"), "export const a = 1;\n");
		fs.writeFileSync(
			path.join(dir, "src/drop.gen.ts"),
			"export const b = 2;\n",
		);
		fs.writeFileSync(
			path.join(dir, "src/keep.gen.ts"),
			"export const c = 3;\n",
		);
		fs.writeFileSync(
			path.join(dir, "src/sub/deep.ts"),
			"export const d = 4;\n",
		);

		const cfg = loadProjectConfig(dir);
		expect(cfg.ignoreTestFiles).toBe(false);
		expect(cfg.includeProjectChecks).toBe(false);
		expect(cfg.minSeverity).toBeUndefined();

		const scanned = scanWorkspaceFiles(dir, ["."], cfg);
		const paths = scanned.map((f) => f.path);
		expect(paths).not.toContain("root-only.ts");
		expect(paths).not.toContain("src/drop.gen.ts");
		expect(paths).toContain("src/keep.gen.ts");
		expect(paths).toContain("src/sub/deep.ts");

		const explicitFile = scanWorkspaceFiles(
			dir,
			["root-only.ts", "does-not-exist.ts"],
			cfg,
		);
		expect(explicitFile.map((f) => f.path)).toEqual(["root-only.ts"]);
	});

	it("handles markdown format, checklist fail exit code, and clean audit exit 0 via CLI", () => {
		const dir = makeTempDir();
		fs.writeFileSync(
			path.join(dir, "clean.ts"),
			"export const sum = (a: number, b: number) => a + b;\n",
		);
		fs.writeFileSync(path.join(dir, "bad.ts"), "eval(userInput);\n");

		const out: string[] = [];
		const io = {
			cwd: dir,
			stdout: (s: string) => out.push(s),
			stderr: (s: string) => out.push(s),
		};

		expect(runCli(["audit", "clean.ts", "--format", "markdown"], io)).toBe(0);
		expect(out.at(-1)).toContain("## All Clear");

		expect(runCli(["checklist", "bad.ts", "--fail-on", "critical"], io)).toBe(
			1,
		);
		expect(fs.existsSync(path.join(dir, "PROD_CHECKLIST.md"))).toBe(true);
	});
});
