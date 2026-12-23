import { getLineNumber, getTrimmedLine } from "../core/mask.js";
import type { ProdCheck, ProdFinding } from "../core/types.js";

const RATE_LIMIT_SIGNALS =
	/\b(?:rateLimit|express-rate-limit|@upstash\/ratelimit|Ratelimit|hono-rate-limiter|@fastify\/rate-limit|slowapi|flask_limiter|Limiter\s*\(|AddRateLimiter|UseRateLimiter|EnableRateLimiting|ThrottlerModule|rate_limit|SlidingWindowRateLimiter|FixedWindowRateLimiter)\b/;

const BODY_LIMIT_SIGNALS =
	/\b(?:MaxRequestBodySize|RequestSizeLimit|MAX_CONTENT_LENGTH|bodyLimit|maxBodySize)\b|express\.(?:json|urlencoded|raw|text)\s*\(\s*\{[^}]*\blimit\s*:/;

export const API_ABUSE_CHECKS: readonly ProdCheck[] = [
	{
		id: "cors-wildcard-credentials",
		code: "ATP-API-001",
		pillar: "api-abuse",
		defaultSeverity: "critical",
		scope: "file",
		title: "Unsafe wildcard CORS configuration",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const commentText = file.commentMasked;
			const codeText = file.codeMasked;

			const checks: readonly {
				readonly target: string;
				readonly regex: RegExp;
			}[] = [
				{ target: commentText, regex: /\borigin\s*:\s*["'`]\*["'`]/g },
				{
					target: commentText,
					regex: /["'`]Access-Control-Allow-Origin["'`]\s*[:,]\s*["'`]\*["'`]/g,
				},
				{
					target: commentText,
					regex: /\ballow_origins\s*=\s*\[\s*["']\*["']\s*\]/g,
				},
				{ target: codeText, regex: /\borigin\s*:\s*true\b/g },
				{ target: codeText, regex: /\bAllowAnyOrigin\s*\(\s*\)/g },
			];

			const hasCredentials =
				/\bcredentials\s*:\s*true\b|\ballow_credentials\s*=\s*True\b|\bAllowCredentials\s*\(\s*\)/i.test(
					codeText,
				) ||
				/["'`]Access-Control-Allow-Credentials["'`]\s*[:,]\s*["'`]true["'`]/i.test(
					commentText,
				);

			const seenLines = new Set<number>();
			for (const entry of checks) {
				for (const match of entry.target.matchAll(entry.regex)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(entry.target, offset);
					if (seenLines.has(line)) {
						continue;
					}
					seenLines.add(line);
					const severity = hasCredentials ? "critical" : "high";
					findings.push({
						id: "ATP-API-001",
						checkId: "cors-wildcard-credentials",
						pillar: "api-abuse",
						severity,
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: getTrimmedLine(file.lines, line),
						title: hasCredentials
							? "Wildcard CORS combined with credentials enabled"
							: "Wildcard CORS (*) allows any website to call this API",
						whyItBreaks: hasCredentials
							? "Reflecting or wildcarding origins while allowing credentials lets any malicious site issue authenticated cross-origin requests on behalf of logged-in users."
							: "Wildcard CORS permits arbitrary third-party domains to scrape endpoints and abuse user sessions or API quotas.",
						fixRecipe:
							"Replace `*` / `AllowAnyOrigin()` with an explicit allowlist of trusted production origins loaded from an environment variable (e.g. `ALLOWED_ORIGINS`).",
					});
				}
			}

			return findings;
		},
	},
	{
		id: "missing-rate-limit",
		code: "ATP-API-002",
		pillar: "api-abuse",
		defaultSeverity: "high",
		scope: "project",
		title: "No rate limiting detected on server or API routes",
		languages: ["typescript", "javascript", "python", "csharp"],
		runProject(ctx) {
			if (!ctx.hasServerApp) {
				return [];
			}
			const hasRateLimit = ctx.files.some((f) =>
				RATE_LIMIT_SIGNALS.test(f.commentMasked),
			);
			if (hasRateLimit) {
				return [];
			}
			const entryFile = ctx.files[0]?.normalizedPath ?? "project";
			return [
				{
					id: "ATP-API-002",
					checkId: "missing-rate-limit",
					pillar: "api-abuse",
					severity: "high",
					scope: "project",
					file: entryFile,
					line: 1,
					snippet: "Server/API routes found with zero rate-limiting middleware",
					title: "API endpoints have no rate limiting",
					whyItBreaks:
						"Without rate limiting, a single bot script or accidental infinite frontend loop can brute-force login/OTP endpoints, exhaust your database, or rack up a huge AI/cloud bill.",
					fixRecipe:
						"Add per-IP / per-user rate limiting: `express-rate-limit` or `@upstash/ratelimit` (TS/JS), `slowapi` / `flask-limiter` (Python), or `AddRateLimiter()` + `UseRateLimiter()` (ASP.NET Core).",
				},
			];
		},
	},
	{
		id: "missing-body-limit",
		code: "ATP-API-003",
		pillar: "api-abuse",
		defaultSeverity: "medium",
		scope: "project",
		title: "No explicit HTTP request body size limit configured",
		languages: ["typescript", "javascript", "python", "csharp"],
		runProject(ctx) {
			if (!ctx.hasServerApp) {
				return [];
			}
			const parsesJsonBody = ctx.files.some((f) =>
				/\b(?:express\.json|bodyParser\.json|Fastify\s*\(|Flask\s*\(|WebApplication\.CreateBuilder)\b/.test(
					f.commentMasked,
				),
			);
			if (!parsesJsonBody) {
				return [];
			}
			const hasLimit = ctx.files.some((f) =>
				BODY_LIMIT_SIGNALS.test(f.commentMasked),
			);
			if (hasLimit) {
				return [];
			}
			const entryFile = ctx.files[0]?.normalizedPath ?? "project";
			return [
				{
					id: "ATP-API-003",
					checkId: "missing-body-limit",
					pillar: "api-abuse",
					severity: "medium",
					scope: "project",
					file: entryFile,
					line: 1,
					snippet: "JSON/HTTP API parser found without explicit body size cap",
					title: "Missing explicit request body size limit",
					whyItBreaks:
						"Oversized payloads can trigger out-of-memory crashes or event-loop freezes under a simple POST flood.",
					fixRecipe:
						'Set an explicit payload ceiling such as `express.json({ limit: "1mb" })`, `bodyLimit: 1048576` (Fastify), `MAX_CONTENT_LENGTH` (Flask), or `Kestrel.Limits.MaxRequestBodySize` (ASP.NET Core).',
				},
			];
		},
	},
];
