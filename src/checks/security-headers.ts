import { getLineNumber, getTrimmedLine } from "../core/mask.js";
import type { ProdCheck, ProdFinding } from "../core/types.js";

const SECURITY_HEADER_SIGNALS =
	/\b(?:helmet|secureHeaders|UseHsts|Strict-Transport-Security|Content-Security-Policy|X-Content-Type-Options|X-Frame-Options|SecurityHeadersMiddleware)\b/;

export const SECURITY_HEADER_CHECKS: readonly ProdCheck[] = [
	{
		id: "tls-verify-disabled",
		code: "ATP-HDR-001",
		pillar: "security-headers",
		defaultSeverity: "critical",
		scope: "file",
		title: "TLS / SSL certificate verification is disabled",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const codeText = file.codeMasked;
			const commentText = file.commentMasked;

			const checks: { readonly target: string; readonly regex: RegExp }[] = [];
			if (file.language === "typescript" || file.language === "javascript") {
				checks.push(
					{ target: codeText, regex: /\brejectUnauthorized\s*:\s*false\b/g },
					{
						target: commentText,
						regex: /\bNODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["'`]?0["'`]?/g,
					},
				);
			} else if (file.language === "python") {
				checks.push({ target: codeText, regex: /\bverify\s*=\s*False\b/g });
			} else if (file.language === "csharp") {
				checks.push(
					{
						target: codeText,
						regex: /\bDangerousAcceptAnyServerCertificateValidator\b/g,
					},
					{
						target: codeText,
						regex:
							/\bServerCertificateCustomValidationCallback\s*=\s*[^;\n]*=>\s*true\b/g,
					},
				);
			}

			for (const entry of checks) {
				for (const match of entry.target.matchAll(entry.regex)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(entry.target, offset);
					if (seenLines.has(line)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "ATP-HDR-001",
						checkId: "tls-verify-disabled",
						pillar: "security-headers",
						severity: "critical",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: getTrimmedLine(file.lines, line),
						title: "HTTPS/TLS certificate validation bypassed",
						whyItBreaks:
							"Disabling TLS verification makes outbound API, payment, and database traffic completely vulnerable to Man-in-the-Middle (MitM) interception.",
						fixRecipe:
							"Remove `rejectUnauthorized: false` / `verify=False` / `DangerousAcceptAnyServerCertificateValidator` and trust proper CA certificates instead.",
					});
				}
			}

			return findings;
		},
	},
	{
		id: "insecure-cookie",
		code: "ATP-HDR-002",
		pillar: "security-headers",
		defaultSeverity: "high",
		scope: "file",
		title: "Cookie explicitly disables HttpOnly or Secure flag",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const codeText = file.codeMasked;

			if (!/cookie/i.test(codeText)) {
				return [];
			}

			const patterns = [
				/\b(?:httpOnly|HttpOnly)\s*[:=]\s*false\b/g,
				/\bhttponly\s*=\s*False\b/g,
				/\b(?:secure|Secure)\s*[:=]\s*false\b/g,
				/\bsecure\s*=\s*False\b/g,
			];

			for (const pattern of patterns) {
				for (const match of codeText.matchAll(pattern)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(codeText, offset);
					if (seenLines.has(line)) {
						continue;
					}
					const rawLine = getTrimmedLine(file.lines, line);
					if (/NODE_ENV|IsDevelopment/.test(rawLine)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "ATP-HDR-002",
						checkId: "insecure-cookie",
						pillar: "security-headers",
						severity: "high",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: rawLine,
						title: "Insecure cookie attribute (HttpOnly=false or Secure=false)",
						whyItBreaks:
							"Cookies without `HttpOnly` can be stolen via XSS (`document.cookie`), and cookies without `Secure` can leak over plaintext HTTP.",
						fixRecipe:
							'Set `httpOnly: true`, `secure: true` (in production), and `sameSite: "lax"` (or `"strict"`) on all session and auth cookies.',
					});
				}
			}

			return findings;
		},
	},
	{
		id: "auth-bypass-todo",
		code: "ATP-HDR-003",
		pillar: "security-headers",
		defaultSeverity: "critical",
		scope: "file",
		title: "Leftover authentication bypass or TODO auth guard",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const raw = file.content;

			const patterns = [
				/(?:\/\/|#)\s*(?:TODO|FIXME|HACK|TEMP|XXX)?\s*:?[^\n]{0,80}\b(?:bypass|skip|disable|remove|temp(?:orary)?)\s+(?:the\s+)?auth(?:entication|orization)?\b/gi,
				/(?:\/\/|#)\s*TODO\s*:?\s*(?:add|implement|enforce|wire)\s+(?:real\s+)?auth(?:entication|orization)?\b/gi,
				/\[AllowAnonymous\][^\n]*\/\/[^\n]*\b(?:temp|todo|remove|bypass|hackathon)\b/gi,
			];

			for (const pattern of patterns) {
				for (const match of raw.matchAll(pattern)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(raw, offset);
					if (seenLines.has(line)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "ATP-HDR-003",
						checkId: "auth-bypass-todo",
						pillar: "security-headers",
						severity: "critical",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: getTrimmedLine(file.lines, line),
						title: "Temporary auth bypass or unfinished auth TODO left in code",
						whyItBreaks:
							"Unfinished authentication stubs let unauthenticated users access private user data or admin endpoints the moment you deploy.",
						fixRecipe:
							"Enforce real session/JWT verification and role checks on this route before deploying, and remove the temporary bypass.",
					});
				}
			}

			return findings;
		},
	},
	{
		id: "missing-security-headers",
		code: "ATP-HDR-004",
		pillar: "security-headers",
		defaultSeverity: "medium",
		scope: "project",
		title: "No HTTP security headers (Helmet / CSP / HSTS) detected",
		languages: ["typescript", "javascript", "python", "csharp"],
		runProject(ctx) {
			if (!ctx.hasServerApp) {
				return [];
			}
			const hasHeaders = ctx.allFiles.some((f) =>
				SECURITY_HEADER_SIGNALS.test(f.commentMasked),
			);
			if (hasHeaders) {
				return [];
			}
			const entryFile = ctx.files[0]?.normalizedPath ?? "project";
			return [
				{
					id: "ATP-HDR-004",
					checkId: "missing-security-headers",
					pillar: "security-headers",
					severity: "medium",
					scope: "project",
					file: entryFile,
					line: 1,
					snippet:
						"Server/API app missing Helmet, HSTS, CSP, or X-Content-Type-Options",
					title: "Missing standard HTTP security headers",
					whyItBreaks:
						"Without headers like HSTS, X-Content-Type-Options, and Content-Security-Policy, browsers stay exposed to clickjacking, MIME sniffing, and XSS.",
					fixRecipe:
						"Enable `helmet()` (Express), `secureHeaders()` (Hono), `next.config` `headers()` (Next.js), or `UseHsts()` + security header middleware (ASP.NET Core / FastAPI).",
				},
			];
		},
	},
];
