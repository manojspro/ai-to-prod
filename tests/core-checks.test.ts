import { describe, expect, it } from "vitest";
import {
	auditCode,
	auditFiles,
	CHECKS,
	computeScores,
	detectFrameworks,
	detectLanguage,
	formatReport,
	generateChecklistMarkdown,
	PACKAGE_NAME,
	PILLARS,
	redactSecretInLine,
	scoreToGrade,
	VERSION,
} from "../src/index.js";
import {
	FAKE_AWS_KEY,
	FAKE_GEMINI_KEY,
	FAKE_GITHUB_TOKEN,
	FAKE_OPENAI_KEY,
	FAKE_STRIPE_KEY,
} from "./test-secrets.js";

describe("core metadata, language & framework detection", () => {
	it("exposes package metadata, 6 pillars summing to 100%, and 21 checks", () => {
		expect(PACKAGE_NAME).toBe("vibe-to-prod");
		expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
		expect(PILLARS).toHaveLength(6);
		expect(PILLARS.reduce((sum, p) => sum + p.weight, 0)).toBe(100);
		expect(CHECKS).toHaveLength(21);
	});

	it("detects supported languages and config files accurately", () => {
		expect(detectLanguage("src/app.tsx")).toBe("typescript");
		expect(detectLanguage("server.mjs")).toBe("javascript");
		expect(detectLanguage("api/main.py")).toBe("python");
		expect(detectLanguage("Program.cs")).toBe("csharp");
		expect(detectLanguage(".env.production")).toBe("config");
		expect(detectLanguage(".gitignore")).toBe("config");
		expect(detectLanguage("README")).toBe("unknown");
		expect(detectLanguage("logo.png")).toBe("unknown");
	});

	it("detects web and backend frameworks across ecosystems", () => {
		const report = auditFiles([
			{
				path: "next.config.ts",
				content: "import { NextResponse } from 'next/server';",
			},
			{
				path: "vite.config.ts",
				content: "const x = import.meta.env.VITE_APP_NAME;",
			},
			{
				path: "src/App.tsx",
				content: "import React from 'react'; export const App = () => null;",
			},
			{
				path: "src/hono.ts",
				content: "import { Hono } from 'hono'; const h = new Hono();",
			},
			{ path: "src/fastify.ts", content: "import Fastify from 'fastify';" },
			{
				path: "src/nest.ts",
				content: "import { Module } from '@nestjs/common';",
			},
			{
				path: "src/remix.ts",
				content: "import { json } from '@remix-run/node';",
			},
			{
				path: "src/ng.ts",
				content: "import { Component } from '@angular/core';",
			},
			{
				path: "svelte.config.js",
				content: "import { page } from '$app/stores';",
			},
			{ path: "astro.config.mjs", content: "export default {};" },
			{ path: "src/vue.ts", content: "import { ref } from 'vue';" },
			{ path: "src/deno.ts", content: "Deno.serve(() => new Response('ok'));" },
			{
				path: "src/bun.ts",
				content: "Bun.serve({ fetch: () => new Response('ok') });",
			},
			{
				path: "api/django_app.py",
				content: "from django.conf import settings",
			},
			{
				path: "api/flask_app.py",
				content: "from flask import Flask\napp = Flask(__name__)",
			},
			{
				path: "api/fastapi_app.py",
				content: "from fastapi import FastAPI\napp = FastAPI()",
			},
			{
				path: "Api/Program.cs",
				content: "var b = WebApplication.CreateBuilder(args);",
			},
		]);

		expect(report.frameworks).toEqual(
			expect.arrayContaining([
				"nextjs",
				"vite",
				"react",
				"hono",
				"fastify",
				"nestjs",
				"remix",
				"angular",
				"sveltekit",
				"astro",
				"vuejs",
				"deno",
				"bun",
				"django",
				"flask",
				"fastapi",
				"aspnet",
				"dotnet",
			]),
		);
		expect(detectFrameworks([])).toEqual([]);
	});
});

describe("Pillar 1 — Secrets & Env Hygiene", () => {
	it("detects hardcoded keys and redacts them in findings", () => {
		const code = [
			`const stripe = "${FAKE_STRIPE_KEY}";`,
			`const openai = "${FAKE_OPENAI_KEY}";`,
			`const gemini = "${FAKE_GEMINI_KEY}";`,
			`const aws = "${FAKE_AWS_KEY}";`,
			`const gh = "${FAKE_GITHUB_TOKEN}";`,
			'const db = "postgres://admin:SuperSecretPass123@db.internal:5432/app";',
			'const jwt_secret = "my_ultra_secret_signing_key_987654321";',
		].join("\n");

		const report = auditCode(code, "src/secrets.ts");
		const secFindings = report.findings.filter(
			(f) => f.checkId === "hardcoded-secret",
		);

		expect(secFindings).toHaveLength(7);
		for (const finding of secFindings) {
			expect(finding.severity).toBe("critical");
			expect(finding.snippet).not.toContain("SuperSecretPass123");
			expect(finding.snippet).not.toContain("OpQrStUvWxYz");
			expect(finding.snippet).toContain("****");
		}
		expect(redactSecretInLine(FAKE_STRIPE_KEY)).toBe("sk_live_51Ab...****");
	});

	it("catches NEXT_PUBLIC_ and VITE_ client-exposed secrets", () => {
		const report = auditCode(
			"const s = process.env.NEXT_PUBLIC_STRIPE_SECRET;\nconst d = import.meta.env.VITE_DATABASE_URL;",
			"src/env.ts",
		);
		const exposed = report.findings.filter(
			(f) => f.checkId === "client-exposed-secret",
		);
		expect(exposed).toHaveLength(2);
		expect(exposed[0]?.severity).toBe("critical");
	});

	it("flags .env present without .gitignore rule and clears when ignored", () => {
		const unignored = auditFiles([
			{ path: ".env", content: "PORT=3000\n" },
			{ path: ".gitignore", content: "node_modules/\n" },
		]);
		expect(
			unignored.findings.some((f) => f.checkId === "dotenv-unignored"),
		).toBe(true);

		const ignored = auditFiles([
			{ path: ".env", content: "PORT=3000\n" },
			{ path: ".gitignore", content: "node_modules/\n.env\n" },
		]);
		expect(ignored.findings.some((f) => f.checkId === "dotenv-unignored")).toBe(
			false,
		);
	});
});

describe("Pillar 2 — API & Abuse Protection", () => {
	it("distinguishes wildcard CORS with credentials (critical) vs without (high)", () => {
		const criticalTs = auditCode(
			'app.use(cors({ origin: "*", credentials: true }));',
			"src/cors.ts",
			{ includeProjectChecks: false },
		);
		expect(criticalTs.findings[0]?.checkId).toBe("cors-wildcard-credentials");
		expect(criticalTs.findings[0]?.severity).toBe("critical");

		const highOnly = auditCode(
			'res.setHeader("Access-Control-Allow-Origin", "*");',
			"src/cors2.ts",
			{ includeProjectChecks: false },
		);
		expect(highOnly.findings[0]?.severity).toBe("high");

		const criticalPy = auditCode(
			'app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True)',
			"api/main.py",
			{ includeProjectChecks: false },
		);
		expect(criticalPy.findings[0]?.severity).toBe("critical");

		const criticalCs = auditCode(
			"builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.AllowAnyOrigin().AllowCredentials()));",
			"Program.cs",
			{ includeProjectChecks: false },
		);
		expect(criticalCs.findings[0]?.severity).toBe("critical");
	});

	it("detects missing rate limiting and body size limit on server apps", () => {
		const report = auditCode(
			'import express from "express";\nconst app = express();\napp.use(express.json());\napp.get("/items", (req, res) => res.json([]));',
			"src/server.ts",
		);
		const ids = report.findings.map((f) => f.checkId);
		expect(ids).toContain("missing-rate-limit");
		expect(ids).toContain("missing-body-limit");
	});
});

describe("Pillar 3 — Input Validation & Injection Safety", () => {
	it("catches SQL interpolation in TS, Python, and C#", () => {
		const tsSql = [
			"const sqlText = `SELECT * FROM users WHERE id = $",
			"{id}`;",
		].join("");
		const ts = auditCode(tsSql, "src/db.ts");
		const py = auditCode(
			'q = f"DELETE FROM orders WHERE id = {order_id}"',
			"api/db.py",
		);
		const cs = auditCode(
			'var rows = ctx.Users.FromSqlRaw($"SELECT * FROM Users WHERE Id = {id}");',
			"Repo.cs",
		);

		expect(ts.findings.some((f) => f.checkId === "raw-sql-interpolation")).toBe(
			true,
		);
		expect(py.findings.some((f) => f.checkId === "raw-sql-interpolation")).toBe(
			true,
		);
		expect(cs.findings.some((f) => f.checkId === "raw-sql-interpolation")).toBe(
			true,
		);
	});

	it("catches eval, new Function, dangerouslySetInnerHTML, innerHTML, Python exec and shell=True", () => {
		const ts = auditCode(
			[
				"eval(userInput);",
				"const fn = new Function(code);",
				"el.innerHTML = html;",
				"const view = <div dangerouslySetInnerHTML={{ __html: html }} />;",
			].join("\n"),
			"src/unsafe.tsx",
			{ includeProjectChecks: false },
		);
		expect(
			ts.findings.filter((f) => f.checkId === "unsafe-eval-or-html"),
		).toHaveLength(4);

		const py = auditCode(
			["eval(expr)", "exec(script)", "subprocess.run(cmd, shell=True)"].join(
				"\n",
			),
			"api/exec.py",
			{ includeProjectChecks: false },
		);
		expect(
			py.findings.filter((f) => f.checkId === "unsafe-eval-or-html"),
		).toHaveLength(3);
	});

	it("catches unvalidated req.body passed straight to DB writes", () => {
		const report = auditCode(
			"export async function createUser(req, res) { await db.user.create({ data: req.body }); }",
			"src/users.ts",
			{ includeProjectChecks: false },
		);
		expect(
			report.findings.some((f) => f.checkId === "unvalidated-request-body"),
		).toBe(true);
	});
});

describe("Pillar 4 — Error Handling & Crash Resilience", () => {
	it("catches empty catch/except blocks and dev stack traces in prod", () => {
		const ts = auditCode(
			"try { run(); } catch (err) {}\napp.get('/e', (req, res) => res.json({ stack: err.stack }));",
			"src/err.ts",
			{ includeProjectChecks: false },
		);
		expect(ts.findings.map((f) => f.checkId)).toEqual(
			expect.arrayContaining(["empty-catch-block", "dev-errors-in-prod"]),
		);

		const py = auditCode(
			"try:\n    work()\nexcept Exception:\n    pass\napp.run(debug=True)",
			"api/app.py",
			{ includeProjectChecks: false },
		);
		expect(py.findings.map((f) => f.checkId)).toEqual(
			expect.arrayContaining(["empty-catch-block", "dev-errors-in-prod"]),
		);

		const cs = auditCode(
			'app.UseDeveloperExceptionPage();\napp.MapGet("/x", () => Results.Problem(ex.ToString()));',
			"Program.cs",
			{ includeProjectChecks: false },
		);
		expect(
			cs.findings.filter((f) => f.checkId === "dev-errors-in-prod"),
		).toHaveLength(2);
	});

	it("flags missing error boundaries and graceful shutdown when app signals exist", () => {
		const fullStack = auditFiles([
			{
				path: "src/App.tsx",
				content: "import React from 'react'; export const App = () => <main/>;",
			},
			{
				path: "src/server.ts",
				content:
					"import express from 'express'; const app = express(); app.listen(3000);",
			},
		]);
		const ids = fullStack.findings.map((f) => f.checkId);
		expect(ids).toContain("missing-error-boundary");
		expect(ids).toContain("missing-graceful-shutdown");
	});
});

describe("Pillar 5 & 6 — Security Headers, Auth Guards & Observability", () => {
	it("catches TLS bypass, insecure cookies, and auth bypass TODOs across stacks", () => {
		const ts = auditCode(
			[
				"const agent = new https.Agent({ rejectUnauthorized: false });",
				'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
				"res.cookie('sid', token, { httpOnly: false, secure: false });",
				"// TODO: bypass auth for demo",
			].join("\n"),
			"src/auth.ts",
			{ includeProjectChecks: false },
		);
		expect(ts.findings.map((f) => f.checkId)).toEqual(
			expect.arrayContaining([
				"tls-verify-disabled",
				"insecure-cookie",
				"auth-bypass-todo",
			]),
		);

		const py = auditCode(
			[
				"requests.get(url, verify=False)",
				"response.set_cookie('sid', val, httponly=False, secure=False)",
				"# TODO: add auth before launch",
			].join("\n"),
			"api/auth.py",
			{ includeProjectChecks: false },
		);
		expect(py.findings.map((f) => f.checkId)).toEqual(
			expect.arrayContaining([
				"tls-verify-disabled",
				"insecure-cookie",
				"auth-bypass-todo",
			]),
		);

		const cs = auditCode(
			[
				"handler.ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator;",
				"var c = new CookieOptions { HttpOnly = false, Secure = false };",
				"[AllowAnonymous] // temp bypass",
			].join("\n"),
			"AuthController.cs",
			{ includeProjectChecks: false },
		);
		expect(cs.findings.map((f) => f.checkId)).toEqual(
			expect.arrayContaining([
				"tls-verify-disabled",
				"insecure-cookie",
				"auth-bypass-todo",
			]),
		);
	});

	it("catches secrets in logs, hardcoded DEBUG=true, missing /health, and noisy debug logs", () => {
		const ts = auditCode(
			[
				"import express from 'express';",
				"const app = express();",
				"console.log('user login', password);",
				"console.log('step 1');",
				"console.log('step 2');",
				"console.log('step 3');",
				"console.log('step 4');",
				"console.log('step 5');",
				"app.get('/users', (req, res) => res.json([]));",
			].join("\n"),
			"src/app.ts",
		);
		expect(ts.findings.map((f) => f.checkId)).toEqual(
			expect.arrayContaining([
				"secret-in-logs",
				"missing-health-probe",
				"missing-security-headers",
				"noisy-debug-logging",
			]),
		);

		const cfg = auditFiles([
			{ path: ".env", content: "DEBUG=true\n" },
			{ path: ".gitignore", content: ".env\n" },
			{ path: "appsettings.json", content: '{ "DetailedErrors": true }' },
			{
				path: "api/config.py",
				content: "app.debug = True\nprint(f'key={api_key}')",
			},
		]);
		expect(
			cfg.findings.filter((f) => f.checkId === "debug-mode-enabled"),
		).toHaveLength(3);
		expect(cfg.findings.some((f) => f.checkId === "secret-in-logs")).toBe(true);
	});
});

describe("scoring math, caps, checklist & formatters", () => {
	it("maps grades and enforces critical/high reality caps", () => {
		expect(scoreToGrade(95)).toBe("A");
		expect(scoreToGrade(85)).toBe("B");
		expect(scoreToGrade(70)).toBe("C");
		expect(scoreToGrade(55)).toBe("D");
		expect(scoreToGrade(30)).toBe("F");

		const oneCritical = computeScores([
			{
				id: "VTP-OPS-001",
				checkId: "secret-in-logs",
				pillar: "deploy-observability",
				severity: "critical",
				scope: "file",
				file: "a.ts",
				line: 1,
				snippet: "console.log(password)",
				title: "t",
				whyItBreaks: "w",
				fixRecipe: "f",
			},
		]);
		expect(oneCritical.score).toBe(64);
		expect(oneCritical.grade).toBe("D");
		expect(oneCritical.shipReady).toBe(false);

		const twoHighs = computeScores([
			{
				id: "VTP-OPS-002",
				checkId: "debug-mode-enabled",
				pillar: "deploy-observability",
				severity: "high",
				scope: "file",
				file: "a.ts",
				line: 1,
				snippet: "DEBUG=true",
				title: "t",
				whyItBreaks: "w",
				fixRecipe: "f",
			},
			{
				id: "VTP-RES-001",
				checkId: "empty-catch-block",
				pillar: "resilience",
				severity: "high",
				scope: "file",
				file: "b.ts",
				line: 2,
				snippet: "catch {}",
				title: "t",
				whyItBreaks: "w",
				fixRecipe: "f",
			},
		]);
		expect(twoHighs.score).toBe(79);
		expect(twoHighs.grade).toBe("C");
		expect(twoHighs.shipReady).toBe(false);

		const oneLow = computeScores([
			{
				id: "VTP-OPS-004",
				checkId: "noisy-debug-logging",
				pillar: "deploy-observability",
				severity: "low",
				scope: "file",
				file: "c.ts",
				line: 1,
				snippet: "6 logs",
				title: "t",
				whyItBreaks: "w",
				fixRecipe: "f",
			},
		]);
		expect(oneLow.score).toBe(100);
		expect(oneLow.shipReady).toBe(true);
	});

	it("renders text, json, and markdown checklists for both clean and blocked repos", () => {
		const clean = auditCode(
			"export const add = (a: number, b: number) => a + b;",
			"src/math.ts",
		);
		expect(formatReport(clean, "text")).toContain(
			"No production issues found.",
		);
		expect(generateChecklistMarkdown(clean)).toContain("## All Clear");

		const dirty = auditCode(
			`const k = "${FAKE_STRIPE_KEY}";\ntry { a(); } catch {}`,
			"src/dirty.ts",
		);
		const json = JSON.parse(formatReport(dirty, "json"));
		expect(json.summary.critical).toBe(1);
		const md = formatReport(dirty, "markdown");
		expect(md).toContain("Ship Blockers (CRITICAL");
		expect(md).toContain("High Priority Hardening (HIGH)");
	});
});
