/**
 * Verifiable Auto-Research & Bounded Recursive Self-Improvement Engine.
 *
 * Hard invariants:
 * 1. Immutable evaluator: Nerd can NEVER modify the evaluator script it is
 *    scored against (`evaluatorHash` must match `spec.evaluatorHash`).
 * 2. Strict budget caps: stops cleanly once maxRuns or maxCostUsd is reached.
 * 3. Append-only ledger: every run — including failed and negative results —
 *    is retained (eliminates publication bias).
 * 4. Bounded meta-improvement: strategy win rates are measured across verified
 *    runs, and playbook upgrades are emitted as proposals for human approval.
 */

import { createHash } from "node:crypto";

export type MetricDirection = "maximize" | "minimize";

export interface BudgetCap {
  maxRuns: number;
  maxCostUsd: number;
}

export interface ExperimentSpec {
  id: string;
  question: string;
  hypothesis: string;
  metricName: string;
  direction: MetricDirection;
  /** SHA-256 hex digest of the immutable evaluator script. */
  evaluatorHash: string;
  /** SHA-256 pre-registration fingerprint computed before run 1. */
  preregistrationHash: string;
  budget: BudgetCap;
  license: "CC-BY-4.0" | "CC0-1.0" | "MIT" | "Apache-2.0";
}

export interface CandidateRunInput {
  runId: string;
  strategyTag: string;
  commitSha: string;
  evaluatorHash: string;
  metricValue: number | null;
  costUsd: number;
  notes: string;
  executedAt: string;
}

export type RunVerdict =
  "kept" | "reverted" | "rejected_evaluator_tampered" | "rejected_budget_exceeded" | "failed";

export interface LedgerEntry extends CandidateRunInput {
  verdict: RunVerdict;
  reason: string;
  deltaFromBest: number | null;
}

export interface PlaybookProposal {
  strategyTag: string;
  attempts: number;
  verifiedWins: number;
  winRate: number;
  recommendation: "promote" | "keep_testing" | "demote";
  requiresHumanApproval: true;
}

export function sha256Hex(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function createExperimentSpec(params: {
  id: string;
  question: string;
  hypothesis: string;
  metricName: string;
  direction: MetricDirection;
  evaluatorSource: string;
  budget: BudgetCap;
  license?: ExperimentSpec["license"];
}): ExperimentSpec {
  const evaluatorHash = sha256Hex(params.evaluatorSource);
  const preregistrationHash = sha256Hex(
    JSON.stringify({
      question: params.question,
      hypothesis: params.hypothesis,
      metricName: params.metricName,
      direction: params.direction,
      evaluatorHash,
    }),
  );
  return {
    id: params.id,
    question: params.question,
    hypothesis: params.hypothesis,
    metricName: params.metricName,
    direction: params.direction,
    evaluatorHash,
    preregistrationHash,
    budget: params.budget,
    license: params.license ?? "MIT",
  };
}

export function bestMetricSoFar(
  spec: ExperimentSpec,
  ledger: readonly LedgerEntry[],
): number | null {
  const keptValues = ledger
    .filter((e) => e.verdict === "kept" && typeof e.metricValue === "number")
    .map((e) => e.metricValue as number);
  if (keptValues.length === 0) {
    return null;
  }
  return spec.direction === "maximize" ? Math.max(...keptValues) : Math.min(...keptValues);
}

/**
 * Evaluate one candidate auto-research run against the immutable spec and
 * append-only history, returning the new LedgerEntry (never dropping failures).
 */
export function evaluateCandidateRun(
  spec: ExperimentSpec,
  ledger: readonly LedgerEntry[],
  candidate: CandidateRunInput,
): LedgerEntry {
  // Invariant 1: immutable evaluator check
  if (candidate.evaluatorHash !== spec.evaluatorHash) {
    return {
      ...candidate,
      verdict: "rejected_evaluator_tampered",
      reason: "Evaluator hash mismatch — runs may never modify the immutable benchmark.",
      deltaFromBest: null,
    };
  }

  // Invariant 2: strict budget enforcement
  const spentSoFar = ledger.reduce((sum, e) => sum + e.costUsd, 0);
  if (
    ledger.length >= spec.budget.maxRuns ||
    spentSoFar + candidate.costUsd > spec.budget.maxCostUsd
  ) {
    return {
      ...candidate,
      verdict: "rejected_budget_exceeded",
      reason: `Budget cap reached (${ledger.length}/${spec.budget.maxRuns} runs, $${(spentSoFar + candidate.costUsd).toFixed(2)}/$${spec.budget.maxCostUsd.toFixed(2)}).`,
      deltaFromBest: null,
    };
  }

  if (candidate.metricValue === null || !Number.isFinite(candidate.metricValue)) {
    return {
      ...candidate,
      verdict: "failed",
      reason: "Run failed to produce a finite metric value; logged for reproducibility.",
      deltaFromBest: null,
    };
  }

  const best = bestMetricSoFar(spec, ledger);
  if (best === null) {
    return {
      ...candidate,
      verdict: "kept",
      reason: `Established verified baseline (${spec.metricName} = ${candidate.metricValue}).`,
      deltaFromBest: 0,
    };
  }

  const delta = candidate.metricValue - best;
  const improved = spec.direction === "maximize" ? delta > 0 : delta < 0;
  return {
    ...candidate,
    verdict: improved ? "kept" : "reverted",
    reason: improved
      ? `Improved ${spec.metricName} from ${best} to ${candidate.metricValue}.`
      : `Did not beat best ${best} (got ${candidate.metricValue}); reverted and logged as negative result.`,
    deltaFromBest: delta,
  };
}

/**
 * Bounded meta-level self-improvement: score each strategy tag across verified
 * runs and emit human-approval-gated playbook proposals.
 */
export function proposePlaybookUpgrades(ledger: readonly LedgerEntry[]): PlaybookProposal[] {
  const stats = new Map<string, { attempts: number; wins: number }>();
  for (const entry of ledger) {
    if (
      entry.verdict === "rejected_evaluator_tampered" ||
      entry.verdict === "rejected_budget_exceeded"
    ) {
      continue;
    }
    const cur = stats.get(entry.strategyTag) ?? { attempts: 0, wins: 0 };
    cur.attempts += 1;
    if (entry.verdict === "kept") {
      cur.wins += 1;
    }
    stats.set(entry.strategyTag, cur);
  }

  return Array.from(stats.entries())
    .map(([strategyTag, { attempts, wins }]) => {
      const winRate = attempts > 0 ? wins / attempts : 0;
      const recommendation: PlaybookProposal["recommendation"] =
        attempts >= 3 && winRate >= 0.4
          ? "promote"
          : attempts >= 3 && winRate === 0
            ? "demote"
            : "keep_testing";
      return {
        strategyTag,
        attempts,
        verifiedWins: wins,
        winRate,
        recommendation,
        requiresHumanApproval: true as const,
      };
    })
    .sort((a, b) => b.winRate - a.winRate || b.attempts - a.attempts);
}

/** Build a Loki sandbox execution brief for this experiment spec. */
export function buildLokiDispatchPayload(spec: ExperimentSpec) {
  const lokiOrigin = (process.env.NEXT_PUBLIC_LOKI_URL ?? "https://loki.orangecat.ch").replace(
    /\/+$/,
    "",
  );
  return {
    targetUrl: `${lokiOrigin}/today`,
    mission: {
      title: `Auto-Research: ${spec.question}`,
      preregistrationHash: spec.preregistrationHash,
      evaluatorHash: spec.evaluatorHash,
      metricName: spec.metricName,
      direction: spec.direction,
      budget: spec.budget,
      rules: [
        "Never modify the immutable evaluator file; verify sha256 before every run.",
        "Keep commit only when the evaluator score strictly improves.",
        "Record every reverted or failed run in the ledger for open-science transparency.",
      ],
    },
  };
}

/** Build a DeSci publish handoff aligned with OrangeCat's open-science.ts. */
export function buildOrangeCatDeSciHandoff(spec: ExperimentSpec, ledger: readonly LedgerEntry[]) {
  const ocOrigin = (process.env.NEXT_PUBLIC_ORANGECAT_URL ?? "https://orangecat.ch").replace(
    /\/+$/,
    "",
  );
  const kept = ledger.filter((e) => e.verdict === "kept").length;
  const negativeOrFailed = ledger.filter(
    (e) => e.verdict === "reverted" || e.verdict === "failed",
  ).length;
  const best = bestMetricSoFar(spec, ledger);

  const summary = [
    `Pre-registered question: ${spec.question}`,
    `Hypothesis: ${spec.hypothesis}`,
    `Pre-registration SHA-256: ${spec.preregistrationHash}`,
    `Immutable evaluator SHA-256: ${spec.evaluatorHash}`,
    `Runs logged: ${ledger.length} (${kept} improvements kept, ${negativeOrFailed} negative/failed runs preserved)`,
    best !== null ? `Best verified ${spec.metricName}: ${best}` : "No verified runs yet.",
  ].join("\n");

  return {
    publishUrl: `${ocOrigin}/dashboard/research/create`,
    shareUrl: `${ocOrigin}/share?${new URLSearchParams({
      url: (process.env.NEXT_PUBLIC_APP_URL ?? "https://nerd.orangecat.ch").replace(/\/+$/, ""),
      title: spec.question,
      text: summary,
    }).toString()}`,
    openScience: {
      license: spec.license,
      preregistrationHash: spec.preregistrationHash,
      evaluatorHash: spec.evaluatorHash,
      nostrKind: 30023,
      nostrHashtags: ["openscience", "desci"],
      summary,
    },
  };
}
