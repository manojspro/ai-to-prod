import type { PillarMeta, ProdCheck } from "../core/types.js";
import { API_ABUSE_CHECKS } from "./api-abuse.js";
import { DEPLOY_OBSERVABILITY_CHECKS } from "./deploy-observability.js";
import { RESILIENCE_CHECKS } from "./resilience.js";
import { SECRET_CHECKS } from "./secrets.js";
import { SECURITY_HEADER_CHECKS } from "./security-headers.js";
import { VALIDATION_CHECKS } from "./validation.js";

export const PILLARS: readonly PillarMeta[] = [
	{ id: "secrets", label: "Secrets & Env Hygiene", weight: 25 },
	{ id: "api-abuse", label: "API & Abuse Protection", weight: 15 },
	{
		id: "validation",
		label: "Input Validation & Injection Safety",
		weight: 20,
	},
	{ id: "resilience", label: "Error Handling & Crash Resilience", weight: 15 },
	{
		id: "security-headers",
		label: "Security Headers & Auth Guards",
		weight: 15,
	},
	{
		id: "deploy-observability",
		label: "Deploy & Observability Basics",
		weight: 10,
	},
];

export const CHECKS: readonly ProdCheck[] = [
	...SECRET_CHECKS,
	...API_ABUSE_CHECKS,
	...VALIDATION_CHECKS,
	...RESILIENCE_CHECKS,
	...SECURITY_HEADER_CHECKS,
	...DEPLOY_OBSERVABILITY_CHECKS,
];
