import { getBaseName } from "../core/language.js";
import { getLineNumber, getTrimmedLine } from "../core/mask.js";
import type { ProdCheck, ProdFinding } from "../core/types.js";

export const RESILIENCE_CHECKS: readonly ProdCheck[] = [
	{
		id: "empty-catch-block",
		code: "ATP-RES-001",
		pillar: "resilience",
		defaultSeverity: "high",
		scope: "file",
		title: "Empty catch/except block silently swallows errors",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const raw = file.content;

			const regex =
				file.language === "python"
					? /^\s*except(?:\s+[^:\n]+)?:\s*\n\s*pass\b/gm
					: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;

			for (const match of raw.matchAll(regex)) {
				const offset = match.index ?? 0;
				const line = getLineNumber(raw, offset);
				if (seenLines.has(line)) {
					continue;
				}
				seenLines.add(line);
				findings.push({
					id: "ATP-RES-001",
					checkId: "empty-catch-block",
					pillar: "resilience",
					severity: "high",
					scope: "file",
					file: file.normalizedPath,
					line,
					snippet: getTrimmedLine(file.lines, line),
					title: "Empty catch/except block hides runtime failures",
					whyItBreaks:
						"Swallowing exceptions leaves payments, writes, and auth checks failing silently in production with zero logs or alerts.",
					fixRecipe:
						"Log the error with structured context, return a clean error response, or rethrow—if truly intentional, add a clear comment explaining why.",
				});
			}

			return findings;
		},
	},
	{
		id: "dev-errors-in-prod",
		code: "ATP-RES-002",
		pillar: "resilience",
		defaultSeverity: "high",
		scope: "file",
		title:
			"Development stack traces or debug error pages exposed in production",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const text = file.commentMasked;

			const patterns: {
				readonly label: string;
				readonly regex: RegExp;
				readonly skipIf?: RegExp;
			}[] = [];

			if (file.language === "typescript" || file.language === "javascript") {
				patterns.push({
					label: "Raw error stack trace returned in HTTP response",
					regex:
						/(?:res\.(?:send|json)|NextResponse\.json|c\.json)\s*\([^;\n]{0,160}\b(?:err|error)\.stack\b/g,
				});
			} else if (file.language === "python") {
				patterns.push({
					label: "Flask/Werkzeug debug=True enabled in server run",
					regex: /\bapp\.run\s*\([^)\n]*\bdebug\s*=\s*True\b/g,
				});
			} else if (file.language === "csharp") {
				patterns.push(
					{
						label:
							"UseDeveloperExceptionPage() enabled without IsDevelopment() guard",
						regex: /\bUseDeveloperExceptionPage\s*\(\s*\)/g,
						skipIf: /\bIsDevelopment\s*\(\s*\)/,
					},
					{
						label: "Raw exception ex.ToString() returned in HTTP response",
						regex:
							/\b(?:Results\.(?:Problem|BadRequest|StatusCode)|StatusCode|Problem)\s*\([^;\n]{0,160}\b(?:ex|exception)\.ToString\s*\(\s*\)/g,
					},
				);
			}

			for (const entry of patterns) {
				if (entry.skipIf?.test(text)) {
					continue;
				}
				for (const match of text.matchAll(entry.regex)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(text, offset);
					if (seenLines.has(line)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "ATP-RES-002",
						checkId: "dev-errors-in-prod",
						pillar: "resilience",
						severity: "high",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: getTrimmedLine(file.lines, line),
						title: entry.label,
						whyItBreaks:
							"Exposing stack traces or interactive debuggers leaks internal file paths, SQL schemas, and can enable remote code execution (Werkzeug PIN/debugger).",
						fixRecipe:
							'Log detailed errors server-side only, gate dev error pages behind `NODE_ENV !== "production"` / `app.Environment.IsDevelopment()`, and return sanitized ProblemDetails / generic error payloads.',
					});
				}
			}

			return findings;
		},
	},
	{
		id: "missing-error-boundary",
		code: "ATP-RES-003",
		pillar: "resilience",
		defaultSeverity: "medium",
		scope: "project",
		title: "Missing global error boundary or top-level exception handler",
		languages: ["typescript", "javascript", "python", "csharp"],
		runProject(ctx) {
			if (!ctx.hasFrontendApp && !ctx.hasServerApp) {
				return [];
			}

			const hasFrontendGuard =
				!ctx.hasFrontendApp ||
				ctx.allFiles.some((f) => {
					const base = getBaseName(f.normalizedPath);
					return (
						base === "error.tsx" ||
						base === "error.jsx" ||
						base === "global-error.tsx" ||
						/\b(?:ErrorBoundary|componentDidCatch|getDerivedStateFromError)\b/.test(
							f.commentMasked,
						)
					);
				});

			const hasServerGuard =
				!ctx.hasServerApp ||
				ctx.files.some((f) =>
					/\b(?:UseExceptionHandler|IExceptionHandler|exception_handler|errorhandler|setErrorHandler|app\.onError)\b|\(\s*err\w*\s*,\s*req\w*\s*,\s*res\w*\s*,\s*next\w*\s*\)/.test(
						f.commentMasked,
					),
				);

			if (hasFrontendGuard && hasServerGuard) {
				return [];
			}

			const entryFile = ctx.files[0]?.normalizedPath ?? "project";
			const missingTarget =
				!hasFrontendGuard && !hasServerGuard
					? "React Error Boundary and backend global exception handler"
					: !hasFrontendGuard
						? "React/Next.js Error Boundary"
						: "global backend exception handler";

			return [
				{
					id: "ATP-RES-003",
					checkId: "missing-error-boundary",
					pillar: "resilience",
					severity: "medium",
					scope: "project",
					file: entryFile,
					line: 1,
					snippet: `Missing ${missingTarget}`,
					title: `Missing ${missingTarget}`,
					whyItBreaks:
						"One unhandled exception crashes the entire UI to a blank white screen or returns raw HTML/500 dumps to API clients.",
					fixRecipe:
						"Add an Error Boundary (`error.tsx` or `react-error-boundary`) for UI apps and a centralized exception handler (`UseExceptionHandler`, `@app.exception_handler`, or Express 4-arg error middleware) for APIs.",
				},
			];
		},
	},
	{
		id: "missing-graceful-shutdown",
		code: "ATP-RES-004",
		pillar: "resilience",
		defaultSeverity: "medium",
		scope: "project",
		title: "Long-running server lacks graceful shutdown handling",
		languages: ["typescript", "javascript", "python", "csharp"],
		runProject(ctx) {
			if (!ctx.hasLongRunningServer) {
				return [];
			}
			const hasShutdown = ctx.files.some((f) =>
				/\b(?:SIGTERM|SIGINT|IHostApplicationLifetime|ApplicationStopping|lifespan\s*=|on_event\s*\(\s*["']shutdown["']|signal\.signal)\b/.test(
					f.commentMasked,
				),
			);
			if (hasShutdown) {
				return [];
			}
			const entryFile = ctx.files[0]?.normalizedPath ?? "project";
			return [
				{
					id: "ATP-RES-004",
					checkId: "missing-graceful-shutdown",
					pillar: "resilience",
					severity: "medium",
					scope: "project",
					file: entryFile,
					line: 1,
					snippet:
						"Server entrypoint found without SIGTERM/shutdown drain handler",
					title: "Missing graceful shutdown handler (SIGTERM / lifespan)",
					whyItBreaks:
						"Rolling deploys and container restarts abruptly sever in-flight HTTP requests and leave database pools or background jobs half-finished.",
					fixRecipe:
						"Handle `SIGTERM`/`SIGINT` to call `server.close()` (Node), wire a FastAPI `lifespan` context manager (Python), or hook `IHostApplicationLifetime.ApplicationStopping` (ASP.NET Core).",
				},
			];
		},
	},
];
