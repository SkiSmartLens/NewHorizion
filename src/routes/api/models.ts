import { createFileRoute } from "@tanstack/react-router";
import { DEFAULT_MODELS } from "../../lib/models";

export const Route = createFileRoute("/api/models")({
  server: {
    handlers: {
      GET: async () =>
        Response.json(
          { models: DEFAULT_MODELS },
          { headers: { "Cache-Control": "public, max-age=300" } },
        ),
    },
  },
});
