import { createFileRoute } from "@tanstack/react-router";
import { hurtyBase } from "../../lib/hurty";

// Chat proxy with failover. The page sends the models to try, in order; the server tries each
// one until a model actually starts answering, and streams that answer back. API keys never
// leave the server.
//
// The response is always a text/event-stream. Besides the provider's own OpenAI-style chunks it
// carries New Horizon events, each a `data:` line holding {"nh": ...}:
//   {"nh":"trying","model":id}                          about to ask this model
//   {"nh":"failed","model":id,"limit":bool,"error":msg} it couldn't answer; moving on
//   {"nh":"start","model":id,"ms":n}                    this model is answering (ms to first token)
//   {"nh":"exhausted"}                                  no model could answer
const PROVIDERS = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", key: "GROQ_API_KEY" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", key: "OPENROUTER_API_KEY" },
  // Hurty's address changes; it is looked up from its status note on each request.
  hurty: { url: "", key: "HURTY_API_KEY" },
} as const;
type ProviderName = keyof typeof PROVIDERS;

const MAX_CANDIDATES = 12;
const MAX_MESSAGES = 200;
const MAX_TEXT_CHARS = 200_000;
const MAX_IMAGES = 4;
const MAX_IMAGE_CHARS = 1_500_000; // one data: URL, roughly a 1 MB image
const CONNECT_TIMEOUT_MS = 20_000;
const FIRST_TOKEN_TIMEOUT_MS = 30_000;
const ROLES = new Set(["system", "user", "assistant"]);

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type Message = { role: string; content: string | Part[] };
type Candidate = { provider: ProviderName; model: string };

const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });
const isLimit = (status: number, msg: string) =>
  [429, 402, 503, 529].includes(status) ||
  /rate.?limit|quota|too many requests|credits|overloaded|capacity/i.test(msg);

function parseCandidates(body: Record<string, unknown>): Candidate[] | null {
  const raw = Array.isArray(body["candidates"])
    ? body["candidates"]
    : [{ provider: body["provider"], model: body["model"] }];
  if (!raw.length || raw.length > MAX_CANDIDATES) return null;
  const out: Candidate[] = [];
  for (const c of raw as { provider?: unknown; model?: unknown }[]) {
    const provider = c?.provider as ProviderName;
    const model = typeof c?.model === "string" ? c.model.trim() : "";
    if (!PROVIDERS[provider] || !model || model.length > 200) return null;
    // Only free OpenRouter models, so nobody can spend credits on the server's key.
    if (provider === "openrouter" && !model.endsWith(":free")) return null;
    out.push({ provider, model });
  }
  return out;
}

function parseMessages(raw: unknown): Message[] | string {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) return "Bad request";
  let text = 0;
  let images = 0;
  const out: Message[] = [];
  for (const m of raw as { role?: unknown; content?: unknown }[]) {
    if (!m || typeof m.role !== "string" || !ROLES.has(m.role)) return "Bad request";
    if (typeof m.content === "string") {
      text += m.content.length;
      out.push({ role: m.role, content: m.content });
      continue;
    }
    if (m.role !== "user" || !Array.isArray(m.content)) return "Bad request";
    const parts: Part[] = [];
    for (const p of m.content as {
      type?: unknown;
      text?: unknown;
      image_url?: { url?: unknown };
    }[]) {
      if (p?.type === "text" && typeof p.text === "string") {
        text += p.text.length;
        parts.push({ type: "text", text: p.text });
      } else if (p?.type === "image_url" && typeof p.image_url?.url === "string") {
        const url = p.image_url.url;
        if (!/^data:image\/(jpeg|png|webp|gif);base64,/.test(url) || url.length > MAX_IMAGE_CHARS)
          return "Image is too large or not a supported type";
        if (++images > MAX_IMAGES) return `Up to ${MAX_IMAGES} images per request`;
        parts.push({ type: "image_url", image_url: { url } });
      } else return "Bad request";
    }
    out.push({ role: m.role, content: parts });
  }
  if (text > MAX_TEXT_CHARS) return "Conversation is too long";
  return out;
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: Record<string, unknown>;
        try {
          body = await request.json();
        } catch {
          return fail(400, "Bad request");
        }
        const candidates = parseCandidates(body);
        if (!candidates) return fail(400, "Bad model list (OpenRouter models must end in :free)");
        const messages = parseMessages(body["messages"]);
        if (typeof messages === "string")
          return fail(messages === "Bad request" ? 400 : 413, messages);

        const enc = new TextEncoder();
        const event = (o: Record<string, unknown>) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);
        const origin = new URL(request.url).origin;
        let current: AbortController | null = null;
        let closed = false;
        request.signal?.addEventListener("abort", () => {
          closed = true;
          current?.abort();
        });

        const stream = new ReadableStream<Uint8Array>({
          async start(out) {
            const send = (chunk: Uint8Array) => {
              if (!closed) out.enqueue(chunk);
            };
            for (const { provider, model } of candidates) {
              if (closed) break;
              const p = PROVIDERS[provider];
              const key = process.env[p.key];
              send(event({ nh: "trying", model }));
              if (!key) {
                send(
                  event({
                    nh: "failed",
                    model,
                    limit: false,
                    error: `${provider} is not configured on the server`,
                  }),
                );
                continue;
              }
              let url: string = p.url;
              if (provider === "hurty") {
                const base = await hurtyBase();
                if (!base) {
                  send(event({ nh: "failed", model, limit: false, error: "Hurty is offline" }));
                  continue;
                }
                url = `${base}/chat/completions`;
              }
              const t0 = Date.now();
              const ctrl = new AbortController();
              current = ctrl;
              const headers: Record<string, string> = {
                "Content-Type": "application/json",
                Authorization: `Bearer ${key}`,
              };
              if (provider === "openrouter") {
                headers["X-Title"] = "New Horizon AI";
                headers["HTTP-Referer"] = origin;
              }

              let res: Response;
              const connectTimer = setTimeout(() => ctrl.abort(), CONNECT_TIMEOUT_MS);
              try {
                res = await fetch(url, {
                  method: "POST",
                  headers,
                  signal: ctrl.signal,
                  body: JSON.stringify({ model, stream: true, messages }),
                });
              } catch {
                clearTimeout(connectTimer);
                if (closed) break;
                send(event({ nh: "failed", model, limit: false, error: "Did not respond" }));
                continue;
              }
              clearTimeout(connectTimer);

              if (!res.ok || !res.body) {
                let msg = `HTTP ${res.status}`;
                try {
                  const j = await res.json();
                  msg = j?.error?.message || j?.message || msg;
                } catch {
                  /* keep default */
                }
                send(event({ nh: "failed", model, limit: isLimit(res.status, msg), error: msg }));
                continue;
              }

              // Read until the model produces its first token (or fails), so a model that
              // errors or stalls before saying anything can still be swapped out.
              const reader = res.body.getReader();
              const dec = new TextDecoder();
              let seen = "";
              let lineBuf = "";
              let started = false;
              let failure: { limit: boolean; error: string } | null = null;
              const deadline = Date.now() + FIRST_TOKEN_TIMEOUT_MS;
              while (!started && !failure) {
                const left = deadline - Date.now();
                let timer: ReturnType<typeof setTimeout> | undefined;
                const r = await Promise.race([
                  reader.read(),
                  new Promise<"timeout">(
                    (resolve) => (timer = setTimeout(() => resolve("timeout"), Math.max(0, left))),
                  ),
                ]).catch(
                  () => ({ done: true, value: undefined }) as ReadableStreamReadResult<Uint8Array>,
                );
                clearTimeout(timer);
                if (r === "timeout") {
                  failure = {
                    limit: false,
                    error: `No reply after ${FIRST_TOKEN_TIMEOUT_MS / 1000}s`,
                  };
                  break;
                }
                if (r.done) {
                  failure = { limit: false, error: "Empty reply" };
                  break;
                }
                const text = dec.decode(r.value, { stream: true });
                seen += text;
                lineBuf += text;
                let i: number;
                while ((i = lineBuf.indexOf("\n")) >= 0) {
                  const line = lineBuf.slice(0, i).trim();
                  lineBuf = lineBuf.slice(i + 1);
                  if (!line.startsWith("data:")) continue;
                  const data = line.slice(5).trim();
                  if (data === "[DONE]") continue;
                  try {
                    const j = JSON.parse(data);
                    if (j.error) {
                      const msg = j.error.message || "Model error";
                      failure = { limit: isLimit(+j.error.code || 0, msg), error: msg };
                      break;
                    }
                    const d = j.choices?.[0]?.delta;
                    if (d && (d.content || d.reasoning || d.reasoning_content)) started = true;
                  } catch {
                    /* partial or non-JSON line */
                  }
                }
              }

              if (failure || closed) {
                ctrl.abort();
                reader.cancel().catch(() => {});
                if (closed) break;
                send(event({ nh: "failed", model, ...failure }));
                continue;
              }

              // This model is answering: replay what we buffered, then pass the rest through.
              send(event({ nh: "start", model, ms: Date.now() - t0 }));
              send(enc.encode(seen));
              try {
                while (!closed) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  send(enc.encode(dec.decode(value, { stream: true })));
                }
              } catch {
                /* upstream dropped mid-answer; the page notices the missing finish and continues */
              }
              if (!closed) out.close();
              return;
            }
            if (!closed) {
              send(event({ nh: "exhausted" }));
              out.close();
            }
          },
          cancel() {
            closed = true;
            current?.abort();
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            "X-Accel-Buffering": "no",
          },
        });
      },
    },
  },
});
