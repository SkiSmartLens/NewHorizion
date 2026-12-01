import { createFileRoute } from "@tanstack/react-router";

// Proxies chat to Groq or OpenRouter so API keys stay on the server.
const PROVIDERS = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", key: "GROQ_API_KEY" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", key: "OPENROUTER_API_KEY" },
} as const;

const MAX_MESSAGES = 200;
const MAX_TOTAL_CHARS = 200_000;
const CONNECT_TIMEOUT_MS = 30_000;
const ROLES = new Set(["system", "user", "assistant"]);

const fail = (status: number, message: string) => Response.json({ error: { message } }, { status });

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: { provider?: string; model?: string; messages?: unknown };
        try {
          body = await request.json();
        } catch {
          return fail(400, "Bad request");
        }
        const provider = body.provider as keyof typeof PROVIDERS;
        const p = PROVIDERS[provider];
        const model = typeof body.model === "string" ? body.model.trim() : "";
        if (!p || !model || model.length > 200) return fail(400, "Bad request");

        // Only free OpenRouter models, so nobody can spend credits on the server's key.
        if (provider === "openrouter" && !model.endsWith(":free")) {
          return fail(400, "Only free OpenRouter models (IDs ending in :free) are allowed");
        }

        if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_MESSAGES) {
          return fail(400, "Bad request");
        }
        let total = 0;
        const messages: { role: string; content: string }[] = [];
        for (const m of body.messages as unknown[]) {
          const r = m as { role?: unknown; content?: unknown };
          if (!r || typeof r.role !== "string" || !ROLES.has(r.role) || typeof r.content !== "string") {
            return fail(400, "Bad request");
          }
          total += r.content.length;
          messages.push({ role: r.role, content: r.content });
        }
        if (total > MAX_TOTAL_CHARS) return fail(413, "Conversation is too long");

        const key = process.env[p.key];
        // 503 so the client treats it like an unavailable model and moves on to the next one.
        if (!key) return fail(503, `${provider} is not configured on the server`);

        const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
        if (provider === "openrouter") {
          headers["X-Title"] = "New Horizon AI";
          headers["HTTP-Referer"] = new URL(request.url).origin;
        }

        // Time out only the connection; once the stream starts it may run as long as it needs.
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), CONNECT_TIMEOUT_MS);
        request.signal?.addEventListener("abort", () => ctrl.abort());
        let upstream: Response;
        try {
          upstream = await fetch(p.url, {
            method: "POST",
            headers,
            signal: ctrl.signal,
            body: JSON.stringify({ model, stream: true, messages }),
          });
        } catch {
          return fail(504, `${provider} did not respond`);
        } finally {
          clearTimeout(timer);
        }

        if (!upstream.ok) {
          let message = `${provider} returned HTTP ${upstream.status}`;
          try {
            const j = await upstream.json();
            message = j?.error?.message || j?.message || message;
          } catch {
            /* keep default message */
          }
          return fail(upstream.status, message);
        }

        return new Response(upstream.body, {
          status: 200,
          headers: {
            "Content-Type": upstream.headers.get("Content-Type") ?? "text/event-stream",
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
