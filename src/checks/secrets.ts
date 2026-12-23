import { getBaseName } from "../core/language.js";
import {
	getLineNumber,
	getTrimmedLine,
	redactSecretInLine,
} from "../core/mask.js";
import type { ProdCheck, ProdFinding } from "../core/types.js";

const PLACEHOLDER_RE =
	/(?:your[_-]|replace[_-]|example|changeme|placeholder|dummy|fake|test[_-]?key|mock|sample|000000|xxxx|<[^>]+>|\$\{)/i;

const SECRET_PATTERNS: readonly {
	readonly label: string;
	readonly regex: RegExp;
}[] = [
	{ label: "Stripe live secret key", regex: /\bsk_live_[A-Za-z0-9]{16,}\b/g },
	{ label: "OpenAI API key", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/g },
	{ label: "Google/Gemini API key", regex: /\bAIzaSy[A-Za-z0-9_-]{25,}\b/g },
	{ label: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/g },
	{
		label: "GitHub personal access token",
		regex: /\b(?:ghp|gho|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
	},
	{
		label: "Database URL with embedded password",
		regex:
			/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s"'`]+:([^@\s"'`]{4,})@/gi,
	},
	{
		label: "Hardcoded secret or JWT signing key",
		regex:
			/\b(?:jwt_?secret|api_?key|secret_?key|private_?key|auth_?secret|signing_?key)\s*[:=]\s*["'`]([A-Za-z0-9/+_=.-]{16,})["'`]/gi,
	},
];

export const SECRET_CHECKS: readonly ProdCheck[] = [
	{
		id: "hardcoded-secret",
		code: "VTP-SEC-001",
		pillar: "secrets",
		defaultSeverity: "critical",
		scope: "file",
		title: "Hardcoded API key, secret, or database password",
		languages: ["typescript", "javascript", "python", "csharp", "config"],
		runFile(file) {
			if (file.isExampleFile) {
				return [];
			}
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const target =
				file.language === "config" ? file.content : file.commentMasked;

			for (const entry of SECRET_PATTERNS) {
				const regex = new RegExp(entry.regex.source, entry.regex.flags);
				for (const match of target.matchAll(regex)) {
					const matchedText = match[0] ?? "";
					const capturedSecret = match[1] ?? matchedText;
					if (
						PLACEHOLDER_RE.test(capturedSecret) ||
						PLACEHOLDER_RE.test(matchedText)
					) {
						continue;
					}
					const offset = match.index ?? 0;
					const line = getLineNumber(target, offset);
					if (seenLines.has(line)) {
						continue;
					}
					const rawLine = getTrimmedLine(file.lines, line);
					if (
						/process\.env|os\.environ|os\.getenv|Environment\.GetEnvironmentVariable|Configuration\[/.test(
							rawLine,
						)
					) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "VTP-SEC-001",
						checkId: "hardcoded-secret",
						pillar: "secrets",
						severity: "critical",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: redactSecretInLine(rawLine),
						title: `${entry.label} hardcoded in source`,
						whyItBreaks:
							"Hardcoded credentials leak through git history, build artifacts, and error logs—allowing attackers to drain cloud/API billing or hijack your database within minutes.",
						fixRecipe:
							"Rotate this credential immediately, move it to environment variables (process.env / os.environ / IConfiguration), and store local values in an ignored .env file.",
					});
				}
			}

			return findings;
		},
	},
	{
		id: "client-exposed-secret",
		code: "VTP-SEC-002",
		pillar: "secrets",
		defaultSeverity: "critical",
		scope: "file",
		title:
			"Secret variable exposed to browser bundle via NEXT_PUBLIC_ or VITE_",
		languages: ["typescript", "javascript", "config"],
		runFile(file) {
			if (file.isExampleFile) {
				return [];
			}
			const findings: ProdFinding[] = [];
			const seenLines = new Set<number>();
			const target =
				file.language === "config" ? file.content : file.commentMasked;
			const regex =
				/\b(?:NEXT_PUBLIC|VITE)_[A-Z0-9_]*(?:SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|DB_URL|DATABASE_URL|ADMIN_KEY|API_SECRET)\b/g;

			for (const match of target.matchAll(regex)) {
				const offset = match.index ?? 0;
				const line = getLineNumber(target, offset);
				if (seenLines.has(line)) {
					continue;
				}
				seenLines.add(line);
				const varName = match[0] ?? "NEXT_PUBLIC_*";
				findings.push({
					id: "VTP-SEC-002",
					checkId: "client-exposed-secret",
					pillar: "secrets",
					severity: "critical",
					scope: "file",
					file: file.normalizedPath,
					line,
					snippet: redactSecretInLine(getTrimmedLine(file.lines, line)),
					title: `Sensitive env var ${varName} is exposed to client JavaScript`,
					whyItBreaks:
						"Next.js and Vite inline every NEXT_PUBLIC_* and VITE_* variable straight into public browser bundles where any visitor can inspect and steal it.",
					fixRecipe:
						"Remove the NEXT_PUBLIC_ / VITE_ prefix, access this secret strictly inside server routes or Server Actions, and rotate the exposed key.",
				});
			}

			return findings;
		},
	},
	{
		id: "dotenv-unignored",
		code: "VTP-SEC-003",
		pillar: "secrets",
		defaultSeverity: "critical",
		scope: "project",
		title: ".env file is not ignored by .gitignore",
		languages: ["config"],
		runProject(ctx) {
			const envFiles = ctx.allFiles.filter((f) => {
				const base = getBaseName(f.normalizedPath);
				return (
					(base === ".env" || base.startsWith(".env.")) &&
					!base.includes("example") &&
					!base.includes("sample") &&
					!base.includes("template")
				);
			});

			if (envFiles.length === 0) {
				return [];
			}

			const gitignore = ctx.allFiles.find(
				(f) => getBaseName(f.normalizedPath) === ".gitignore",
			);
			const ignoresEnv =
				gitignore !== undefined &&
				/^\s*\.env(?:\.\*)?\s*$/m.test(gitignore.content);

			if (ignoresEnv) {
				return [];
			}

			const targetFile =
				gitignore?.normalizedPath ?? envFiles[0]?.normalizedPath ?? ".env";
			return [
				{
					id: "VTP-SEC-003",
					checkId: "dotenv-unignored",
					pillar: "secrets",
					severity: "critical",
					scope: "project",
					file: targetFile,
					line: 1,
					snippet: ".env present without .env entry in .gitignore",
					title: "Live .env file is not protected by .gitignore",
					whyItBreaks:
						"A single `git add .` will commit production secrets straight into your repository history.",
					fixRecipe:
						"Add `.env` and `.env.*` (except `!.env.example`) to `.gitignore` and run `git rm --cached .env` if already tracked.",
				},
			];
		},
	},
];
