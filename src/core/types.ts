export type SupportedLanguage =
	"typescript" | "javascript" | "python" | "csharp" | "config" | "unknown";

export type FrameworkHint =
	| "nextjs"
	| "react"
	| "vite"
	| "express"
	| "hono"
	| "fastify"
	| "fastapi"
	| "flask"
	| "aspnet"
	| "node"
	| "gin"
	| "angular"
	| "django"
	| "actix"
	| "rocket"
	| "dotnet"
	| "ruby-on-rails"
	| "laravel"
	| "sveltekit"
	| "astro"
	| "vuejs"
	| "deno"
	| "bun"
	| "spring"
	| "nestjs"
	| "remix";

export type PillarId =
	| "secrets"
	| "api-abuse"
	| "validation"
	| "resilience"
	| "security-headers"
	| "deploy-observability";

export type Severity = "critical" | "high" | "medium" | "low";
export type Grade = "A" | "B" | "C" | "D" | "F";
export type CheckScope = "file" | "project";
export type ReportFormat = "text" | "json" | "markdown";

export interface AuditFileInput {
	readonly path: string;
	readonly content: string;
}

export interface ProdFinding {
	readonly id: string;
	readonly checkId: string;
	readonly pillar: PillarId;
	readonly severity: Severity;
	readonly scope: CheckScope;
	readonly file: string;
	readonly line: number;
	readonly snippet: string;
	readonly title: string;
	readonly whyItBreaks: string;
	readonly fixRecipe: string;
}

export interface PillarMeta {
	readonly id: PillarId;
	readonly label: string;
	readonly weight: number;
}

export interface PillarScore {
	readonly pillar: PillarId;
	readonly label: string;
	readonly weight: number;
	readonly score: number;
	readonly criticalCount: number;
	readonly highCount: number;
	readonly mediumCount: number;
	readonly lowCount: number;
}

export interface AuditOptions {
	readonly disabledChecks?: readonly string[];
	readonly minSeverity?: Severity;
	readonly includeProjectChecks?: boolean;
	readonly ignoreTestFiles?: boolean;
}

export interface AuditReport {
	readonly version: string;
	readonly score: number;
	readonly grade: Grade;
	readonly shipReady: boolean;
	readonly filesScanned: number;
	readonly languages: readonly SupportedLanguage[];
	readonly frameworks: readonly FrameworkHint[];
	readonly summary: {
		readonly total: number;
		readonly critical: number;
		readonly high: number;
		readonly medium: number;
		readonly low: number;
	};
	readonly pillars: readonly PillarScore[];
	readonly findings: readonly ProdFinding[];
}

export interface PreparedFile {
	readonly path: string;
	readonly normalizedPath: string;
	readonly language: SupportedLanguage;
	readonly content: string;
	readonly commentMasked: string;
	readonly codeMasked: string;
	readonly lines: readonly string[];
	readonly isTestFile: boolean;
	readonly isExampleFile: boolean;
}

export interface AuditContext {
	readonly files: readonly PreparedFile[];
	readonly allFiles: readonly PreparedFile[];
	readonly frameworks: readonly FrameworkHint[];
	readonly hasServerApp: boolean;
	readonly hasFrontendApp: boolean;
	readonly hasLongRunningServer: boolean;
}

export interface ProdCheck {
	readonly id: string;
	readonly code: string;
	readonly pillar: PillarId;
	readonly defaultSeverity: Severity;
	readonly scope: CheckScope;
	readonly title: string;
	readonly languages: readonly SupportedLanguage[];
	readonly runFile?: (
		file: PreparedFile,
		ctx: AuditContext,
	) => readonly ProdFinding[];
	readonly runProject?: (ctx: AuditContext) => readonly ProdFinding[];
}
