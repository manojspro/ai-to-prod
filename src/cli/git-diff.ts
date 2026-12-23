import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { AuditFileInput } from "../core/types.js";
import { isScannableFile, readAuditFile } from "./fs-scanner.js";

export interface GitDiffOptions {
	readonly staged: boolean;
	readonly base?: string;
}

function runGit(cwd: string, args: readonly string[]): readonly string[] {
	const output = execFileSync("git", args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	});
	return output
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
}

export function collectGitDiffFiles(
	cwd: string,
	options: GitDiffOptions,
): readonly AuditFileInput[] {
	if (options.base?.startsWith("-")) {
		throw new Error(`Invalid git base ref: ${options.base}`);
	}

	const changed = new Set<string>();

	if (options.staged) {
		for (const f of runGit(cwd, [
			"diff",
			"--cached",
			"--name-only",
			"--diff-filter=ACMR",
		])) {
			changed.add(f);
		}
	} else if (options.base !== undefined) {
		try {
			for (const f of runGit(cwd, [
				"diff",
				"--name-only",
				"--diff-filter=ACMR",
				`${options.base}...HEAD`,
			])) {
				changed.add(f);
			}
		} catch {
			for (const f of runGit(cwd, [
				"diff",
				"--name-only",
				"--diff-filter=ACMR",
				options.base,
			])) {
				changed.add(f);
			}
		}
	} else {
		for (const f of runGit(cwd, [
			"diff",
			"--name-only",
			"--diff-filter=ACMR",
		])) {
			changed.add(f);
		}
		for (const f of runGit(cwd, [
			"diff",
			"--cached",
			"--name-only",
			"--diff-filter=ACMR",
		])) {
			changed.add(f);
		}
		for (const f of runGit(cwd, [
			"ls-files",
			"--others",
			"--exclude-standard",
		])) {
			changed.add(f);
		}
	}

	const files: AuditFileInput[] = [];
	for (const relPath of changed) {
		const absPath = path.resolve(cwd, relPath);
		if (!fs.existsSync(absPath) || !isScannableFile(absPath)) {
			continue;
		}
		const item = readAuditFile(absPath, cwd);
		if (item !== null) {
			files.push(item);
		}
	}

	return files;
}
