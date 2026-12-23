---
trigger: always_on
---

# AI To Prod — Production Hardening Guardrails

When writing or modifying application code (TypeScript, JavaScript, Python, or C#), follow these production safety invariants:

1. **Zero Hardcoded Secrets:** Never write real API keys, JWT secrets, or database passwords in source files. Never expose server secrets via `NEXT_PUBLIC_*` or `VITE_*`. Ensure `.env` is listed in `.gitignore`.
2. **Safe CORS & Abuse Limits:** Never combine wildcard CORS (`*` / `AllowAnyOrigin()`) with credentials. Protect public/auth endpoints with rate limiting and explicit request body size caps.
3. **Validate & Parameterize Inputs:** Always validate request payloads (Zod, Valibot, Pydantic, or DTO validation) before DB writes. Never build SQL queries via string interpolation—always use parameterized queries. Avoid `eval()`, `exec()`, `shell=True`, and unsanitized `dangerouslySetInnerHTML`.
4. **Resilient Error Handling:** Never leave empty `catch {}` or `except: pass` blocks. Never return raw stack traces or leave `debug=True` / unguarded `UseDeveloperExceptionPage()` in production. Add Error Boundaries / global exception handlers and graceful shutdown (`SIGTERM` / `lifespan` / `IHostApplicationLifetime`).
5. **TLS, Cookies & Auth:** Never disable TLS certificate validation (`rejectUnauthorized: false`, `verify=False`, `DangerousAcceptAnyServerCertificateValidator`). Set `httpOnly: true` and `secure: true` on session cookies. Never ship temporary auth bypass TODOs.
6. **Clean Logs & Health Probes:** Never log passwords, tokens, or secrets. Expose a lightweight `/health` or `/api/health` readiness probe on backend services.
