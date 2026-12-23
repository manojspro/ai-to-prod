import { describe, expect, it } from "vitest";
import { auditCode, auditFiles } from "../src/index.js";
import { FAKE_STRIPE_KEY, FAKE_STRIPE_PLACEHOLDER } from "./test-secrets.js";

describe("adversarial false-positive immunity", () => {
	it("ignores secrets, SQL, eval, TLS bypass, and CORS mentioned inside comments and docstrings", () => {
		const tsComments = `
			// Never hardcode ${FAKE_STRIPE_KEY} or eval(x)
			/*
			 * Example bad pattern: rejectUnauthorized: false
			 * app.use(cors({ origin: "*", credentials: true }));
			 * const q = \`SELECT * FROM users WHERE id = \${id}\`;
			 */
			export const ok = true;
		`;
		expect(auditCode(tsComments, "src/docs.ts").findings).toHaveLength(0);

		const pyComments = `
			# Never use verify=False or eval(user_input) or subprocess.run(cmd, shell=True)
			"""
			Bad example:
			${FAKE_STRIPE_KEY}
			app.run(debug=True)
			"""
			def greet(name: str) -> str:
			    return f"Hello {name}"
		`;
		expect(auditCode(pyComments, "api/docs.py").findings).toHaveLength(0);

		const csComments = `
			// Avoid DangerousAcceptAnyServerCertificateValidator and AllowAnyOrigin()
			/* var q = $"SELECT * FROM Users WHERE Id = {id}"; */
			public static class MathUtil { public static int Add(int a, int b) => a + b; }
		`;
		expect(auditCode(csComments, "MathUtil.cs").findings).toHaveLength(0);
	});

	it("ignores code-like patterns inside normal string literals and help text", () => {
		const helpText = `
			export const HELP = [
				"Remove rejectUnauthorized: false and DangerousAcceptAnyServerCertificateValidator",
				"Replace AllowAnyOrigin() with an explicit allowlist",
				"Do not use eval() or innerHTML = userText",
				"Avoid httpOnly: false on cookies",
			];
			console.log("Password updated successfully");
		`;
		expect(auditCode(helpText, "src/help.ts").findings).toHaveLength(0);
	});

	it("ignores placeholder secrets, env lookups, .env.example, and appsettings.Development.json", () => {
		const report = auditFiles([
			{
				path: ".env.example",
				content: `STRIPE_KEY=${FAKE_STRIPE_PLACEHOLDER}\nDEBUG=true\n`,
			},
			{
				path: "appsettings.Development.json",
				content: '{ "DetailedErrors": true }',
			},
			{
				path: "src/config.ts",
				content: [
					'const key = process.env.STRIPE_KEY ?? "YOUR_STRIPE_KEY_HERE";',
					'const jwt_secret = "changeme_placeholder_secret_1234";',
					"const api = process.env.OPENAI_API_KEY;",
				].join("\n"),
			},
			{
				path: "api/config.py",
				content:
					'api_key = os.environ["OPENAI_API_KEY"]\nsecret_key = "example_dummy_secret_value"',
			},
			{
				path: "Config.cs",
				content: 'var s = builder.Configuration["Jwt:Secret"];',
			},
		]);
		expect(report.findings).toHaveLength(0);
		expect(report.score).toBe(100);
	});

	it("respects safe parameterized SQL, DOMPurify, validated payloads, and dev-guarded helpers", () => {
		const tsSafe = `
			import { z } from "zod";
			const schema = z.object({ name: z.string() });
			export async function handler(req: any, res: any) {
				const parsed = schema.safeParse(req.body);
				const q = Prisma.sql\`SELECT * FROM users WHERE id = \${req.params.id}\`;
				const cleanHtml = DOMPurify.sanitize(req.body.html);
				res.cookie("sid", "abc", { httpOnly: true, secure: process.env.NODE_ENV === "production" });
				try {
					await db.user.create({ data: req.body });
				} catch (err) {
					// Intentionally ignored after fallback
				}
				return { parsed, q, cleanHtml };
			}
		`;
		expect(
			auditCode(tsSafe, "src/safe.ts", { includeProjectChecks: false })
				.findings,
		).toHaveLength(0);

		const csSafe = `
			if (app.Environment.IsDevelopment()) {
				app.UseDeveloperExceptionPage();
			}
		`;
		expect(
			auditCode(csSafe, "Program.cs", { includeProjectChecks: false }).findings,
		).toHaveLength(0);

		const cliNoisy = Array.from(
			{ length: 8 },
			(_, i) => `console.log("line ${i}");`,
		).join("\n");
		expect(auditCode(cliNoisy, "src/cli/printer.ts").findings).toHaveLength(0);
	});

	it("scores fully hardened Next.js, Python FastAPI, and C# ASP.NET Core apps 100/100", () => {
		const nextApp = auditFiles([
			{ path: ".gitignore", content: ".env\nnode_modules/\n" },
			{
				path: "next.config.ts",
				content:
					"export default { headers: () => [{ key: 'Strict-Transport-Security', value: 'max-age=63072000' }] };",
			},
			{
				path: "app/error.tsx",
				content:
					"export default function ErrorPage() { return <div>Error</div>; }",
			},
			{
				path: "app/api/health/route.ts",
				content:
					"import { NextResponse } from 'next/server'; export function GET() { return NextResponse.json({ ok: true }); }",
			},
			{
				path: "app/api/users/route.ts",
				content: `
					import { NextResponse } from "next/server";
					import { Ratelimit } from "@upstash/ratelimit";
					import { z } from "zod";
					export async function POST(req: Request) {
						try {
							const data = z.object({ email: z.string().email() }).parse(await req.json());
							return NextResponse.json({ ok: true, email: data.email });
						} catch (err) {
							console.error("failed", err);
							return NextResponse.json({ error: "bad_request" }, { status: 400 });
						}
					}
					export function onError() { /* app.onError equivalent */ }
				`,
			},
			{
				path: "src/errors.ts",
				content: "export const register = (app: any) => app.onError(() => {});",
			},
		]);
		expect(nextApp.score).toBe(100);
		expect(nextApp.grade).toBe("A");
		expect(nextApp.shipReady).toBe(true);

		const fastApi = auditFiles([
			{
				path: "api/main.py",
				content: `
					from fastapi import FastAPI
					from slowapi import Limiter
					from pydantic import BaseModel

					app = FastAPI(lifespan=lifespan)

					@app.exception_handler(Exception)
					async def handle_err(request, exc):
					    return {"error": "internal"}

					@app.middleware("http")
					async def add_headers(request, call_next):
					    resp = await call_next(request)
					    resp.headers["X-Content-Type-Options"] = "nosniff"
					    return resp

					@app.get("/health")
					async def health():
					    return {"ok": True}
				`,
			},
		]);
		expect(fastApi.score).toBe(100);
		expect(fastApi.shipReady).toBe(true);

		const aspNet = auditFiles([
			{
				path: "Program.cs",
				content: `
					var builder = WebApplication.CreateBuilder(args);
					builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 1_048_576);
					builder.Services.AddRateLimiter();
					builder.Services.AddHealthChecks();
					var app = builder.Build();
					app.UseExceptionHandler("/error");
					app.UseHsts();
					app.UseRateLimiter();
					app.MapHealthChecks("/health");
					app.Lifetime.ApplicationStopping.Register(() => {});
					app.Run();
				`,
			},
		]);
		expect(aspNet.score).toBe(100);
		expect(aspNet.shipReady).toBe(true);
	});

	it("never crashes on binary, oversized, minified, or test files and honors AuditOptions", () => {
		const report = auditFiles([
			{ path: "src/bin.ts", content: "const x = 1;\0binary" },
			{ path: "src/minified.js", content: "a".repeat(9_000) },
			{ path: "src/huge.ts", content: "x\n".repeat(300_000) },
			{
				path: "tests/fake.test.ts",
				content: `const k = "${FAKE_STRIPE_KEY}";`,
			},
		]);
		expect(report.filesScanned).toBe(0);
		expect(report.findings).toHaveLength(0);

		const withTests = auditFiles(
			[
				{
					path: "tests/fake.test.ts",
					content: `const k = "${FAKE_STRIPE_KEY}";`,
				},
			],
			{ ignoreTestFiles: false },
		);
		expect(withTests.findings).toHaveLength(1);

		const disabled = auditFiles(
			[
				{
					path: "src/a.ts",
					content: `const k = "${FAKE_STRIPE_KEY}";`,
				},
			],
			{ disabledChecks: ["hardcoded-secret"] },
		);
		expect(disabled.findings).toHaveLength(0);

		const filtered = auditCode("try { a(); } catch {}", "src/b.ts", {
			minSeverity: "critical",
			includeProjectChecks: false,
		});
		expect(filtered.findings).toHaveLength(0);
	});
});
