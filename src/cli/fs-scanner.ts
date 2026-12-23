import fs from "node:fs";
import path from "node:path";
import { normalizePath } from "../core/language.js";
import type { AuditFileInput, AuditOptions, Severity } from "../core/types.js";

export interface VibeToProdConfig {
	readonly disabledChecks?: readonly string[];
	readonly minSeverity?: Severity;
	readonly ignoreTestFiles?: boolean;
	readonly includeProjectChecks?: boolean;
	readonly ignore?: readonly string[];
}

const DEFAULT_IGNORED_DIRS = new Set([
	".git",
	"node_modules",
	"dist",
	"build",
	"coverage",
	".next",
	".nuxt",
	".svelte-kit",
	".astro",
	".turbo",
	".cache",
	".venv",
	"venv",
	"__pycache__",
	"bin",
	"obj",
	"out",
	"target",
	".idea",
	".vs",
]);

const SCANNABLE_EXTENSIONS = new Set([
	".ts",
	".tsx",
	".mts",
	".cts",
	".js",
	".jsx",
	".mjs",
	".cjs",
	".py",
	".pyw",
	".cs",
	".json",
	".yaml",
	".yml",
	".toml",
	".env",
	".ini",
]);

const ALWAYS_SCAN_BASENAMES = new Set([
	".gitignore",
	".env",
	".env.local",
	".env.production",
	".env.development",
	".env.example",
	"dockerfile",
]);

const MAX_READ_BYTES = 512_000;
const VALID_SEVERITIES = new Set<Severity>([
	"critical",
	"high",
	"medium",
	"low",
]);

function globToRegex(pattern: string): RegExp {
	const escaped = pattern
		.replace(/[.+^${}()|[\]\\]/g, "\\$&")
		.replace(/\*\*/g, "::DOUBLE_STAR::")
		.replace(/\*/g, "[^/]*")
		.replace(/\?/g, "[^/]")
		.replace(/::DOUBLE_STAR::/g, ".*");
	return new RegExp(`^${escaped}$`);
}

interface IgnoreMatcher {
	readonly match: (relPath: string, isDir: boolean) => boolean;
}

function buildIgnoreMatcher(rawPatterns: readonly string[]): IgnoreMatcher {
	const rules: {
		readonly regex: RegExp;
		readonly dirOnly: boolean;
		readonly basenameOnly: boolean;
		readonly negated: boolean;
	}[] = [];

	for (const line of rawPatterns) {
		const trimmed = line.trim();
		if (trimmed.length === 0 || trimmed.startsWith("#")) {
			continue;
		}
		const negated = trimmed.startsWith("!");
		let cleaned = negated ? trimmed.slice(1) : trimmed;
		const dirOnly = cleaned.endsWith("/");
		if (dirOnly) {
			cleaned = cleaned.slice(0, -1);
		}
		if (cleaned.startsWith("/")) {
			cleaned = cleaned.slice(1);
		}
		if (cleaned.length === 0) {
			continue;
		}
		const basenameOnly = !cleaned.includes("/");
		rules.push({
			regex: globToRegex(cleaned),
			dirOnly,
			basenameOnly,
			negated,
		});
	}

	return {
		match(relPath: string, isDir: boolean): boolean {
			const normalized = normalizePath(relPath);
			const base = path.posix.basename(normalized);
			let ignored = false;

			for (const rule of rules) {
				if (rule.dirOnly && !isDir) {
					const prefixMatch = normalized
						.split("/")
						.slice(0, -1)
						.some((seg) => rule.regex.test(seg));
					if (!prefixMatch) {
						continue;
					}
					ignored = !rule.negated;
					continue;
				}
				const target = rule.basenameOnly ? base : normalized;
				if (
					rule.regex.test(target) ||
					(!rule.basenameOnly && rule.regex.test(base))
				) {
					ignored = !rule.negated;
				}
			}

			return ignored;
		},
	};
}

function readLinesIfExists(filePath: string): readonly string[] {
	try {
		if (!fs.existsSync(filePath)) {
			return [];
		}
		return fs.readFileSync(filePath, "utf8").split(/\r?\n/);
	} catch {
		return [];
	}
}

export function loadProjectConfig(cwd: string): VibeToProdConfig {
	const configPath = path.join(cwd, ".vibetoprod.json");
	if (!fs.existsSync(configPath)) {
		return {};
	}

	try {
		const parsed: unknown = JSON.parse(fs.readFileSync(configPath, "utf8"));
		if (typeof parsed !== "object" || parsed === null) {
			return {};
		}
		const obj = parsed as Record<string, unknown>;
		const disabledChecks = Array.isArray(obj.disabledChecks)
			? obj.disabledChecks.filter((v): v is string => typeof v === "string")
			: undefined;
		const ignore = Array.isArray(obj.ignore)
			? obj.ignore.filter((v): v is string => typeof v === "string")
			: undefined;
		const minSeverity =
			typeof obj.minSeverity === "string" &&
			VALID_SEVERITIES.has(obj.minSeverity as Severity)
				? (obj.minSeverity as Severity)
				: undefined;
		const ignoreTestFiles =
			typeof obj.ignoreTestFiles === "boolean"
				? obj.ignoreTestFiles
				: undefined;
		const includeProjectChecks =
			typeof obj.includeProjectChecks === "boolean"
				? obj.includeProjectChecks
				: undefined;

		return {
			...(disabledChecks !== undefined ? { disabledChecks } : {}),
			...(minSeverity !== undefined ? { minSeverity } : {}),
			...(ignoreTestFiles !== undefined ? { ignoreTestFiles } : {}),
			...(includeProjectChecks !== undefined ? { includeProjectChecks } : {}),
			...(ignore !== undefined ? { ignore } : {}),
		};
	} catch {
		return {};
	}
}

export function isScannableFile(filePath: string): boolean {
	const base = path.basename(filePath).toLowerCase();
	if (ALWAYS_SCAN_BASENAMES.has(base) || base.startsWith(".env.")) {
		return true;
	}
	const ext = path.extname(base);
	return SCANNABLE_EXTENSIONS.has(ext);
}

export function readAuditFile(
	absPath: string,
	cwd: string,
): AuditFileInput | null {
	try {
		const stat = fs.statSync(absPath);
		if (!stat.isFile() || stat.size > MAX_READ_BYTES) {
			return null;
		}
		const content = fs.readFileSync(absPath, "utf8");
		if (content.includes("\0")) {
			return null;
		}
		const relPath = normalizePath(
			path.relative(cwd, absPath) || path.basename(absPath),
		);
		return { path: relPath, content };
	} catch {
		return null;
	}
}

export function scanWorkspaceFiles(
	cwd: string,
	targetPaths: readonly string[] = [],
	config: VibeToProdConfig = {},
): readonly AuditFileInput[] {
	const ignoreLines = [
		...readLinesIfExists(path.join(cwd, ".gitignore")),
		...readLinesIfExists(path.join(cwd, ".vibetoprodignore")),
		...(config.ignore ?? []),
	];
	const matcher = buildIgnoreMatcher(ignoreLines);

	const results: AuditFileInput[] = [];
	const seen = new Set<string>();

	const addFile = (absPath: string, bypassIgnore: boolean): void => {
		const resolved = path.resolve(absPath);
		if (seen.has(resolved) || !isScannableFile(resolved)) {
			return;
		}
		const relPath = normalizePath(path.relative(cwd, resolved));
		const base = path.basename(resolved).toLowerCase();
		if (
			!bypassIgnore &&
			base !== ".gitignore" &&
			matcher.match(relPath, false)
		) {
			return;
		}
		const file = readAuditFile(resolved, cwd);
		if (file !== null) {
			seen.add(resolved);
			results.push(file);
		}
	};

	const walkDir = (dirPath: string): void => {
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dirPath, { withFileTypes: true });
		} catch {
			return;
		}

		for (const entry of entries) {
			const fullPath = path.join(dirPath, entry.name);
			const relPath = normalizePath(path.relative(cwd, fullPath));

			if (entry.isDirectory()) {
				if (
					DEFAULT_IGNORED_DIRS.has(entry.name) ||
					matcher.match(relPath, true)
				) {
					continue;
				}
				walkDir(fullPath);
			} else if (entry.isFile()) {
				addFile(fullPath, false);
			}
		}
	};

	const roots = targetPaths.length > 0 ? targetPaths : ["."];
	for (const rawTarget of roots) {
		const absTarget = path.resolve(cwd, rawTarget);
		if (!fs.existsSync(absTarget)) {
			continue;
		}
		const stat = fs.statSync(absTarget);
		if (stat.isFile()) {
			addFile(absTarget, true);
		} else if (stat.isDirectory()) {
			walkDir(absTarget);
		}
	}

	return results;
}

export function mergeAuditOptions(
	config: VibeToProdConfig,
	cliOverrides: AuditOptions,
): AuditOptions {
	const disabledChecks = [
		...(config.disabledChecks ?? []),
		...(cliOverrides.disabledChecks ?? []),
	];
	const minSeverity = cliOverrides.minSeverity ?? config.minSeverity;
	const ignoreTestFiles =
		cliOverrides.ignoreTestFiles ?? config.ignoreTestFiles ?? true;
	const includeProjectChecks =
		cliOverrides.includeProjectChecks ?? config.includeProjectChecks ?? true;

	return {
		disabledChecks,
		...(minSeverity !== undefined ? { minSeverity } : {}),
		ignoreTestFiles,
		includeProjectChecks,
	};
}
