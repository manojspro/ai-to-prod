# VibeToProd — Turn Vibe-Coded Builds Into Production-Ready Apps Without Crashing When You Go Live.

[![npm version](https://img.shields.io/npm/v/vibe-to-prod.svg)](https://www.npmjs.com/package/vibe-to-prod)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

Your AI got it working on localhost. **VibeToProd** (`vibe-to-prod`) audits your repo locally, scores production readiness (**0–100**), and guides your agent to add rate limits, input validation, error boundaries, security headers, and graceful shutdown before real users arrive — at **₹0 LLM token cost**.

* **Interactive Browser Playground (100% client-side):** https://ai-utilities.pages.dev/plugins/vibe-to-prod
* **LLM-Friendly Docs (`llms.txt`):** https://ai-utilities.pages.dev/llms/plugins/vibe-to-prod.txt
* **Supported Stacks (v1.0.0):** TypeScript / JavaScript (Next.js, React, Vite, Node.js, Express, Hono, Fastify), Python (FastAPI, Flask), and C# / .NET (ASP.NET Core, Minimal APIs). *(Rust, Go, and Java are queued for v1.1.0.)*

---

## Quick Start (Zero Install)

```bash
# 1. Audit your entire repo and get a 0–100 Prod-Ready Score
npx vibe-to-prod audit

# 2. Audit only git-changed files before pushing or opening a PR
npx vibe-to-prod diff

# 3. Generate a tailored PROD_CHECKLIST.md for your repo's exact gaps
npx vibe-to-prod checklist
```

### Sample Scorecard Output

```text
VibeToProd Audit — Score: 61/100 (Grade D) | BLOCKED
Files: 12 | Findings: 4 critical, 2 high, 4 medium, 0 low

Pillars:
  - Secrets & Env Hygiene                 60/100 (weight 25%)
  - API & Abuse Protection                40/100 (weight 15%)
  - Input Validation & Injection Safety   60/100 (weight 20%)
  - Error Handling & Crash Resilience     60/100 (weight 15%)
  - Security Headers & Auth Guards        90/100 (weight 15%)
  - Deploy & Observability Basics         50/100 (weight 10%)

Findings:
  [CRITICAL] VTP-SEC-001 src/server.ts:4 — Stripe live secret key hardcoded in source
    Snippet: const STRIPE_KEY = "sk_live_51Ab...****";
    Fix:     Rotate this credential immediately, move it to environment variables...
```

---

## Install as an AI Agent Plugin

VibeToProd ships native, conflict-free manifests for every major AI coding agent, bundling the `/vibetoprod` hardening skill, always-on production guardrails (`rules/vibetoprod.md`), and a non-blocking `PostToolUse` hook that immediately alerts your agent if it writes a `CRITICAL` ship blocker.

### Google Antigravity
```bash
agy plugin install [https://github.com/manojspro/vibe-to-prod](https://github.com/manojspro/vibe-to-prod)
```

### Claude Code
```bash
claude plugin marketplace add manojspro/vibe-to-prod
claude plugin install vibe-to-prod@vibe-to-prod
```

### Gemini CLI
```bash
gemini extensions install [https://github.com/manojspro/vibe-to-prod](https://github.com/manojspro/vibe-to-prod)
```

### Universal (`skills.sh` — Cursor, Codex, Windsurf, Copilot & 75+ Agents)
```bash
npx skills add manojspro/vibe-to-prod
```

### Cursor & OpenAI Codex
* **Cursor:** Ships `.cursor-plugin/plugin.json` with `./skills` and `./rules`.
* **OpenAI Codex:** Ships `.codex-plugin/plugin.json` with `./skills`.

---

## 6 Production-Readiness Pillars (21 Deterministic Checks)

| Pillar | Weight | Checks Included |
| :--- | :---: | :--- |
| **1. Secrets & Env Hygiene** | 25% | Hardcoded Stripe/OpenAI/Gemini/AWS/GitHub/JWT/DB credentials (auto-redacted in output), `NEXT_PUBLIC_*` / `VITE_*` browser secret leaks, `.env` missing from `.gitignore` |
| **2. API & Abuse Protection** | 15% | Wildcard CORS (`*` / `AllowAnyOrigin()`) with credentials, missing rate limiting on server/API routes, missing HTTP request body size limits |
| **3. Input Validation & Injection Safety** | 20% | Raw SQL string interpolation (TS template literals, Python f-strings, C# `$"..."` / `FromSqlRaw`), `eval()` / `new Function()` / `exec()` / `shell=True` / unsanitized `dangerouslySetInnerHTML`, unvalidated `req.body` passed directly to DB writes |
| **4. Error Handling & Crash Resilience** | 15% | Empty `catch {}` / `except: pass` blocks, leaked stack traces / `debug=True` / unguarded `UseDeveloperExceptionPage()`, missing React Error Boundary or global backend exception handler, missing graceful shutdown (`SIGTERM` / `lifespan` / `IHostApplicationLifetime`) |
| **5. Security Headers & Auth Guards** | 15% | Disabled TLS verification (`rejectUnauthorized: false`, `verify=False`, `DangerousAcceptAnyServerCertificateValidator`), insecure cookies (`httpOnly: false`, `secure: false`), leftover auth-bypass TODOs, missing HTTP security headers (Helmet / HSTS / CSP) |
| **6. Deploy & Observability Basics** | 10% | Secrets/passwords/tokens printed in logs, hardcoded `DEBUG=true` / `DetailedErrors: true`, missing `/health` or `/api/health` readiness probe, excessive raw `console.log`/`print` noise (`low`) |

### Ship-Blocker Reality Caps
* Any **`CRITICAL`** finding caps the overall score at **64/100 (Grade D)** and sets `shipReady: false` — an app with a leaked API key or SQL injection can never disguise itself with an `A` or `B`.
* Two or more **`HIGH`** findings cap the overall score at **79/100 (Grade C)**.

---

## CLI Reference

```bash
vibe-to-prod audit [paths...]     # Full repo or path audit (default command)
vibe-to-prod diff                 # Audit unstaged, staged, and untracked git changes
vibe-to-prod diff --staged        # Audit staged git changes only
vibe-to-prod diff --base main     # Audit changes relative to a git ref
vibe-to-prod checklist [paths...] # Write a tailored PROD_CHECKLIST.md
vibe-to-prod hook                 # Non-blocking PostToolUse JSON hook (stdin -> stdout)
```

### Flags
| Flag | Default | Description |
| :--- | :--- | :--- |
| `-f, --format <text\|json\|markdown>` | `text` | Report output format |
| `--fail-on <critical\|high\|medium\|low\|none>` | `critical` | Exit code `1` when findings meet or exceed severity |
| `--min-severity <critical\|high\|medium\|low>` | `low` | Filter out findings below this severity |
| `--disable <checkId>` | — | Disable checks by ID or code (comma-separated or repeatable) |
| `-o, --output <file>` | `PROD_CHECKLIST.md` | Output path for `checklist` |
| `--include-tests` | `false` | Include test and fixture files in scan |
| `--no-project-checks` | `false` | Run file-level checks only |

### Configuration (`.vibetoprod.json` & `.vibetoprodignore`)
```json
{
  "disabledChecks": ["noisy-debug-logging"],
  "minSeverity": "medium",
  "ignoreTestFiles": true,
  "ignore": ["generated/**"]
}
```
VibeToProd automatically respects `.gitignore` and `.vibetoprodignore`.

---

## Programmatic API (100% Browser-Safe, Zero Dependencies)

The core engine (`~15 KB` gzipped, zero Node.js imports) runs directly in browsers, edge workers, and Node.js:

```ts
import { auditCode, auditFiles, formatReport, generateChecklistMarkdown } from "vibe-to-prod";

const report = auditCode(
  `app.use(cors({ origin: "*", credentials: true }));`,
  "src/server.ts",
);

console.log(report.score, report.grade, report.shipReady);
console.log(formatReport(report, "text"));
console.log(generateChecklistMarkdown(report));
```

---

## Safety Guarantees & Explicit Non-Goals

* **100% Local & Private:** Zero telemetry, zero network requests, zero API keys — source code never leaves your machine.
* **Read-Only Audit:** Never silently rewrites or mutates your source files. Detected secret values are automatically redacted (`sk_live_51Ab...****`) before printing.
* **Not a DAST Penetration Tester:** VibeToProd runs fast, deterministic static checks locally; it does not probe or attack live servers.
* **Not a Compiler / Full Taint Engine:** Designed for zero-dependency, millisecond feedback with strict comment/string/docstring masking to minimize false positives. Always pair with your type checker, linter, and test suite.

---

## License

MIT © 2026 [Manoj](https://github.com/manojspro)
