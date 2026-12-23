import type { ReportFormat, Severity } from "../core/types.js";

export type CliCommand =
	"audit" | "diff" | "checklist" | "hook" | "help" | "version";
export type FailOnThreshold = Severity | "none";

export interface ParsedCliArgs {
	readonly command: CliCommand;
	readonly paths: readonly string[];
	readonly format: ReportFormat;
	readonly failOn: FailOnThreshold;
	readonly minSeverity?: Severity;
	readonly staged: boolean;
	readonly base?: string;
	readonly output?: string;
	readonly disabledChecks: readonly string[];
	readonly includeTests: boolean;
	readonly noProjectChecks: boolean;
}

export class CliUsageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "CliUsageError";
	}
}

const VALID_COMMANDS = new Set<CliCommand>([
	"audit",
	"diff",
	"checklist",
	"hook",
	"help",
	"version",
]);
const VALID_FORMATS = new Set<ReportFormat>(["text", "json", "markdown"]);
const VALID_SEVERITIES = new Set<Severity>([
	"critical",
	"high",
	"medium",
	"low",
]);
const VALID_FAIL_ON = new Set<FailOnThreshold>([
	"critical",
	"high",
	"medium",
	"low",
	"none",
]);

export const HELP_TEXT = `VibeToProd (vibe-to-prod) — Production Readiness Guard for AI-Built Apps

Usage:
  vibe-to-prod audit [paths...]     Audit repository or specific paths (default)
  vibe-to-prod diff                 Audit only git-changed files
  vibe-to-prod checklist [paths...] Generate a tailored PROD_CHECKLIST.md
  vibe-to-prod hook                 Run non-blocking PostToolUse agent hook (stdin JSON)

Options:
  -f, --format <text|json|markdown> Output format (default: text)
  --fail-on <critical|high|medium|low|none>
                                    Exit with code 1 at or above severity (default: critical)
  --min-severity <critical|high|medium|low>
                                    Filter findings below this severity
  --disable <checkId>               Disable a check by ID or code (repeatable, comma-separated)
  --staged                          With 'diff', inspect staged git changes only
  --base <ref>                      With 'diff', compare against a git ref (e.g. main)
  -o, --output <file>               With 'checklist', output file path (default: PROD_CHECKLIST.md)
  --include-tests                   Include test and fixture files in scan
  --no-project-checks               Skip repo-wide checks (file-level checks only)
  -v, --version                     Show package version
  -h, --help                        Show this help message`;

function readFlagValue(
	argv: readonly string[],
	index: number,
	flag: string,
	inline?: string,
): {
	readonly value: string;
	readonly nextIndex: number;
} {
	if (inline !== undefined) {
		if (inline.length === 0) {
			throw new CliUsageError(`Flag ${flag} requires a value.`);
		}
		return { value: inline, nextIndex: index };
	}
	const next = argv[index + 1];
	if (next === undefined || next.startsWith("-")) {
		throw new CliUsageError(`Flag ${flag} requires a value.`);
	}
	return { value: next, nextIndex: index + 1 };
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
	let command: CliCommand | undefined;
	const paths: string[] = [];
	let format: ReportFormat = "text";
	let failOn: FailOnThreshold = "critical";
	let minSeverity: Severity | undefined;
	let staged = false;
	let base: string | undefined;
	let output: string | undefined;
	const disabledChecks: string[] = [];
	let includeTests = false;
	let noProjectChecks = false;

	for (let i = 0; i < argv.length; i += 1) {
		const raw = argv[i] ?? "";

		if (raw === "-h" || raw === "--help") {
			command = "help";
			continue;
		}
		if (raw === "-v" || raw === "--version") {
			command = "version";
			continue;
		}

		if (raw.startsWith("-")) {
			const eqIdx = raw.indexOf("=");
			const flag = eqIdx >= 0 ? raw.slice(0, eqIdx) : raw;
			const inline = eqIdx >= 0 ? raw.slice(eqIdx + 1) : undefined;

			if (flag === "-f" || flag === "--format") {
				const res = readFlagValue(argv, i, flag, inline);
				i = res.nextIndex;
				if (!VALID_FORMATS.has(res.value as ReportFormat)) {
					throw new CliUsageError(
						`Invalid format "${res.value}". Expected: text, json, or markdown.`,
					);
				}
				format = res.value as ReportFormat;
			} else if (flag === "--fail-on") {
				const res = readFlagValue(argv, i, flag, inline);
				i = res.nextIndex;
				if (!VALID_FAIL_ON.has(res.value as FailOnThreshold)) {
					throw new CliUsageError(
						`Invalid --fail-on "${res.value}". Expected: critical, high, medium, low, or none.`,
					);
				}
				failOn = res.value as FailOnThreshold;
			} else if (flag === "--min-severity") {
				const res = readFlagValue(argv, i, flag, inline);
				i = res.nextIndex;
				if (!VALID_SEVERITIES.has(res.value as Severity)) {
					throw new CliUsageError(
						`Invalid --min-severity "${res.value}". Expected: critical, high, medium, or low.`,
					);
				}
				minSeverity = res.value as Severity;
			} else if (flag === "--disable") {
				const res = readFlagValue(argv, i, flag, inline);
				i = res.nextIndex;
				for (const item of res.value.split(",")) {
					const trimmed = item.trim();
					if (trimmed.length > 0) {
						disabledChecks.push(trimmed);
					}
				}
			} else if (flag === "--staged") {
				staged = true;
			} else if (flag === "--base") {
				const res = readFlagValue(argv, i, flag, inline);
				i = res.nextIndex;
				base = res.value;
			} else if (flag === "-o" || flag === "--output") {
				const res = readFlagValue(argv, i, flag, inline);
				i = res.nextIndex;
				output = res.value;
			} else if (flag === "--include-tests") {
				includeTests = true;
			} else if (flag === "--no-project-checks") {
				noProjectChecks = true;
			} else {
				throw new CliUsageError(`Unknown flag: ${flag}`);
			}
			continue;
		}

		if (command === undefined && VALID_COMMANDS.has(raw as CliCommand)) {
			command = raw as CliCommand;
		} else {
			paths.push(raw);
		}
	}

	const resolvedCommand: CliCommand = command ?? "audit";

	return {
		command: resolvedCommand,
		paths,
		format,
		failOn,
		...(minSeverity !== undefined ? { minSeverity } : {}),
		staged,
		...(base !== undefined ? { base } : {}),
		...(output !== undefined ? { output } : {}),
		disabledChecks,
		includeTests,
		noProjectChecks,
	};
}
