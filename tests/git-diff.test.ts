import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectGitDiffFiles } from "../src/cli/git-diff.js";
import { runCli } from "../src/cli/run.js";
import { FAKE_STRIPE_KEY } from "./test-secrets.js";

const tempDirs: string[] = [];

function initTempGitRepo(): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtp-git-test-"));
	tempDirs.push(dir);
	execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "ignore" });
	execFileSync("git", ["config", "user.email", "test@example.com"], {
		cwd: dir,
		stdio: "ignore",
	});
	execFileSync("git", ["config", "user.name", "Test User"], {
		cwd: dir,
		stdio: "ignore",
	});
	fs.writeFileSync(path.join(dir, "clean.ts"), "export const ok = 1;\n");
	execFileSync("git", ["add", "."], { cwd: dir, stdio: "ignore" });
	execFileSync("git", ["commit", "-m", "initial"], {
		cwd: dir,
		stdio: "ignore",
	});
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

describe("git diff mode", () => {
	it("collects unstaged, untracked, staged, and base-ref changed files accurately", () => {
		const dir = initTempGitRepo();
		expect(collectGitDiffFiles(dir, { staged: false })).toHaveLength(0);

		fs.writeFileSync(path.join(dir, "untracked.ts"), "eval(userCode);\n");
		const working = collectGitDiffFiles(dir, { staged: false });
		expect(working.map((f) => f.path)).toEqual(["untracked.ts"]);

		execFileSync("git", ["add", "untracked.ts"], { cwd: dir, stdio: "ignore" });
		const staged = collectGitDiffFiles(dir, { staged: true });
		expect(staged.map((f) => f.path)).toEqual(["untracked.ts"]);

		execFileSync("git", ["commit", "-m", "add risky"], {
			cwd: dir,
			stdio: "ignore",
		});
		const fromBase = collectGitDiffFiles(dir, {
			staged: false,
			base: "HEAD~1",
		});
		expect(fromBase.map((f) => f.path)).toEqual(["untracked.ts"]);
	});

	it("rejects flag-like git base refs and reports CLI diff failures cleanly", () => {
		const dir = initTempGitRepo();
		expect(() =>
			collectGitDiffFiles(dir, { staged: false, base: "--exec=bad" }),
		).toThrow("Invalid git base ref");

		fs.writeFileSync(
			path.join(dir, "leak.ts"),
			`const k = "${FAKE_STRIPE_KEY}";\n`,
		);

		const out: string[] = [];
		const err: string[] = [];
		const exitCode = runCli(["diff", "--format", "json"], {
			cwd: dir,
			stdout: (s) => out.push(s),
			stderr: (s) => err.push(s),
		});
		expect(exitCode).toBe(1);
		expect(JSON.parse(out[0] ?? "{}").summary.critical).toBe(1);

		const badExit = runCli(["diff", "--base", "nonexistent-ref-xyz"], {
			cwd: dir,
			stdout: (s) => out.push(s),
			stderr: (s) => err.push(s),
		});
		expect(badExit).toBe(2);
		expect(err.at(-1)).toContain("Git diff error");
	});
});
