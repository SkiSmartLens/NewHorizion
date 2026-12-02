import { createFileRoute } from "@tanstack/react-router";

const DECISIONS_URL = "https://openrouter.ai/api/alpha/decisions";
const MAX_STATE_CHARS = 50_000;
const MAX_QUESTIONS = 20;

const fail = (status: number, message: string) =>
  Response.json({ error: { message } }, { status });

export const Route = createFileRoute("/api/decisions")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env["OPENROUTER_API_KEY"];
        if (!key) return fail(503, "OPENROUTER_API_KEY is not configured on the server");

        let body: Record<string, unknown>;
        try {
          body = await request.json();
        } catch {
          return fail(400, "Bad JSON request");
        }

        const state = body["state"];
        const questions = body["questions"];
        if (
          (typeof state !== "string" && !Array.isArray(state) && (typeof state !== "object" || state === null)) ||
          !questions || typeof questions !== "object" || Array.isArray(questions) ||
          Object.keys(questions).length === 0 ||
          Object.keys(questions).length > MAX_QUESTIONS
        ) {
          return fail(400, "state and questions are required");
        }

        if (JSON.stringify(state).length > MAX_STATE_CHARS) {
          return fail(413, "State is too large");
        }

        const payload = {
          model: "perplexity/pplx-decider-v1.3:free",
          state,
          questions,
        };

        let upstream: Response;
        try {
          upstream = await fetch(DECISIONS_URL, {
            method: "POST",
            signal: AbortSignal.timeout(30_000),
            headers: {
              Authorization: `Bearer ${key}`,
              "Content-Type": "application/json",
              "HTTP-Referer": new URL(request.url).origin,
              "X-Title": "New Horizon AI",
            },
            body: JSON.stringify(payload),
          });
        } catch (error) {
          return fail(502, error instanceof Error ? error.message : "OpenRouter did not respond");
        }

        const text = await upstream.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return fail(502, "OpenRouter returned an invalid decisions response");
        }

        if (!upstream.ok) {
          const message =
            typeof parsed === "object" && parsed !== null && "error" in parsed
              ? String((parsed as { error: { message?: unknown } }).error?.message ?? `HTTP ${upstream.status}`)
              : `HTTP ${upstream.status}`;
          return fail(upstream.status, message);
        }

        return Response.json(parsed, {
          headers: { "Cache-Control": "no-store" },
        });
      },
    },
  },
});
