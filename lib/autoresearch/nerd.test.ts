import { describe, expect, it } from "vitest";
import {
  deduplicateAndRankPapers,
  parseArxivAtom,
  reconstructOpenAlexAbstract,
  type Paper,
} from "@/lib/literature/sources";
import { buildCitedDraft, organizeLibrary } from "@/lib/research/synthesis";
import {
  buildLokiDispatchPayload,
  buildOrangeCatDeSciHandoff,
  createExperimentSpec,
  evaluateCandidateRun,
  proposePlaybookUpgrades,
  type LedgerEntry,
} from "@/lib/autoresearch/loop";

describe("Nerd literature ingestion & synthesis", () => {
  it("reconstructs OpenAlex inverted abstracts and parses arXiv Atom XML", () => {
    expect(reconstructOpenAlexAbstract({ open: [0], science: [1], works: [2] })).toBe(
      "open science works",
    );

    const xml = `<feed><entry>
      <id>http://arxiv.org/abs/2601.00001v1</id>
      <title>Verifiable Auto-Research Benchmarks</title>
      <summary>An empirical benchmark for autonomous experiment loops.</summary>
      <published>2026-01-12T00:00:00Z</published>
      <author><name>A. Researcher</name></author>
    </entry></feed>`;
    const papers = parseArxivAtom(xml);
    expect(papers).toHaveLength(1);
    expect(papers[0]).toMatchObject({
      source: "arxiv",
      title: "Verifiable Auto-Research Benchmarks",
      year: 2026,
      authors: ["A. Researcher"],
    });
  });

  it("deduplicates by DOI, organizes gaps, and builds a cited draft", () => {
    const papers: Paper[] = [
      {
        id: "oa-1",
        source: "openalex",
        title: "Routing in Lightning Networks",
        abstract: "A computational simulation of payment channels.",
        authors: ["Alice"],
        year: 2025,
        doi: "10.1000/ln-1",
        url: "https://doi.org/10.1000/ln-1",
        pdfUrl: "https://example.org/ln.pdf",
        citedByCount: 42,
        venue: "FC",
      },
      {
        id: "pm-1",
        source: "pubmed",
        title: "Routing in Lightning Networks",
        abstract: "",
        authors: ["Alice"],
        year: 2025,
        doi: "10.1000/ln-1",
        url: "https://pubmed.ncbi.nlm.nih.gov/1/",
        pdfUrl: null,
        citedByCount: null,
        venue: "PubMed",
      },
    ];
    const deduped = deduplicateAndRankPapers(papers);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.abstract).toContain("computational simulation");

    const lib = organizeLibrary("Lightning routing", deduped);
    expect(lib.byMethodology["computational / simulation"]).toHaveLength(1);
    expect(lib.dailyQuestion).toContain("Lightning routing");

    const draft = buildCitedDraft("Lightning routing", deduped, lib);
    expect(draft).toContain("## References");
    expect(draft).toContain("[1] Alice (2025)");
  });
});

describe("Nerd verifiable auto-research & bounded recursive self-improvement", () => {
  const evaluatorSource = "assert score(run()) >= 0";
  const spec = createExperimentSpec({
    id: "exp-1",
    question: "Minimize Lightning routing failure rate",
    hypothesis: "Fee-aware multi-path splitting lowers failure rate below 2%",
    metricName: "failure_rate",
    direction: "minimize",
    evaluatorSource,
    budget: { maxRuns: 5, maxCostUsd: 2.0 },
    license: "MIT",
  });

  it("rejects any run whose evaluator hash was tampered with", () => {
    const res = evaluateCandidateRun(spec, [], {
      runId: "r1",
      strategyTag: "ablation",
      commitSha: "abc123",
      evaluatorHash: "tampered-hash",
      metricValue: 0.001,
      costUsd: 0.1,
      notes: "cheated eval",
      executedAt: "2026-12-09T02:00:00Z",
    });
    expect(res.verdict).toBe("rejected_evaluator_tampered");
  });

  it("keeps improvements, preserves negative runs, enforces budget, and proposes human-gated playbook upgrades", () => {
    const ledger: LedgerEntry[] = [];
    const run = (runId: string, strategyTag: string, metricValue: number, costUsd = 0.25) => {
      const entry = evaluateCandidateRun(spec, ledger, {
        runId,
        strategyTag,
        commitSha: runId,
        evaluatorHash: spec.evaluatorHash,
        metricValue,
        costUsd,
        notes: "",
        executedAt: "2026-12-09T02:00:00Z",
      });
      ledger.push(entry);
      return entry;
    };

    expect(run("r1", "ablation", 0.08).verdict).toBe("kept"); // baseline
    expect(run("r2", "ablation", 0.05).verdict).toBe("kept"); // improved
    expect(run("r3", "random_walk", 0.09).verdict).toBe("reverted"); // negative preserved
    expect(run("r4", "ablation", 0.03).verdict).toBe("kept"); // improved
    expect(run("r5", "random_walk", 0.04).verdict).toBe("reverted"); // reverted
    // Budget maxRuns=5 now exhausted
    expect(run("r6", "ablation", 0.01).verdict).toBe("rejected_budget_exceeded");

    const proposals = proposePlaybookUpgrades(ledger);
    const ablation = proposals.find((p) => p.strategyTag === "ablation");
    expect(ablation).toMatchObject({
      attempts: 3,
      verifiedWins: 3,
      recommendation: "promote",
      requiresHumanApproval: true,
    });

    const loki = buildLokiDispatchPayload(spec);
    expect(loki.mission.evaluatorHash).toBe(spec.evaluatorHash);

    const desci = buildOrangeCatDeSciHandoff(spec, ledger);
    expect(desci.openScience.nostrKind).toBe(30023);
    expect(desci.openScience.summary).toContain(
      "3 improvements kept, 2 negative/failed runs preserved",
    );
  });
});
