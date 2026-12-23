import { getLineNumber, getTrimmedLine } from "../core/mask.js";
import type { ProdCheck, ProdFinding } from "../core/types.js";

const VALIDATOR_SIGNALS =
	/\b(?:zod|z\.object|safeParse|valibot|joi\.object|yup\.object|class-validator|ajv|pydantic|BaseModel|FluentValidation|AddValidation|ModelState\.IsValid)\b/;

export const VALIDATION_CHECKS: readonly ProdCheck[] = [
	{
		id: "raw-sql-interpolation",
		code: "ATP-VAL-001",
		pillar: "validation",
		defaultSeverity: "critical",
		scope: "file",
		title: "Raw SQL query built with string interpolation",
		languages: ["typescript", "javascript", "python", "csharp"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const text = file.commentMasked;
			const patterns: RegExp[] = [];

			if (file.language === "typescript" || file.language === "javascript") {
				patterns.push(
					/`[^`]{0,300}\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^`]{0,300}\$\{[^}]+\}[^`]{0,200}`/gi,
				);
			} else if (file.language === "python") {
				patterns.push(
					/\bf["'][^"']{0,300}\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^"']{0,300}\{[^}]+\}[^"']{0,200}["']/gi,
				);
			} else if (file.language === "csharp") {
				patterns.push(
					/\$@?"[^"]{0,300}\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^"]{0,300}\{[^}]+\}[^"]{0,200}"/gi,
					/\bFromSqlRaw\s*\(\s*\$@?"/g,
				);
			}

			const seenLines = new Set<number>();
			for (const pattern of patterns) {
				for (const match of text.matchAll(pattern)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(text, offset);
					if (seenLines.has(line)) {
						continue;
					}
					const rawLine = getTrimmedLine(file.lines, line);
					if (/\b(?:Prisma\.sql|sql`)/.test(rawLine)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "ATP-VAL-001",
						checkId: "raw-sql-interpolation",
						pillar: "validation",
						severity: "critical",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: rawLine,
						title:
							"SQL query interpolates variables directly (SQL injection risk)",
						whyItBreaks:
							"Interpolating user-controlled values directly into SQL lets attackers bypass authentication, dump entire tables, or drop data.",
						fixRecipe:
							"Switch to parameterized queries (`$1` / `?` bindings), ORM query builders, or EF Core `FromSqlInterpolated(...)` instead of string interpolation.",
					});
				}
			}

			return findings;
		},
	},
	{
		id: "unsafe-eval-or-html",
		code: "ATP-VAL-002",
		pillar: "validation",
		defaultSeverity: "critical",
		scope: "file",
		title: "Dangerous dynamic code execution or unsanitized HTML injection",
		languages: ["typescript", "javascript", "python"],
		runFile(file) {
			const findings: ProdFinding[] = [];
			const text = file.codeMasked;
			const checks: { readonly label: string; readonly regex: RegExp }[] = [];

			if (file.language === "typescript" || file.language === "javascript") {
				checks.push(
					{ label: "Dynamic eval() execution", regex: /\beval\s*\(/g },
					{
						label: "Dynamic new Function() execution",
						regex: /\bnew\s+Function\s*\(/g,
					},
					{
						label: "Unsanitized dangerouslySetInnerHTML",
						regex: /\bdangerouslySetInnerHTML\b/g,
					},
					{ label: "Direct innerHTML assignment", regex: /\.innerHTML\s*=/g },
				);
			} else if (file.language === "python") {
				checks.push(
					{ label: "Dynamic Python eval()", regex: /\beval\s*\(/g },
					{ label: "Dynamic Python exec()", regex: /\bexec\s*\(/g },
					{
						label: "subprocess call with shell=True",
						regex: /\bsubprocess\.\w+\s*\([^)\n]{0,200}\bshell\s*=\s*True/g,
					},
				);
			}

			const seenLines = new Set<number>();
			for (const entry of checks) {
				for (const match of text.matchAll(entry.regex)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(text, offset);
					if (seenLines.has(line)) {
						continue;
					}
					const rawLine = getTrimmedLine(file.lines, line);
					if (/DOMPurify\.sanitize|sanitizeHtml/.test(rawLine)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "ATP-VAL-002",
						checkId: "unsafe-eval-or-html",
						pillar: "validation",
						severity: "critical",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: rawLine,
						title: `${entry.label} detected`,
						whyItBreaks:
							"Executing dynamic strings or injecting unsanitized HTML opens Remote Code Execution (RCE), command injection, or Cross-Site Scripting (XSS) attacks.",
						fixRecipe:
							"Replace eval/exec/shell=True with structured parsers or argument arrays (`shell=False`), and sanitize HTML with DOMPurify or render safe React JSX.",
					});
				}
			}

			return findings;
		},
	},
	{
		id: "unvalidated-request-body",
		code: "ATP-VAL-003",
		pillar: "validation",
		defaultSeverity: "high",
		scope: "file",
		title:
			"Raw request body passed directly to database write without validation",
		languages: ["typescript", "javascript", "python"],
		runFile(file) {
			if (VALIDATOR_SIGNALS.test(file.commentMasked)) {
				return [];
			}
			const findings: ProdFinding[] = [];
			const text = file.codeMasked;
			const patterns = [
				/\.(?:create|insert|insertOne|insertMany|update|updateOne|upsert)\s*\(\s*(?:\{\s*data\s*:\s*)?(?:req\.body|await\s+req\.json\(\)|request\.json\b)/g,
				/\bdata\s*:\s*(?:req\.body|await\s+req\.json\(\))/g,
			];

			const seenLines = new Set<number>();
			for (const pattern of patterns) {
				for (const match of text.matchAll(pattern)) {
					const offset = match.index ?? 0;
					const line = getLineNumber(text, offset);
					if (seenLines.has(line)) {
						continue;
					}
					seenLines.add(line);
					findings.push({
						id: "ATP-VAL-003",
						checkId: "unvalidated-request-body",
						pillar: "validation",
						severity: "high",
						scope: "file",
						file: file.normalizedPath,
						line,
						snippet: getTrimmedLine(file.lines, line),
						title:
							"Unvalidated request body passed directly into persistence layer",
						whyItBreaks:
							'Mass-assignment attacks let callers inject unexpected fields (like `role: "admin"` or `isPaid: true`) and trigger uncaught 500 errors on malformed payloads.',
						fixRecipe:
							"Validate and explicitly pick allowed fields with Zod / Valibot (TS/JS), Pydantic models (Python), or typed DTOs + validation (ASP.NET Core) before writing to the database.",
					});
				}
			}

			return findings;
		},
	},
];
