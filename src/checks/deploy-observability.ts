import { getBaseName } from "../core/language.js";
import {
	getLineNumber,
	getTrimmedLine,
	redactSecretInLine,
} from "../core/mask.js";
import type { ProdCheck, ProdFinding } from "../core/types.js";

const HEALTH_PROBE_SIGNALS =
	/["'`]\/(?:api\/)?(?:healthz?|readyz?|livez?|status)["'`]|\bMapHealthChecks\s*\(|\bAddHealthChecks\s*\(/i;

const SENSITIVE_ARG_RE =
	/\b(?:password|passwd|secret|apiKey|api_key|accessToken|access_token|refreshToken|authHeader|authorization|connectionString|privateKey|jwtSecret)\b/i;

export const DEPLOY_OBSERVABILITY_CHECKS: readonly ProdCheck[] = [
	{
		id: "secret-in-logs",
		code: "VTP-OPS-001",
		pillar: "deploy-observability",
		defaultSeverity: "critical",
		scope: "file",
		title: "Sensitive secret, password, or token printed to logs",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const code = file.codeMasked;

			const logCallRegex =
				/\b(?:console\.(?:log|info|debug|warn|error)|logger\.(?:info|debug|warn|error|log)|print|Console\.WriteLine)\s*\(([^;\n]{0,220})\)/g;

			for (const match of code.matchAll(logCallRegex)) {
				const maskedArgs = match[1] ?? "";
				const offset = match.index ?? 0;
				const line = getLineNumber(code, offset);
				if (seenLines.has(line)) {
					continue;
				}
				const rawLine = getTrimmedLine(file.lines, line);

				const hasUnquotedSensitiveId = SENSITIVE_ARG_RE.test(maskedArgs);
				const hasInterpolatedSensitiveId =
					/(?:\$\{|\{)[^}]*\b(?:password|passwd|secret|apiKey|api_key|accessToken|access_token|refreshToken|authorization|connectionString|privateKey|jwtSecret)\b[^}]*\}/i.test(
						rawLine,
					);

				if (!hasUnquotedSensitiveId && !hasInterpolatedSensitiveId) {
					continue;
				}

				seenLines.add(line);
				findings.push({
					id: "VTP-OPS-001",
					checkId: "secret-in-logs",
					pillar: "deploy-observability",
					severity: "critical",
					scope: "file",
					file: file.normalizedPath,
					line,
					snippet: redactSecretInLine(rawLine),
					title: "Log statement outputs a password, token, or secret variable",
					whyItBreaks:
						"Cloud log aggregators (Vercel, CloudWatch, Datadog, Sentry) retain plaintext logs for weeks, turning debug prints into a credential leak.",
					fixRecipe:
						"Remove secrets/passwords/tokens from log statements or redact sensitive fields via a structured logger before shipping.",
				});
			}

			return findings;
		},
	},
	{
		id: "debug-mode-enabled",
		code: "VTP-OPS-002",
		pillar: "deploy-observability",
		defaultSeverity: "high",
		scope: "file",
		title: "Debug mode hardcoded to true",
		languages: ["typescript", "javascript", "python", "csharp", "config"],
		runFile(file) {
			if (file.isExampleFile) {
				return [];
			}
			const base = getBaseName(file.normalizedPath);
			if (base.includes("development") || base.includes("local")) {
				return [];
			}

			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const target =
				file.language === "config" ? file.content : file.commentMasked;

			const patterns = [
				/^\s*DEBUG\s*=\s*(?:true|True|1)\s*$/gm,
				/\bapp\.debug\s*=\s*True\b/g,
				/"DetailedErrors"\s*:\s*true\b/g,
			];

			for (const pattern of patterns) {
				for (const match of target.matchAll(pattern)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(target, offset);
					if (seenLines.has(line)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "VTP-OPS-002",
						checkId: "debug-mode-enabled",
						pillar: "deploy-observability",
						severity: "high",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: getTrimmedLine(file.lines, line),
						title: "Debug mode hardcoded ON outside development config",
						whyItBreaks:
							"Leaving DEBUG=true or DetailedErrors=true in production exposes sensitive stack internals, degrades performance, and floods logs.",
						fixRecipe:
							"Default debug flags to `false` and enable them strictly via explicit development environment variables or `appsettings.Development.json`.",
					});
				}
			}

			return findings;
		},
	},
	{
		id: "missing-health-probe",
		code: "VTP-OPS-003",
		pillar: "deploy-observability",
		defaultSeverity: "medium",
		scope: "project",
		title: "No /health or readiness probe endpoint detected",
		languages: ["typescript", "javascript", "python", "csharp"],
		runProject(ctx) {
			if (!ctx.hasServerApp) {
				return [];
			}
			const hasHealth = ctx.allFiles.some(
				(f) =>
					/(?:^|\/)health(?:z)?\/route\.(?:ts|js)$/i.test(f.normalizedPath) ||
					HEALTH_PROBE_SIGNALS.test(f.commentMasked),
			);
			if (hasHealth) {
				return [];
			}
			const entryFile = ctx.files[0]?.normalizedPath ?? "project";
			return [
				{
					id: "VTP-OPS-003",
					checkId: "missing-health-probe",
					pillar: "deploy-observability",
					severity: "medium",
					scope: "project",
					file: entryFile,
					line: 1,
					snippet:
						"Server/API routes found without /health or /api/health probe",
					title: "Missing /health readiness endpoint",
					whyItBreaks:
						"Load balancers, Docker, Kubernetes, and uptime monitors cannot distinguish a healthy instance from a wedged process during deploys.",
					fixRecipe:
						'Expose a lightweight `GET /health` (or `/api/health` / `app.MapHealthChecks("/health")`) endpoint that returns HTTP 200 OK.',
				},
			];
		},
	},
	{
		id: "noisy-debug-logging",
		code: "VTP-OPS-004",
		pillar: "deploy-observability",
		defaultSeverity: "low",
		scope: "file",
		title:
			"Excessive raw console/print debugging statements in production code",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			if (/(?:^|\/)(?:cli|scripts|bin)\//i.test(file.normalizedPath)) {
				return [];
			}
			const matches = [
				...file.codeMasked.matchAll(
					/\b(?:console\.log|print|Console\.WriteLine)\s*\(/g,
				),
			];
			if (matches.length < 6) {
				return [];
			}
			const firstOffset = matches[0]?.index ?? 0;
			const line = getLineNumber(file.codeMasked, firstOffset);
			return [
				{
					id: "VTP-OPS-004",
					checkId: "noisy-debug-logging",
					pillar: "deploy-observability",
					severity: "low",
					scope: "file",
					file: file.normalizedPath,
					line,
					snippet: `${matches.length} raw console/print calls found in ${file.normalizedPath}`,
					title: `${matches.length} raw debug print statements left in production file`,
					whyItBreaks:
						"Unstructured console prints create log noise, lack request correlation IDs, and increase cloud log ingestion costs.",
					fixRecipe:
						"Trim leftover debug prints and switch production telemetry to a structured logger (pino, structlog, or Microsoft.Extensions.Logging / Serilog).",
				},
			];
		},
	},
];
