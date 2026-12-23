import type { SupportedLanguage } from "./types.js";

function pushBlank(out: string[], ch: string): void {
	out.push(ch === "\n" ? "\n" : " ");
}

function isRegexStartContext(lastSigChar: string): boolean {
	return lastSigChar === "" || "(=,:![&|?{};".includes(lastSigChar);
}

function findRegexLiteralEnd(content: string, start: number): number {
	const len = content.length;
	let i = start + 1;
	let inCharClass = false;

	while (i < len) {
		const c = content[i] ?? "";
		if (c === "\n") {
			return -1;
		}
		if (c === "\\") {
			i += 2;
			continue;
		}
		if (c === "[") {
			inCharClass = true;
			i += 1;
			continue;
		}
		if (c === "]" && inCharClass) {
			inCharClass = false;
			i += 1;
			continue;
		}
		if (c === "/" && !inCharClass) {
			return i;
		}
		i += 1;
	}

	return -1;
}

function maskCStyle(
	content: string,
	maskStrings: boolean,
	allowRegexLiterals: boolean,
): string {
	const out: string[] = [];
	const len = content.length;
	let i = 0;
	let lastSigChar = "";

	while (i < len) {
		const ch = content[i] ?? "";
		const next = content[i + 1] ?? "";

		if (ch === "/" && next === "/") {
			while (i < len && content[i] !== "\n") {
				out.push(" ");
				i += 1;
			}
			continue;
		}

		if (ch === "/" && next === "*") {
			out.push(" ", " ");
			i += 2;
			while (i < len) {
				const c = content[i] ?? "";
				const n = content[i + 1] ?? "";
				if (c === "*" && n === "/") {
					out.push(" ", " ");
					i += 2;
					break;
				}
				pushBlank(out, c);
				i += 1;
			}
			continue;
		}

		if (allowRegexLiterals && ch === "/" && isRegexStartContext(lastSigChar)) {
			const regexEnd = findRegexLiteralEnd(content, i);
			if (regexEnd > i) {
				out.push("/");
				for (let j = i + 1; j < regexEnd; j += 1) {
					out.push(maskStrings ? " " : (content[j] ?? ""));
				}
				out.push("/");
				i = regexEnd + 1;
				lastSigChar = "/";
				continue;
			}
		}

		if (ch === '"' || ch === "'" || ch === "`") {
			const quote = ch;
			out.push(quote);
			i += 1;
			while (i < len) {
				const c = content[i] ?? "";
				if (c === "\\") {
					if (maskStrings) {
						pushBlank(out, c);
						if (i + 1 < len) {
							pushBlank(out, content[i + 1] ?? "");
						}
					} else {
						out.push(c);
						if (i + 1 < len) {
							out.push(content[i + 1] ?? "");
						}
					}
					i += 2;
					continue;
				}
				if (c === quote) {
					out.push(quote);
					i += 1;
					break;
				}
				if (c === "\n" && quote !== "`") {
					out.push(c);
					i += 1;
					break;
				}
				if (maskStrings) {
					pushBlank(out, c);
				} else {
					out.push(c);
				}
				i += 1;
			}
			lastSigChar = quote;
			continue;
		}

		out.push(ch);
		if (ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r") {
			lastSigChar = ch;
		}
		i += 1;
	}

	return out.join("");
}

function isAtLineStart(content: string, index: number): boolean {
	let j = index - 1;
	while (j >= 0 && (content[j] === " " || content[j] === "\t")) {
		j -= 1;
	}
	return j < 0 || content[j] === "\n";
}

function maskPython(content: string, maskStrings: boolean): string {
	const out: string[] = [];
	const len = content.length;
	let i = 0;

	while (i < len) {
		const ch = content[i] ?? "";

		if (ch === "#") {
			while (i < len && content[i] !== "\n") {
				out.push(" ");
				i += 1;
			}
			continue;
		}

		if (
			(ch === '"' && content[i + 1] === '"' && content[i + 2] === '"') ||
			(ch === "'" && content[i + 1] === "'" && content[i + 2] === "'")
		) {
			const quote = ch;
			const shouldMask = maskStrings || isAtLineStart(content, i);
			if (shouldMask) {
				out.push(" ", " ", " ");
			} else {
				out.push(quote, quote, quote);
			}
			i += 3;
			while (i < len) {
				const c = content[i] ?? "";
				if (
					c === quote &&
					content[i + 1] === quote &&
					content[i + 2] === quote
				) {
					if (shouldMask) {
						out.push(" ", " ", " ");
					} else {
						out.push(quote, quote, quote);
					}
					i += 3;
					break;
				}
				if (shouldMask) {
					pushBlank(out, c);
				} else {
					out.push(c);
				}
				i += 1;
			}
			continue;
		}

		if (ch === '"' || ch === "'") {
			const quote = ch;
			out.push(quote);
			i += 1;
			while (i < len) {
				const c = content[i] ?? "";
				if (c === "\\") {
					if (maskStrings) {
						pushBlank(out, c);
						if (i + 1 < len) {
							pushBlank(out, content[i + 1] ?? "");
						}
					} else {
						out.push(c);
						if (i + 1 < len) {
							out.push(content[i + 1] ?? "");
						}
					}
					i += 2;
					continue;
				}
				if (c === quote || c === "\n") {
					out.push(c);
					i += 1;
					break;
				}
				if (maskStrings) {
					pushBlank(out, c);
				} else {
					out.push(c);
				}
				i += 1;
			}
			continue;
		}

		out.push(ch);
		i += 1;
	}

	return out.join("");
}

export function maskSource(
	content: string,
	language: SupportedLanguage,
): { readonly commentMasked: string; readonly codeMasked: string } {
	if (language === "python") {
		return {
			commentMasked: maskPython(content, false),
			codeMasked: maskPython(content, true),
		};
	}
	if (language === "typescript" || language === "javascript") {
		return {
			commentMasked: maskCStyle(content, false, true),
			codeMasked: maskCStyle(content, true, true),
		};
	}
	if (language === "csharp") {
		return {
			commentMasked: maskCStyle(content, false, false),
			codeMasked: maskCStyle(content, true, false),
		};
	}
	return {
		commentMasked: content,
		codeMasked: content,
	};
}

export function getLineNumber(content: string, offset: number): number {
	let line = 1;
	const end = Math.min(offset, content.length);
	for (let i = 0; i < end; i += 1) {
		if (content[i] === "\n") {
			line += 1;
		}
	}
	return line;
}

export function getTrimmedLine(
	lines: readonly string[],
	lineNumber: number,
): string {
	const raw = lines[lineNumber - 1] ?? "";
	const trimmed = raw.trim();
	return trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed;
}

export function redactSecretInLine(line: string): string {
	return line
		.replace(
			/\b(sk_live_|sk-proj-|sk-|AIzaSy|AKIA|ghp_|gho_|ghs_|ghr_)([A-Za-z0-9_-]{4})[A-Za-z0-9_-]{6,}\b/g,
			"$1$2...****",
		)
		.replace(
			/(\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s"'`]+:)([^@\s"'`]{4,})(@)/gi,
			"$1****$3",
		)
		.replace(
			/((?:jwt_?secret|api_?key|secret_?key|private_?key|auth_?secret|signing_?key)\s*[:=]\s*["'`])([A-Za-z0-9/+_=.-]{4})[A-Za-z0-9/+_=.-]{8,}(["'`])/gi,
			"$1$2...****$3",
		);
}
