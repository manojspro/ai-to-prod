import fs from "node:fs";
import path from "node:path";
import { generateChecklistMarkdown } from "../core/checklist.js";
import { auditFiles } from "../core/engine.js";
import { formatReport } from "../core/format.js";
import { SEVERITY_RANK } from "../core/scoring.js";
import type { AuditReport } from "../core/types.js";
import { PACKAGE_NAME, VERSION } from "../index.js";
import {
	CliUsageError,
	type FailOnThreshold,
	HELP_TEXT,
	parseCliArgs,
} from "./args.js";
import {
	loadProjectConfig,
	mergeAuditOptions,
	scanWorkspaceFiles,
} from "./fs-scanner.js";
import { collectGitDiffFiles } from "./git-diff.js";
import { processHookInput } from "./hook.js";

export interface CliIo {
	readonly cwd?: string;
	readonly stdin?: string;
	readonly stdout?: (text: string) => void;
	readonly stderr?: (text: string) => void;
}

function shouldFailReport(
	report: AuditReport,
	threshold: FailOnThreshold,
): boolean {
	if (threshold === "none") {
		return false;
	}
	const minRank = SEVERITY_RANK[threshold];
	return report.findings.some((f) => SEVERITY_RANK[f.severity] >= minRank);
}

function readProcessStdin(): string {
	try {
		if (process.stdin.isTTY) {
			return "";
		}
		return fs.readFileSync(0, "utf8");
	} catch {
		return "";
	}
}

export function runCli(argv: readonly string[], io: CliIo = {}): number {
	const cwd = io.cwd ?? process.cwd();
	const out =
		io.stdout ?? ((text: string) => process.stdout.write(`${text}\n`));
	const err =
		io.stderr ?? ((text: string) => process.stderr.write(`${text}\n`));

	let parsed: ReturnType<typeof parseCliArgs>;
	try {
		parsed = parseCliArgs(argv);
	} catch (error) {
		if (error instanceof CliUsageError) {
			err(`Error: ${error.message}\n\n${HELP_TEXT}`);
			return 2;
		}
		err(
			`Unexpected error: ${error instanceof Error ? error.message : String(error)}`,
		);
		return 2;
	}

	if (parsed.command === "help") {
		out(HELP_TEXT);
		return 0;
	}

	if (parsed.command === "version") {
		out(`${PACKAGE_NAME} v${VERSION}`);
		return 0;
	}

	if (parsed.command === "hook") {
		const rawStdin = io.stdin ?? readProcessStdin();
		const response = processHookInput(rawStdin, cwd);
		out(JSON.stringify(response));
		return 0;
	}

	const config = loadProjectConfig(cwd);
	const auditOptions = mergeAuditOptions(config, {
		disabledChecks: parsed.disabledChecks,
		...(parsed.minSeverity !== undefined
			? { minSeverity: parsed.minSeverity }
			: {}),
		ignoreTestFiles: !parsed.includeTests,
		includeProjectChecks: !parsed.noProjectChecks,
	});

	if (parsed.command === "diff") {
		try {
			const files = collectGitDiffFiles(cwd, {
				staged: parsed.staged,
				...(parsed.base !== undefined ? { base: parsed.base } : {}),
			});
			const report = auditFiles(files, auditOptions);
			out(formatReport(report, parsed.format));
			return shouldFailReport(report, parsed.failOn) ? 1 : 0;
		} catch (error) {
			err(
				`Git diff error: ${error instanceof Error ? error.message : String(error)}`,
			);
			return 2;
		}
	}

	const files = scanWorkspaceFiles(cwd, parsed.paths, config);
	const report = auditFiles(files, auditOptions);

	if (parsed.command === "checklist") {
		const markdown = generateChecklistMarkdown(report);
		const outputFile = parsed.output ?? "PROD_CHECKLIST.md";
		const absOutput = path.resolve(cwd, outputFile);
		fs.writeFileSync(absOutput, markdown, "utf8");
		out(
			`Wrote ${outputFile} — Score: ${report.score}/100 (Grade ${report.grade}), ${report.summary.total} finding(s).`,
		);
		return shouldFailReport(report, parsed.failOn) ? 1 : 0;
	}

	out(formatReport(report, parsed.format));
	return shouldFailReport(report, parsed.failOn) ? 1 : 0;
}
