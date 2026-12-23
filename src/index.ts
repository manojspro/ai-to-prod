export const PACKAGE_NAME = "vibe-to-prod";
export const VERSION = "0.1.0";

export { CHECKS, PILLARS } from "./checks/index.js";
export { generateChecklistMarkdown } from "./core/checklist.js";
export { auditCode, auditFiles } from "./core/engine.js";
export { formatReport } from "./core/format.js";
export { detectFrameworks, detectLanguage } from "./core/language.js";
export { maskSource, redactSecretInLine } from "./core/mask.js";
export { computeScores, scoreToGrade } from "./core/scoring.js";
export type {
	AuditContext,
	AuditFileInput,
	AuditOptions,
	AuditReport,
	CheckScope,
	FrameworkHint,
	Grade,
	PillarId,
	PillarMeta,
	PillarScore,
	PreparedFile,
	ProdCheck,
	ProdFinding,
	ReportFormat,
	Severity,
	SupportedLanguage,
} from "./core/types.js";
