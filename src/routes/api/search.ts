import { createFileRoute } from "@tanstack/react-router";

// Web search for New Horizon. Uses Tavily (TAVILY_API_KEY) or Brave Search (BRAVE_API_KEY) when
// their keys are set as server secrets; both have free tiers. Without a key it searches Wikipedia,
// which covers background facts but not breaking news.
interface Result {
  title: string;
  url: string;
  snippet: string;
  date?: string | undefined;
}
interface Found {
  results: Result[];
  answer?: string | undefined;
}

const TIMEOUT_MS = 8000;
const MAX_RESULTS = 6;

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, " ")
    .trim();

const timeout = () => AbortSignal.timeout(TIMEOUT_MS);

// Time-sensitive questions use Tavily's news index, limited to recent days.
function freshness(q: string): {
  topic: "news" | "general";
  time_range?: "day" | "week" | "month";
} {
  if (/\b(today|tonight|right now|this morning|breaking|live)\b/i.test(q))
    return { topic: "news", time_range: "day" };
  if (/\b(this week|yesterday|latest|recent(ly)?|news|just (announced|released))\b/i.test(q))
    return { topic: "news", time_range: "week" };
  if (/\b(this month)\b/i.test(q)) return { topic: "news", time_range: "month" };
  return { topic: "general" };
}

async function tavily(q: string, key: string): Promise<Found> {
  const r = await fetch("https://api.tavily.com/search", {
    method: "POST",
    signal: timeout(),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      query: q,
      max_results: MAX_RESULTS,
      search_depth: "basic",
      include_answer: "basic",
      ...freshness(q),
    }),
  });
  if (!r.ok) throw new Error(`Tavily ${r.status}`);
  const j = (await r.json()) as {
    answer?: string | null;
    results?: { title: string; url: string; content: string; published_date?: string }[];
  };
  return {
    answer: j.answer || undefined,
    results: (j.results ?? []).map((x) => ({
      title: x.title,
      url: x.url,
      snippet: (x.content || "").slice(0, 700),
      date: x.published_date || undefined,
    })),
  };
}

async function brave(q: string, key: string): Promise<Found> {
  const r = await fetch(
    `https://api.search.brave.com/res/v1/web/search?count=${MAX_RESULTS}&q=${encodeURIComponent(q)}`,
    {
      signal: timeout(),
      headers: { Accept: "application/json", "X-Subscription-Token": key },
    },
  );
  if (!r.ok) throw new Error(`Brave ${r.status}`);
  const j = (await r.json()) as {
    web?: { results?: { title: string; url: string; description: string }[] };
  };
  return {
    results: (j.web?.results ?? []).map((x) => ({
      title: decode(x.title),
      url: x.url,
      snippet: decode(x.description),
    })),
  };
}

async function wikipedia(q: string): Promise<Found> {
  const r = await fetch(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${MAX_RESULTS}&srsearch=${encodeURIComponent(q)}`,
    { signal: timeout(), headers: { "User-Agent": "NewHorizonAI/1.0" } },
  );
  if (!r.ok) throw new Error(`Wikipedia ${r.status}`);
  const j = (await r.json()) as { query?: { search?: { title: string; snippet: string }[] } };
  return {
    results: (j.query?.search ?? []).map((x) => ({
      title: x.title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, "_"))}`,
      snippet: decode(x.snippet),
    })),
  };
}

export const Route = createFileRoute("/api/search")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 300);
        if (!q) return Response.json({ error: { message: "Missing q" } }, { status: 400 });

        const sources: [string, () => Promise<Found>][] = [];
        const tavilyKey = process.env["TAVILY_API_KEY"];
        const braveKey = process.env["BRAVE_API_KEY"];
        if (tavilyKey) sources.push(["tavily", () => tavily(q, tavilyKey)]);
        if (braveKey) sources.push(["brave", () => brave(q, braveKey)]);
        sources.push(["wikipedia", () => wikipedia(q)]);

        for (const [source, run] of sources) {
          try {
            const found = await run();
            const results = found.results.filter((r) => r.title && r.url).slice(0, MAX_RESULTS);
            if (results.length) {
              return Response.json(
                { source, answer: found.answer, results },
                { headers: { "Cache-Control": "public, max-age=600" } },
              );
            }
          } catch (e) {
            console.error(`search via ${source} failed:`, e);
          }
        }
        return Response.json({ source: null, results: [] });
      },
    },
  },
});
