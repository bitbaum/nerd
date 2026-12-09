/**
 * Open scholarly literature connectors: OpenAlex, arXiv, and PubMed.
 * Uses documented public REST APIs — no scraping or CAPTCHA-gated endpoints.
 */

export type LiteratureSource = "openalex" | "arxiv" | "pubmed";

export interface Paper {
  id: string;
  source: LiteratureSource;
  title: string;
  abstract: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  url: string;
  pdfUrl: string | null;
  citedByCount: number | null;
  venue: string | null;
}

/** Reconstruct plain-text abstract from OpenAlex's inverted word-position index. */
export function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
): string {
  if (!invertedIndex) {
    return "";
  }
  const positions: Array<[number, string]> = [];
  for (const [word, idxs] of Object.entries(invertedIndex)) {
    for (const idx of idxs) {
      positions.push([idx, word]);
    }
  }
  positions.sort((a, b) => a[0] - b[0]);
  return positions.map(([, word]) => word).join(" ");
}

export async function searchOpenAlex(query: string, limit = 8): Promise<Paper[]> {
  const email = process.env.NERD_CONTACT_EMAIL?.trim();
  const params = new URLSearchParams({
    search: query,
    "per-page": String(Math.min(limit, 25)),
    ...(email ? { mailto: email } : {}),
  });
  const res = await fetch(`https://api.openalex.org/works?${params.toString()}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    return [];
  }
  const json = (await res.json()) as {
    results?: Array<{
      id?: string;
      display_name?: string;
      publication_year?: number;
      doi?: string | null;
      cited_by_count?: number;
      open_access?: { oa_url?: string | null };
      primary_location?: { source?: { display_name?: string | null } | null };
      authorships?: Array<{ author?: { display_name?: string } }>;
      abstract_inverted_index?: Record<string, number[]> | null;
    }>;
  };
  return (json.results ?? [])
    .filter((w) => Boolean(w.display_name))
    .map((w) => ({
      id: w.id ?? crypto.randomUUID(),
      source: "openalex" as const,
      title: w.display_name!.trim(),
      abstract: reconstructOpenAlexAbstract(w.abstract_inverted_index),
      authors: (w.authorships ?? [])
        .map((a) => a.author?.display_name)
        .filter((n): n is string => Boolean(n)),
      year: w.publication_year ?? null,
      doi: w.doi ? w.doi.replace(/^https?:\/\/doi\.org\//i, "") : null,
      url: w.doi || w.id || "https://openalex.org",
      pdfUrl: w.open_access?.oa_url ?? null,
      citedByCount: typeof w.cited_by_count === "number" ? w.cited_by_count : null,
      venue: w.primary_location?.source?.display_name ?? null,
    }));
}

function xmlTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match?.[1] ? match[1].replace(/\s+/g, " ").trim() : "";
}

export function parseArxivAtom(xml: string): Paper[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
  return entries.map((entry) => {
    const idUrl = xmlTag(entry, "id");
    const title = xmlTag(entry, "title");
    const abstract = xmlTag(entry, "summary");
    const published = xmlTag(entry, "published");
    const yearMatch = published.match(/^(\d{4})/);
    const authorBlocks = entry.match(/<author>[\s\S]*?<\/author>/gi) ?? [];
    const authors = authorBlocks.map((b) => xmlTag(b, "name")).filter(Boolean);
    const pdfMatch = entry.match(/<link[^>]*title="pdf"[^>]*href="([^"]+)"/i);
    return {
      id: idUrl || crypto.randomUUID(),
      source: "arxiv" as const,
      title,
      abstract,
      authors,
      year: yearMatch?.[1] ? parseInt(yearMatch[1], 10) : null,
      doi: null,
      url: idUrl || "https://arxiv.org",
      pdfUrl: pdfMatch?.[1] ?? (idUrl ? idUrl.replace("/abs/", "/pdf/") : null),
      citedByCount: null,
      venue: "arXiv",
    };
  });
}

export async function searchArxiv(query: string, limit = 6): Promise<Paper[]> {
  const params = new URLSearchParams({
    search_query: `all:${query}`,
    start: "0",
    max_results: String(Math.min(limit, 20)),
  });
  const res = await fetch(`https://export.arxiv.org/api/query?${params.toString()}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    return [];
  }
  return parseArxivAtom(await res.text());
}

export async function searchPubMed(query: string, limit = 6): Promise<Paper[]> {
  const searchParams = new URLSearchParams({
    db: "pubmed",
    term: query,
    retmax: String(Math.min(limit, 20)),
    retmode: "json",
  });
  const searchRes = await fetch(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${searchParams.toString()}`,
    { signal: AbortSignal.timeout(10000) },
  );
  if (!searchRes.ok) {
    return [];
  }
  const searchJson = (await searchRes.json()) as { esearchresult?: { idlist?: string[] } };
  const ids = searchJson.esearchresult?.idlist ?? [];
  if (ids.length === 0) {
    return [];
  }
  const summaryParams = new URLSearchParams({
    db: "pubmed",
    id: ids.join(","),
    retmode: "json",
  });
  const summaryRes = await fetch(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?${summaryParams.toString()}`,
    { signal: AbortSignal.timeout(10000) },
  );
  if (!summaryRes.ok) {
    return [];
  }
  const summaryJson = (await summaryRes.json()) as {
    result?: Record<
      string,
      {
        uid?: string;
        title?: string;
        pubdate?: string;
        source?: string;
        authors?: Array<{ name?: string }>;
        articleids?: Array<{ idtype?: string; value?: string }>;
      }
    >;
  };
  return ids
    .map((id) => summaryJson.result?.[id])
    .filter((item): item is NonNullable<typeof item> => Boolean(item?.title))
    .map((item) => {
      const yearMatch = (item.pubdate ?? "").match(/(\d{4})/);
      const doiEntry = item.articleids?.find((a) => a.idtype === "doi");
      return {
        id: `pmid:${item.uid}`,
        source: "pubmed" as const,
        title: item.title!.replace(/\.$/, "").trim(),
        abstract: "",
        authors: (item.authors ?? []).map((a) => a.name).filter((n): n is string => Boolean(n)),
        year: yearMatch?.[1] ? parseInt(yearMatch[1], 10) : null,
        doi: doiEntry?.value ?? null,
        url: `https://pubmed.ncbi.nlm.nih.gov/${item.uid}/`,
        pdfUrl: null,
        citedByCount: null,
        venue: item.source ?? "PubMed",
      };
    });
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Deduplicate papers across OpenAlex, arXiv, and PubMed by DOI or normalized title. */
export function deduplicateAndRankPapers(papers: Paper[]): Paper[] {
  const byKey = new Map<string, Paper>();
  for (const paper of papers) {
    const key = paper.doi
      ? `doi:${paper.doi.toLowerCase().trim()}`
      : `title:${normalizeTitle(paper.title)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, paper);
      continue;
    }
    // Prefer whichever entry carries an abstract and higher citation metadata.
    byKey.set(key, {
      ...existing,
      abstract:
        existing.abstract.length >= paper.abstract.length ? existing.abstract : paper.abstract,
      pdfUrl: existing.pdfUrl ?? paper.pdfUrl,
      citedByCount:
        Math.max(existing.citedByCount ?? -1, paper.citedByCount ?? -1) >= 0
          ? Math.max(existing.citedByCount ?? 0, paper.citedByCount ?? 0)
          : null,
    });
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const scoreA = (a.citedByCount ?? 0) + (a.year && a.year >= 2023 ? 15 : 0);
    const scoreB = (b.citedByCount ?? 0) + (b.year && b.year >= 2023 ? 15 : 0);
    return scoreB - scoreA;
  });
}

/** Query OpenAlex, arXiv and PubMed concurrently, tolerating individual API failures. */
export async function searchAllSources(query: string, limitPerSource = 6): Promise<Paper[]> {
  const settled = await Promise.allSettled([
    searchOpenAlex(query, limitPerSource),
    searchArxiv(query, limitPerSource),
    searchPubMed(query, limitPerSource),
  ]);
  const combined = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  return deduplicateAndRankPapers(combined);
}
