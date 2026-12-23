import type {
	FrameworkHint,
	PreparedFile,
	SupportedLanguage,
} from "./types.js";

const EXTENSION_LANGUAGE_MAP: Readonly<Record<string, SupportedLanguage>> = {
	ts: "typescript",
	tsx: "typescript",
	mts: "typescript",
	cts: "typescript",
	js: "javascript",
	jsx: "javascript",
	mjs: "javascript",
	cjs: "javascript",
	py: "python",
	pyw: "python",
	cs: "csharp",
	json: "config",
	yaml: "config",
	yml: "config",
	toml: "config",
	env: "config",
	ini: "config",
};

const CONFIG_BASENAMES = new Set([
	".gitignore",
	".env",
	".env.local",
	".env.production",
	".env.development",
	".env.example",
	".env.sample",
	".env.template",
	"dockerfile",
	"appsettings.json",
	"appsettings.development.json",
	"appsettings.production.json",
]);

export function normalizePath(filePath: string): string {
	return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function getBaseName(normalizedPath: string): string {
	const parts = normalizedPath.split("/");
	return (parts[parts.length - 1] ?? normalizedPath).toLowerCase();
}

export function detectLanguage(filePath: string): SupportedLanguage {
	const normalized = normalizePath(filePath);
	const base = getBaseName(normalized);
	if (CONFIG_BASENAMES.has(base) || base.startsWith(".env.")) {
		return "config";
	}
	const dotIdx = base.lastIndexOf(".");
	if (dotIdx <= 0) {
		return "unknown";
	}
	const ext = base.slice(dotIdx + 1);
	return EXTENSION_LANGUAGE_MAP[ext] ?? "unknown";
}

export function isTestFilePath(filePath: string): boolean {
	const lower = normalizePath(filePath).toLowerCase();
	return (
		/(?:^|\/)(?:__tests__|tests?|spec|specs|fixtures|mocks|e2e)\//.test(
			lower,
		) ||
		/\.(?:test|spec)\.[a-z0-9]+$/.test(lower) ||
		/(?:^|\/)test_[^/]+\.py$/.test(lower) ||
		/_test\.py$/.test(lower) ||
		/(?:^|\/)[^/]*tests?\.cs$/.test(lower)
	);
}

export function isExampleFilePath(filePath: string): boolean {
	const base = getBaseName(normalizePath(filePath));
	return (
		base.includes(".example") ||
		base.includes(".sample") ||
		base.includes(".template") ||
		base.endsWith(".md")
	);
}

export function detectFrameworks(
	files: readonly PreparedFile[],
): readonly FrameworkHint[] {
	const found = new Set<FrameworkHint>();

	for (const file of files) {
		const lowerPath = file.normalizedPath.toLowerCase();
		const text = file.content;

		if (
			/next\.config\./.test(lowerPath) ||
			/from\s+["']next(?:\/|["'])/.test(text) ||
			/\bNextResponse\b/.test(text)
		) {
			found.add("nextjs");
		}
		if (
			file.normalizedPath.endsWith(".tsx") ||
			file.normalizedPath.endsWith(".jsx") ||
			/from\s+["']react["']/.test(text)
		) {
			found.add("react");
		}
		if (
			/vite\.config\./.test(lowerPath) ||
			/\bimport\.meta\.env\.VITE_/.test(text)
		) {
			found.add("vite");
		}
		if (/from\s+["']express["']|require\(["']express["']\)/.test(text)) {
			found.add("express");
		}
		if (
			/from\s+["']hono(?:\/|["'])/.test(text) ||
			/\bnew\s+Hono\s*\(/.test(text)
		) {
			found.add("hono");
		}
		if (/from\s+["']fastify["']|require\(["']fastify["']\)/.test(text)) {
			found.add("fastify");
		}
		if (/from\s+["']@nestjs\//.test(text)) {
			found.add("nestjs");
		}
		if (/from\s+["']@remix-run\//.test(text)) {
			found.add("remix");
		}
		if (/from\s+["']@angular\//.test(text)) {
			found.add("angular");
		}
		if (/svelte\.config\./.test(lowerPath) || /from\s+["']\$app\//.test(text)) {
			found.add("sveltekit");
		}
		if (/astro\.config\./.test(lowerPath)) {
			found.add("astro");
		}
		if (/from\s+["']vue["']/.test(text)) {
			found.add("vuejs");
		}
		if (/\bDeno\.serve\b/.test(text)) {
			found.add("deno");
		}
		if (/\bBun\.serve\b/.test(text)) {
			found.add("bun");
		}
		if (/from\s+fastapi\b|\bFastAPI\s*\(/.test(text)) {
			found.add("fastapi");
		}
		if (/from\s+flask\b|\bFlask\s*\(/.test(text)) {
			found.add("flask");
		}
		if (/from\s+django\b|\bDJANGO_SETTINGS_MODULE\b/.test(text)) {
			found.add("django");
		}
		if (
			/\bWebApplication\.CreateBuilder\b|\bMicrosoft\.AspNetCore\b|\[ApiController\]/.test(
				text,
			)
		) {
			found.add("aspnet");
			found.add("dotnet");
		} else if (file.language === "csharp") {
			found.add("dotnet");
		}
		if (
			(file.language === "typescript" || file.language === "javascript") &&
			/\bprocess\.env\b|\bhttp\.createServer\b|\bapp\.listen\s*\(/.test(text)
		) {
			found.add("node");
		}
	}

	return [...found];
}

export function detectAppSignals(files: readonly PreparedFile[]): {
	readonly hasServerApp: boolean;
	readonly hasFrontendApp: boolean;
	readonly hasLongRunningServer: boolean;
} {
	let hasServerApp = false;
	let hasFrontendApp = false;
	let hasLongRunningServer = false;

	for (const file of files) {
		const text = file.commentMasked;
		const lowerPath = file.normalizedPath.toLowerCase();

		if (
			/\bexpress\s*\(|\bnew\s+Hono\s*\(|\bFastify\s*\(|\bFastAPI\s*\(|\bFlask\s*\(|\bWebApplication\.CreateBuilder\b|\bhttp\.createServer\b|\bDeno\.serve\b|\bBun\.serve\b/.test(
				text,
			) ||
			(/(?:^|\/)api\/.*route\.(?:ts|js)$/.test(lowerPath) &&
				/export\s+(?:async\s+)?function\s+(?:GET|POST|PUT|PATCH|DELETE)\b/.test(
					text,
				)) ||
			/\[ApiController\]|\bapp\.Map(?:Get|Post|Put|Delete|Patch)\s*\(/.test(
				text,
			) ||
			/@app\.(?:get|post|put|delete|patch|route)\s*\(/.test(text) ||
			/\b(?:app|router)\.(?:get|post|put|delete|patch)\s*\(\s*["'`]\//.test(
				text,
			)
		) {
			hasServerApp = true;
		}

		if (
			/\b(?:app|server)\.listen\s*\(|\buvicorn\.run\s*\(|\bapp\.run\s*\(|\bapp\.Run(?:Async)?\s*\(|\bDeno\.serve\b|\bBun\.serve\b/.test(
				text,
			)
		) {
			hasServerApp = true;
			hasLongRunningServer = true;
		}

		if (
			file.normalizedPath.endsWith(".tsx") ||
			file.normalizedPath.endsWith(".jsx") ||
			/from\s+["']react["']|from\s+["']react-dom/.test(text)
		) {
			hasFrontendApp = true;
		}
	}

	return { hasServerApp, hasFrontendApp, hasLongRunningServer };
}
