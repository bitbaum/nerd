"use client";

import { SITE } from "@/lib/site";
import { useMemo, useState } from "react";
import { button, buttonQuiet, card, errorText, input, notice } from "@/components/ui";
import {
  buildLokiDispatchPayload,
  buildOrangeCatDeSciHandoff,
  createExperimentSpec,
  evaluateCandidateRun,
  proposePlaybookUpgrades,
  type LedgerEntry,
} from "@/lib/autoresearch/loop";
import type { Paper } from "@/lib/literature/sources";
import type { OrganizedLibrary } from "@/lib/research/synthesis";

interface SearchResponse {
  query: string;
  papers: Paper[];
  library: OrganizedLibrary;
  draft: string;
}

const ORANGECAT_ORIGIN = (process.env.NEXT_PUBLIC_ORANGECAT_URL ?? "https://orangecat.ch").replace(
  /\/+$/,
  "",
);

const DEFAULT_EVALUATOR = `// Immutable evaluator (SHA-256 locked before any run)
export function score(metrics: { failureRate: number }): number {
  return Number(metrics.failureRate.toFixed(4));
}`;

export function NerdApp() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [tab, setTab] = useState<"papers" | "gaps" | "draft" | "loop">("papers");
  const [copied, setCopied] = useState(false);

  // Interactive verifiable auto-research & bounded meta-improvement preview
  const [question, setQuestion] = useState("Minimize Lightning multi-path routing failure rate");
  const [hypothesis, setHypothesis] = useState(
    "Fee-aware adaptive splitting lowers failure rate below 2% under liquidity skew",
  );
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);

  const spec = useMemo(
    () =>
      createExperimentSpec({
        id: "exp-desci-01",
        question,
        hypothesis,
        metricName: "failure_rate",
        direction: "minimize",
        evaluatorSource: DEFAULT_EVALUATOR,
        budget: { maxRuns: 6, maxCostUsd: 3.0 },
        license: "MIT",
      }),
    [question, hypothesis],
  );

  const upgrades = useMemo(() => proposePlaybookUpgrades(ledger), [ledger]);
  const lokiPayload = useMemo(() => buildLokiDispatchPayload(spec), [spec]);
  const desciHandoff = useMemo(() => buildOrangeCatDeSciHandoff(spec, ledger), [spec, ledger]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/literature/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: query.trim() }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: SearchResponse;
        error?: string;
      } | null;
      if (!res.ok || !json?.data) {
        setError(json?.error || "Could not query scholarly APIs.");
        return;
      }
      setResult(json.data);
      setTab("papers");
    } catch {
      setError(`Network error reaching ${SITE.title}.`);
    } finally {
      setLoading(false);
    }
  }

  function simulateRun(strategyTag: string, metricValue: number, tamper = false) {
    const entry = evaluateCandidateRun(spec, ledger, {
      runId: `run-${ledger.length + 1}`,
      strategyTag,
      commitSha: `sim-${(ledger.length + 1).toString(16).padStart(4, "0")}`,
      evaluatorHash: tamper ? "tampered-evaluator-hash" : spec.evaluatorHash,
      metricValue,
      costUsd: 0.35,
      notes: tamper ? "Attempted evaluator edit" : `Evaluated ${strategyTag} candidate`,
      executedAt: new Date().toISOString(),
    });
    setLedger((prev) => [...prev, entry]);
  }

  return (
    <div className="mt-8 space-y-8">
      <form onSubmit={handleSearch} className="flex flex-col gap-3 sm:flex-row">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g., lightning network routing liquidity, open-weight eval benchmarks…"
          aria-label="Research question or topic"
          className={`${input} flex-1`}
        />
        <button type="submit" disabled={loading || query.trim().length < 2} className={button}>
          {loading ? "Searching…" : "Search open science"}
        </button>
      </form>

      {error && (
        <div role="alert" className={`${notice} ${errorText}`}>
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["papers", result ? `Papers (${result.papers.length})` : "Papers"],
              ["gaps", result ? `Gaps (${result.library.gaps.length})` : "Gaps"],
              ["draft", "Cited draft"],
              ["loop", `Auto-Research (${ledger.length}/${spec.budget.maxRuns})`],
            ] as const
          ).map(([key, labelText]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={tab === key ? button : buttonQuiet}
            >
              {labelText}
            </button>
          ))}
        </div>
        <a
          href={`${ORANGECAT_ORIGIN}/dashboard/research/create`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonQuiet}
        >
          Pre-register &amp; fund on OrangeCat &rarr;
        </a>
      </div>

      {result && tab !== "loop" && (
        <div className={card}>
          <p className="text-xs font-medium uppercase tracking-wider text-fg-secondary">
            Daily Discovery Question
          </p>
          <p className="mt-2 text-base font-medium text-fg-primary">
            {result.library.dailyQuestion}
          </p>
        </div>
      )}

      {tab === "papers" &&
        (result ? (
          <ul className="divide-y divide-border-subtle rounded-xl border border-subtle bg-surface-raised">
            {result.papers.map((paper) => (
              <li key={paper.id} className="space-y-1.5 p-5">
                <div className="flex items-start justify-between gap-3">
                  <a
                    href={paper.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-fg-primary hover:underline"
                  >
                    {paper.title}
                  </a>
                  <span className="shrink-0 rounded-md border border-subtle px-2 py-0.5 text-xs text-fg-secondary">
                    {paper.source}
                    {paper.year ? ` · ${paper.year}` : ""}
                  </span>
                </div>
                <p className="text-xs text-fg-secondary">
                  {paper.authors.slice(0, 4).join(", ") || "Unknown authors"}
                  {paper.citedByCount !== null ? ` · ${paper.citedByCount} citations` : ""}
                </p>
                {paper.abstract && (
                  <p className="text-sm leading-relaxed text-fg-secondary">
                    {paper.abstract.slice(0, 320)}
                    {paper.abstract.length > 320 ? "…" : ""}
                  </p>
                )}
                {paper.pdfUrl && (
                  <a
                    href={paper.pdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block text-xs text-fg-secondary underline hover:text-fg-primary"
                  >
                    Open PDF &rarr;
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className={notice}>
            Search OpenAlex, arXiv, and PubMed live above — or switch to{" "}
            <strong>Auto-Research</strong> to test the immutable-evaluator experiment loop and
            human-gated recursive playbook upgrades.
          </div>
        ))}

      {tab === "gaps" &&
        (result ? (
          <div className={`${card} space-y-3`}>
            {result.library.gaps.length === 0 ? (
              <p className="text-sm text-fg-secondary">
                No structural gaps flagged across the current result set.
              </p>
            ) : (
              <ul className="list-disc space-y-2 pl-5 text-sm text-fg-primary">
                {result.library.gaps.map((gap, idx) => (
                  <li key={idx}>{gap}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className={notice}>
            Run a literature search first to extract methodological gaps.
          </div>
        ))}

      {tab === "draft" &&
        (result ? (
          <div className={`${card} space-y-3`}>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(result.draft);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className={buttonQuiet}
              >
                {copied ? "Copied Markdown" : "Copy Markdown"}
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-fg-primary">
              {result.draft}
            </pre>
          </div>
        ) : (
          <div className={notice}>
            Run a literature search first to build a cited Markdown draft.
          </div>
        ))}

      {tab === "loop" && (
        <div className="space-y-6">
          <div className={`${card} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-fg-primary">
                Auto-Research Loop (simulated preview)
              </h2>
              <span className="rounded-md border border-subtle px-2 py-1 font-mono text-xs text-fg-secondary">
                eval SHA-256: {spec.evaluatorHash.slice(0, 12)}…
              </span>
            </div>
            <p className="text-sm text-fg-secondary">
              The runs below are simulated in your browser; no experiment is executed. Each one is
              checked against the locked evaluator hash and budget cap. Negative/reverted runs stay
              in the append-only ledger so failed paths are never lost; recursive playbook upgrades
              always require human sign-off.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                aria-label="Experiment question"
                className={input}
              />
              <input
                value={hypothesis}
                onChange={(e) => setHypothesis(e.target.value)}
                aria-label="Experiment hypothesis"
                className={input}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  simulateRun("ablation", Number((0.08 - ledger.length * 0.012).toFixed(3)))
                }
                className={button}
              >
                Simulate a candidate run (ablation)
              </button>
              <button
                type="button"
                onClick={() => simulateRun("random_walk", 0.11)}
                className={buttonQuiet}
              >
                Record negative result
              </button>
              <button
                type="button"
                onClick={() => simulateRun("tamper_test", 0.0001, true)}
                className={buttonQuiet}
              >
                Test evaluator tamper guard
              </button>
              {ledger.length > 0 && (
                <button type="button" onClick={() => setLedger([])} className={buttonQuiet}>
                  Reset sandbox
                </button>
              )}
            </div>
          </div>

          {ledger.length > 0 && (
            <div className={`${card} space-y-3`}>
              <h3 className="text-sm font-semibold text-fg-primary">
                Append-only Experiment Ledger ({ledger.length})
              </h3>
              <ul className="space-y-2 text-sm">
                {ledger.map((entry) => (
                  <li
                    key={entry.runId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-subtle px-3 py-2"
                  >
                    <span className="font-mono text-xs text-fg-primary">
                      {entry.runId} · {entry.strategyTag} · {spec.metricName}={entry.metricValue}
                    </span>
                    <span className="rounded bg-surface-base px-2 py-0.5 text-xs font-medium text-fg-secondary">
                      {entry.verdict}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {upgrades.length > 0 && (
            <div className={`${card} space-y-2`}>
              <h3 className="text-sm font-semibold text-fg-primary">
                Bounded Playbook Upgrade Proposals (Human-Gated)
              </h3>
              <ul className="space-y-1.5 text-sm text-fg-secondary">
                {upgrades.map((u) => (
                  <li key={u.strategyTag}>
                    <strong className="text-fg-primary">{u.strategyTag}</strong>: {u.recommendation}{" "}
                    ({u.verifiedWins}/{u.attempts} verified wins) — requires human approval before
                    mutating research prompts.
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className={`${card} space-y-2`}>
              <h3 className="text-sm font-semibold text-fg-primary">Loki Dispatch Payload</h3>
              <pre className="overflow-x-auto text-xs text-fg-secondary">
                {JSON.stringify(lokiPayload, null, 2)}
              </pre>
            </div>
            <div className={`${card} space-y-2`}>
              <h3 className="text-sm font-semibold text-fg-primary">
                OrangeCat DeSci / NIP-23 Handoff
              </h3>
              <p className="text-xs text-fg-secondary">{desciHandoff.openScience.summary}</p>
              <a
                href={desciHandoff.publishUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`${buttonQuiet} mt-2`}
              >
                Draft it on OrangeCat &rarr;
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
