import { createFileRoute } from "@tanstack/react-router";
import { hurtyBase } from "../../../lib/hurty";

// Lists the models Hurty serves right now; the key stays on the server.
export const Route = createFileRoute("/api/hurty/models")({
  server: {
    handlers: {
      GET: async () => {
        const base = await hurtyBase();
        if (!base) return Response.json({ online: false, error: "Hurty is offline", models: [] });
        const key = process.env["HURTY_API_KEY"];
        if (!key) return Response.json({ online: true, error: "Not configured", models: [] }, { status: 500 });
        try {
          const r = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${key}` } });
          const j = (await r.json()) as { data?: { id?: unknown }[] };
          const models = (j.data ?? []).map((m) => m.id).filter((id) => typeof id === "string");
          return Response.json({ online: true, models }, { headers: { "Cache-Control": "no-store" } });
        } catch {
          return Response.json({ online: false, error: "Hurty is offline", models: [] });
        }
      },
    },
  },
});
