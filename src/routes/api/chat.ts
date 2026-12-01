import { createFileRoute } from "@tanstack/react-router";

// Proxies chat to Groq or OpenRouter so API keys stay on the server.
const PROVIDERS = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", key: "GROQ_API_KEY" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", key: "OPENROUTER_API_KEY" },
} as const;

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: { provider?: string; model?: string; messages?: unknown };
        try { body = await request.json(); } catch { return Response.json({ error: { message: "Bad request" } }, { status: 400 }); }
        const p = PROVIDERS[body.provider as keyof typeof PROVIDERS];
        if (!p || typeof body.model !== "string" || !Array.isArray(body.messages) || body.messages.length > 200) {
          return Response.json({ error: { message: "Bad request" } }, { status: 400 });
        }
        const key = process.env[p.key];
        if (!key) return Response.json({ error: { message: "Provider not configured" } }, { status: 500 });
        const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
        if (body.provider === "openrouter") headers["X-Title"] = "New Horizon AI";
        const upstream = await fetch(p.url, {
          method: "POST",
          headers,
          body: JSON.stringify({ model: body.model, stream: true, messages: body.messages }),
        });
        return new Response(upstream.body, {
          status: upstream.status,
          headers: { "Content-Type": upstream.headers.get("Content-Type") ?? "text/event-stream", "Cache-Control": "no-store" },
        });
      },
    },
  },
});
