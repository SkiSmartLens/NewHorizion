// Hurty runs on a home machine behind a changing tunnel. Its current address is published in a
// status note; returns the OpenAI-compatible base URL ("<url>/v1"), or null when Hurty is offline.
const STATUS_URL = "https://huggingface.co/datasets/hurtyai/hurty4-link/resolve/main/status.json";

export async function hurtyBase(): Promise<string | null> {
  try {
    const r = await fetch(`${STATUS_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const j = (await r.json()) as { online?: unknown; url?: unknown };
    if (j.online !== true || typeof j.url !== "string" || !/^https:\/\//.test(j.url)) return null;
    return `${j.url.replace(/\/+$/, "")}/v1`;
  } catch {
    return null;
  }
}
