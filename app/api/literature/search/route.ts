import { NextResponse } from "next/server";
import { z } from "zod";
import { searchAllSources } from "@/lib/literature/sources";
import { buildCitedDraft, organizeLibrary } from "@/lib/research/synthesis";

const searchSchema = z.object({
  query: z.string().trim().min(2).max(300),
  limitPerSource: z.number().int().min(1).max(15).optional().default(6),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid search payload." }, { status: 400 });
  }

  const parsed = searchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a research topic or question (at least 2 characters)." },
      { status: 400 },
    );
  }

  const papers = await searchAllSources(parsed.data.query, parsed.data.limitPerSource);
  const library = organizeLibrary(parsed.data.query, papers);
  const draft = buildCitedDraft(parsed.data.query, papers, library);

  return NextResponse.json({
    data: {
      query: parsed.data.query,
      papers,
      library,
      draft,
    },
  });
}
