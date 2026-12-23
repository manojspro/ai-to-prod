import type { AuditReport, ProdFinding, Severity } from "./types.js";

function renderSection(title: string, items: readonly ProdFinding[]): string {
	if (items.length === 0) {
		return "";
	}
	const lines: string[] = [`## ${title}`, ""];
	for (const item of items) {
		lines.push(
			`- [ ] **${item.id}** (\`${item.file}:${item.line}\`) — ${item.title}`,
		);
		lines.push(`  - **Why it breaks in prod:** ${item.whyItBreaks}`);
		lines.push(`  - **Fix recipe:** ${item.fixRecipe}`);
	}
	lines.push("");
	return lines.join("\n");
}

function bySeverity(
	findings: readonly ProdFinding[],
	severity: Severity,
): readonly ProdFinding[] {
	return findings.filter((f) => f.severity === severity);
}

export function generateChecklistMarkdown(report: AuditReport): string {
	const status = report.shipReady
		? "READY TO SHIP (with minor review)"
		: "NOT PRODUCTION-READY — resolve blockers before launch";

	const header = [
		"# VibeToProd Production Readiness Checklist",
		"",
		`- **Prod-Ready Score:** **${report.score}/100** (Grade **${report.grade}**)`,
		`- **Launch Status:** ${status}`,
		`- **Files Scanned:** ${report.filesScanned}`,
		`- **Detected Stacks:** ${report.frameworks.length > 0 ? report.frameworks.join(", ") : "generic"}`,
		`- **Findings:** ${report.summary.critical} Critical · ${report.summary.high} High · ${report.summary.medium} Medium · ${report.summary.low} Low`,
		"",
		"## Pillar Scorecard",
		"",
		"| Pillar | Weight | Score | Critical | High | Medium | Low |",
		"| :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
		...report.pillars.map(
			(p) =>
				`| ${p.label} | ${p.weight}% | ${p.score}/100 | ${p.criticalCount} | ${p.highCount} | ${p.mediumCount} | ${p.lowCount} |`,
		),
		"",
	].join("\n");

	if (report.findings.length === 0) {
		return `${header}## All Clear\n\nNo deterministic production blockers detected. Run your test suite and smoke-test staging before go-live.\n`;
	}

	const sections = [
		renderSection(
			"Ship Blockers (CRITICAL — Fix Immediately)",
			bySeverity(report.findings, "critical"),
		),
		renderSection(
			"High Priority Hardening (HIGH)",
			bySeverity(report.findings, "high"),
		),
		renderSection(
			"Recommended Production Guards (MEDIUM)",
			bySeverity(report.findings, "medium"),
		),
		renderSection("Polish & Cleanup (LOW)", bySeverity(report.findings, "low")),
	].filter((s) => s.length > 0);

	return `${header}${sections.join("\n")}`;
}
