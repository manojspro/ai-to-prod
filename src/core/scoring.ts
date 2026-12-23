import { PILLARS } from "../checks/index.js";
import type {
	Grade,
	PillarId,
	PillarScore,
	ProdFinding,
	Severity,
} from "./types.js";

const SEVERITY_DEDUCTION: Readonly<Record<Severity, number>> = {
	critical: 40,
	high: 20,
	medium: 10,
	low: 4,
};

export const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
	critical: 4,
	high: 3,
	medium: 2,
	low: 1,
};

export function scoreToGrade(score: number): Grade {
	if (score >= 90) return "A";
	if (score >= 80) return "B";
	if (score >= 65) return "C";
	if (score >= 50) return "D";
	return "F";
}

export function computeScores(findings: readonly ProdFinding[]): {
	readonly score: number;
	readonly grade: Grade;
	readonly shipReady: boolean;
	readonly pillars: readonly PillarScore[];
	readonly summary: {
		readonly total: number;
		readonly critical: number;
		readonly high: number;
		readonly medium: number;
		readonly low: number;
	};
} {
	const countsByPillar = new Map<
		PillarId,
		{ critical: number; high: number; medium: number; low: number }
	>();

	for (const pillar of PILLARS) {
		countsByPillar.set(pillar.id, { critical: 0, high: 0, medium: 0, low: 0 });
	}

	let totalCritical = 0;
	let totalHigh = 0;
	let totalMedium = 0;
	let totalLow = 0;

	for (const finding of findings) {
		const bucket = countsByPillar.get(finding.pillar);
		if (bucket === undefined) {
			continue;
		}
		if (finding.severity === "critical") {
			bucket.critical += 1;
			totalCritical += 1;
		} else if (finding.severity === "high") {
			bucket.high += 1;
			totalHigh += 1;
		} else if (finding.severity === "medium") {
			bucket.medium += 1;
			totalMedium += 1;
		} else {
			bucket.low += 1;
			totalLow += 1;
		}
	}

	let weightedSum = 0;
	const pillars: PillarScore[] = PILLARS.map((meta) => {
		const bucket = countsByPillar.get(meta.id) ?? {
			critical: 0,
			high: 0,
			medium: 0,
			low: 0,
		};
		const deduction =
			bucket.critical * SEVERITY_DEDUCTION.critical +
			bucket.high * SEVERITY_DEDUCTION.high +
			bucket.medium * SEVERITY_DEDUCTION.medium +
			bucket.low * SEVERITY_DEDUCTION.low;
		const pillarScore = Math.max(0, Math.min(100, 100 - deduction));
		weightedSum += (pillarScore * meta.weight) / 100;

		return {
			pillar: meta.id,
			label: meta.label,
			weight: meta.weight,
			score: pillarScore,
			criticalCount: bucket.critical,
			highCount: bucket.high,
			mediumCount: bucket.medium,
			lowCount: bucket.low,
		};
	});

	let overallScore = Math.round(weightedSum);

	if (totalCritical >= 1 && overallScore > 64) {
		overallScore = 64;
	} else if (totalCritical === 0 && totalHigh >= 2 && overallScore > 79) {
		overallScore = 79;
	}

	const grade = scoreToGrade(overallScore);
	const shipReady = overallScore >= 80 && totalCritical === 0;

	return {
		score: overallScore,
		grade,
		shipReady,
		pillars,
		summary: {
			total: findings.length,
			critical: totalCritical,
			high: totalHigh,
			medium: totalMedium,
			low: totalLow,
		},
	};
}
