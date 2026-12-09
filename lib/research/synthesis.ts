/**
 * Research systematization, Big Discovery gap analysis, daily question
 * generation, and cited draft scaffolding — pure functions over Paper[].
 */

import type { Paper } from "@/lib/literature/sources";

export type InferredMethodology =
  | "benchmark / empirical"
  | "theoretical / formal"
  | "review / meta-analysis"
  | "computational / simulation"
  | "clinical / experimental"
  | "exploratory";

export interface OrganizedLibrary {
  byMethodology: Record<InferredMethodology, Paper[]>;
  chronology: Array<{ year: number | "Unknown"; papers: Paper[] }>;
  gaps: string[];
  dailyQuestion: string;
}

export function inferMethodology(paper: Paper): InferredMethodology {
  const text = `${paper.title} ${paper.abstract}`.toLowerCase();
  if (/\b(meta-analysis|systematic review|survey|literature review)\b/.test(text)) {
    return "review / meta-analysis";
  }
  if (/\b(clinical trial|randomized|patient|cohort|in vivo|assay)\b/.test(text)) {
    return "clinical / experimental";
  }
  if (/\b(theorem|proof|lemma|asymptotic|formal verification|axiom)\b/.test(text)) {
    return "theoretical / formal";
  }
  if (/\b(simulation|monte carlo|agent-based|numerical|solver|algorithm)\b/.test(text)) {
    return "computational / simulation";
  }
  if (/\b(benchmark|dataset|evaluation|empirical|ablation|accuracy)\b/.test(text)) {
    return "benchmark / empirical";
  }
  return "exploratory";
}

export function organizeLibrary(topic: string, papers: Paper[]): OrganizedLibrary {
  const byMethodology: Record<InferredMethodology, Paper[]> = {
    "benchmark / empirical": [],
    "theoretical / formal": [],
    "review / meta-analysis": [],
    "computational / simulation": [],
    "clinical / experimental": [],
    exploratory: [],
  };

  const yearMap = new Map<number | "Unknown", Paper[]>();

  for (const paper of papers) {
    const method = inferMethodology(paper);
    byMethodology[method].push(paper);
    const key = paper.year ?? "Unknown";
    const bucket = yearMap.get(key) ?? [];
    bucket.push(paper);
    yearMap.set(key, bucket);
  }

  const chronology = Array.from(yearMap.entries())
    .sort(([a], [b]) => {
      if (a === "Unknown") return 1;
      if (b === "Unknown") return -1;
      return b - a;
    })
    .map(([year, list]) => ({ year, papers: list }));

  const gaps: string[] = [];
  if (byMethodology["benchmark / empirical"].length === 0 && papers.length > 0) {
    gaps.push(
      `No empirical benchmark or ablation studies appeared in the top ${papers.length} works for "${topic}" — prime territory for a reproducible baseline.`,
    );
  }
  if (byMethodology["review / meta-analysis"].length === 0 && papers.length >= 4) {
    gaps.push(
      `No systematic review or meta-analysis surfaced yet — synthesizing these ${papers.length} works could clarify open contradictions.`,
    );
  }
  const openAccessCount = papers.filter((p) => Boolean(p.pdfUrl)).length;
  if (papers.length > 0 && openAccessCount < papers.length) {
    gaps.push(
      `${papers.length - openAccessCount} of ${papers.length} works lack an open-access PDF link — reproducing claims openly on DeSci rails adds direct value.`,
    );
  }

  const newest = papers.find((p) => p.year !== null);
  const highestCited = papers[0];
  const dailyQuestion =
    newest && highestCited && newest.id !== highestCited.id
      ? `How do the assumptions in "${newest.title}" (${newest.year}) hold up against the core findings of "${highestCited.title}", and what single measurable test would separate them?`
      : `What single falsifiable benchmark would prove or refute the leading claim in "${topic}"?`;

  return { byMethodology, chronology, gaps, dailyQuestion };
}

/** Generate a structured cited Markdown draft (Abstract, Lit Review, Method, Discussion). */
export function buildCitedDraft(topic: string, papers: Paper[], library: OrganizedLibrary): string {
  const citations = papers.map(
    (p, idx) =>
      `[${idx + 1}] ${p.authors.slice(0, 3).join(", ") || "Unknown"} (${p.year ?? "n.d."}). *${p.title}*. ${p.venue ?? p.source}. ${p.url}`,
  );

  const reviewBullets = papers
    .slice(0, 6)
    .map(
      (p, idx) =>
        `- **${p.title}** [${idx + 1}] (${p.year ?? "n.d."}, ${inferMethodology(p)})${p.abstract ? `: ${p.abstract.slice(0, 220).trim()}…` : ""}`,
    );

  return [
    `# ${topic} — Open Research Draft`,
    "",
    "## Abstract",
    `This working draft synthesizes ${papers.length} open scholarly works on **${topic}** retrieved from OpenAlex, arXiv, and PubMed, identifies verifiable research gaps, and proposes a pre-registered computational evaluation.`,
    "",
    "## Literature Review",
    ...(reviewBullets.length > 0 ? reviewBullets : ["- No sources ingested yet."]),
    "",
    "## Identified Gaps",
    ...(library.gaps.length > 0
      ? library.gaps.map((g) => `- ${g}`)
      : ["- Define a falsifiable baseline and open dataset."]),
    "",
    "## Proposed Methodology",
    `1. Pre-register the research question and immutable evaluator hash on OrangeCat/Nostr.\n2. Execute budgeted candidate iterations in a Loki sandbox, logging both improvements and negative results.\n3. Publish reproducible code, dataset hashes, and full git history under an open license (\`CC-BY-4.0\` / \`MIT\`).`,
    "",
    "## Discussion & Next Question",
    library.dailyQuestion,
    "",
    "## References",
    ...citations,
  ].join("\n");
}
