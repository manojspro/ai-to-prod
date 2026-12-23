import { CHECKS } from "../checks/index.js";
import {
	detectAppSignals,
	detectFrameworks,
	detectLanguage,
	isExampleFilePath,
	isTestFilePath,
	normalizePath,
} from "./language.js";
import { maskSource } from "./mask.js";
import { computeScores, SEVERITY_RANK } from "./scoring.js";
import type {
	AuditContext,
	AuditFileInput,
	AuditOptions,
	AuditReport,
	PreparedFile,
	ProdFinding,
	SupportedLanguage,
} from "./types.js";

export const CORE_VERSION = "0.1.0";

const MAX_FILE_BYTES = 512_000;

function isLikelyBinaryOrMinified(content: string): boolean {
	if (content.length > MAX_FILE_BYTES || content.includes("\0")) {
		return true;
	}
	const lines = content.split("\n");
	if (lines.length <= 3 && content.length > 8_000) {
		return true;
	}
	return false;
}

function prepareFile(input: AuditFileInput): PreparedFile | null {
	if (
		typeof input.content !== "string" ||
		isLikelyBinaryOrMinified(input.content)
	) {
		return null;
	}
	const normalizedPath = normalizePath(input.path);
	const language = detectLanguage(normalizedPath);
	const normalizedContent = input.content.replace(/\r\n/g, "\n");
	const { commentMasked, codeMasked } = maskSource(normalizedContent, language);

	return {
		path: input.path,
		normalizedPath,
		language,
		content: normalizedContent,
		commentMasked,
		codeMasked,
		lines: normalizedContent.split("\n"),
		isTestFile: isTestFilePath(normalizedPath),
		isExampleFile: isExampleFilePath(normalizedPath),
	};
}

function sortFindings(
	findings: readonly ProdFinding[],
): readonly ProdFinding[] {
	return [...findings].sort((a, b) => {
		const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
		if (sevDiff !== 0) return sevDiff;
		const fileDiff = a.file.localeCompare(b.file);
		if (fileDiff !== 0) return fileDiff;
		if (a.line !== b.line) return a.line - b.line;
		return a.checkId.localeCompare(b.checkId);
	});
}

export function auditFiles(
	inputs: readonly AuditFileInput[],
	options: AuditOptions = {},
): AuditReport {
	const ignoreTestFiles = options.ignoreTestFiles ?? true;
	const includeProjectChecks = options.includeProjectChecks ?? true;
	const disabled = new Set(options.disabledChecks ?? []);
	const minRank = options.minSeverity ? SEVERITY_RANK[options.minSeverity] : 1;

	const allFiles: PreparedFile[] = [];
	for (const input of inputs) {
		try {
			const prepared = prepareFile(input);
			if (prepared !== null) {
				allFiles.push(prepared);
			}
		} catch {
			// Zero-crash guarantee on malformed input
		}
	}

	const scannedFiles = allFiles.filter(
		(f) => !(ignoreTestFiles && f.isTestFile),
	);
	const frameworks = detectFrameworks(scannedFiles);
	const signals = detectAppSignals(scannedFiles);

	const ctx: AuditContext = {
		files: scannedFiles,
		allFiles,
		frameworks,
		hasServerApp: signals.hasServerApp,
		hasFrontendApp: signals.hasFrontendApp,
		hasLongRunningServer: signals.hasLongRunningServer,
	};

	const rawFindings: ProdFinding[] = [];

	for (const check of CHECKS) {
		if (disabled.has(check.id) || disabled.has(check.code)) {
			continue;
		}
		if (check.scope === "file" && check.runFile !== undefined) {
			for (const file of scannedFiles) {
				if (!check.languages.includes(file.language)) {
					continue;
				}
				try {
					const found = check.runFile(file, ctx);
					for (const item of found) {
						if (SEVERITY_RANK[item.severity] >= minRank) {
							rawFindings.push(item);
						}
					}
				} catch {
					// Zero-crash guarantee per check/file
				}
			}
		} else if (
			check.scope === "project" &&
			includeProjectChecks &&
			check.runProject !== undefined
		) {
			try {
				const found = check.runProject(ctx);
				for (const item of found) {
					if (SEVERITY_RANK[item.severity] >= minRank) {
						rawFindings.push(item);
					}
				}
			} catch {
				// Zero-crash guarantee per project check
			}
		}
	}

	const findings = sortFindings(rawFindings);
	const scored = computeScores(findings);

	const languageSet = new Set<SupportedLanguage>();
	for (const file of scannedFiles) {
		if (file.language !== "unknown") {
			languageSet.add(file.language);
		}
	}

	return {
		version: CORE_VERSION,
		score: scored.score,
		grade: scored.grade,
		shipReady: scored.shipReady,
		filesScanned: scannedFiles.length,
		languages: [...languageSet],
		frameworks,
		summary: scored.summary,
		pillars: scored.pillars,
		findings,
	};
}

export function auditCode(
	code: string,
	filePath: string,
	options: AuditOptions = {},
): AuditReport {
	return auditFiles([{ path: filePath, content: code }], options);
}
