import "server-only";

import { z } from "zod";
import { zodTextFormat } from "openai/helpers/zod";
import { getOpenAIClient, hasOpenAIConfig, resolveModel } from "@/lib/ai/client";
import { NEEDS_PROOF, quoteProves, uncheckedPaths, type WarmPath } from "@/lib/warm-paths";

const ProofSchema = z.object({
  proofs: z.array(z.object({ id: z.string(), profileUrl: z.string(), quote: z.string() })),
});

const memory = new Map<string, boolean>();
const CHECK_TIMEOUT_MS = 25_000;

function cacheKey(path: WarmPath): string {
  return `v6|${path.checkQuery}`;
}

/** "https://uk.linkedin.com/in/Jane-Doe/?x" → "jane-doe"; null for anything that is not a profile. */
export function profileSlug(url: string): string | null {
  const match = url.trim().match(/^https?:\/\/(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/in\/([^/?#\s]+)/i);
  return match ? decodeURIComponent(match[1]).toLowerCase() : null;
}

/** A second wording for the retry: the most formal tie name, both terms quoted. */
export function altQuery(path: WarmPath): string {
  const tie = path.proofTerms.tie.reduce((a, b) => (b.length > a.length ? b : a), path.proofTerms.tie[0] ?? "");
  return `"${path.proofTerms.company[0]}" "${tie.replace(/\s*,\s*/g, " ")}" linkedin`;
}

export function warmPathCheckPrompt(paths: WarmPath[], query?: string): string {
  const lines = paths
    .map((path) => `- id: ${path.id}\n  looking for: ${path.label}\n  search: ${query ?? path.checkQuery}`)
    .join("\n");
  return `For each people search below, run a web search for public LinkedIn profiles.

${lines}

For each id, find ONE real person who currently works at the company AND matches "looking for" (went to that school, belongs to that group, or used to work at that employer).
- profileUrl: their linkedin.com/in/... URL, copied exactly from a search result.
- quote: excerpts copied exactly from that ONE search result's title and snippet, joined with " … ": one excerpt showing where they work now (must name the company) and one showing the school, group, or past employer. LinkedIn result titles usually read "Name - Title - Company | LinkedIn", so include the title.
If no single search result shows both, try another result; if none does, return an empty profileUrl and quote. Never guess, combine results, or invent anything.`;
}

type SearchResponse = {
  output?: Array<{
    type: string;
    action?: { sources?: Array<{ url?: string }> };
    content?: Array<{ annotations?: Array<{ type: string; url?: string }> }>;
  }>;
};

/** Profile slugs the web search actually returned or cited. */
export function searchedProfiles(response: SearchResponse): Set<string> {
  const slugs = new Set<string>();
  const add = (url?: string) => {
    const slug = url ? profileSlug(url) : null;
    if (slug) slugs.add(slug);
  };
  for (const item of response.output ?? []) {
    for (const source of item.action?.sources ?? []) add(source.url);
    for (const part of item.content ?? []) {
      for (const note of part.annotations ?? []) if (note.type === "url_citation") add(note.url);
    }
  }
  return slugs;
}

async function provePath(path: WarmPath, query: string): Promise<boolean> {
  const response = await getOpenAIClient().responses.parse(
    {
      model: resolveModel("fast"),
      tools: [{ type: "web_search", search_context_size: "medium" }],
      include: ["web_search_call.action.sources"],
      input: warmPathCheckPrompt([path], query),
      text: { format: zodTextFormat(ProofSchema, "warm_path_proofs") },
    },
    { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS), maxRetries: 0 }
  );
  const searched = searchedProfiles(response as SearchResponse);
  const proofs = response.output_parsed?.proofs ?? [];
  const proof = proofs.find((item) => item.id === path.id) ?? proofs[0];
  const slug = proof ? profileSlug(proof.profileUrl) : null;
  return Boolean(slug && searched.has(slug) && quoteProves(proof!.quote, path.proofTerms));
}

/**
 * Keep a school, group, or past-employer path only when web search turns up a
 * real profile behind it: the URL must be one the search returned, and the
 * quoted result must name both the company and the tie. Without a model key
 * nothing can be checked, so those paths show flagged as unverified.
 */
export async function warmPathsThatHit(paths: WarmPath[]): Promise<WarmPath[]> {
  const checking = paths.filter((path) => NEEDS_PROOF.has(path.kind));
  if (checking.length === 0) return paths;
  if (!hasOpenAIConfig()) return uncheckedPaths(paths);

  const pending = checking.filter((path) => !memory.has(cacheKey(path)));
  const failed = new Set<string>();
  // One search per tie (batching gave each only a couple of results), each
  // attempt capped at 25s so two attempts fit the 60s function limit.
  await Promise.all(
    pending.map(async (path) => {
      try {
        // Fast model, and a second wording if the first finds no proof: web
        // results vary, and a single miss hid real alumni.
        let proven = await provePath(path, path.checkQuery);
        if (!proven) proven = await provePath(path, altQuery(path));
        memory.set(cacheKey(path), proven);
      } catch (err) {
        failed.add(path.id);
        console.error(`[warm-path-check] ${path.id} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    })
  );

  // School paths always show: a web search missing an alum doesn't mean there
  // isn't one (LinkedIn snippets rarely list education), and the LinkedIn
  // search link is filtered either way. Group and past-employer ties are
  // niche, so those still show only with proof. Anything unproven is flagged.
  const proven = (path: WarmPath) => memory.get(cacheKey(path)) === true;
  return paths
    .filter((path) => !NEEDS_PROOF.has(path.kind) || path.kind === "school" || failed.has(path.id) || proven(path))
    .map((path) => (NEEDS_PROOF.has(path.kind) && !proven(path) ? { ...path, unverified: true } : path));
}
