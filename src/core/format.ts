import { generateChecklistMarkdown } from "./checklist.js";
import type { AuditReport, ReportFormat } from "./types.js";

function formatTextReport(report: AuditReport): string {
	const lines: string[] = [
		`VibeToProd Audit — Score: ${report.score}/100 (Grade ${report.grade}) | ${report.shipReady ? "SHIP READY" : "BLOCKED"}`,
		`Files: ${report.filesScanned} | Findings: ${report.summary.critical} critical, ${report.summary.high} high, ${report.summary.medium} medium, ${report.summary.low} low`,
		"",
		"Pillars:",
	];

	for (const p of report.pillars) {
		lines.push(
			`  - ${p.label.padEnd(36)} ${String(p.score).padStart(3)}/100 (weight ${p.weight}%)`,
		);
	}

	if (report.findings.length === 0) {
		lines.push("", "No production issues found.");
		return lines.join("\n");
	}

	lines.push("", "Findings:");
	for (const f of report.findings) {
		lines.push(
			`  [${f.severity.toUpperCase()}] ${f.id} ${f.file}:${f.line} — ${f.title}`,
		);
		lines.push(`    Snippet: ${f.snippet}`);
		lines.push(`    Fix:     ${f.fixRecipe}`);
	}

	return lines.join("\n");
}

export function formatReport(
	report: AuditReport,
	format: ReportFormat = "text",
): string {
	if (format === "json") {
		return JSON.stringify(report, null, 2);
	}
	if (format === "markdown") {
		return generateChecklistMarkdown(report);
	}
	return formatTextReport(report);
}
