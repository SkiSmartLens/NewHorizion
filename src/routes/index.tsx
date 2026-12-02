import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "New Horizon AI" }] }),
  component: Index,
});

function Index() {
  return (
    <iframe
      src="/new-horizon.html?v=10"
      title="New Horizon AI"
      className="fixed inset-0 h-screen w-screen border-0"
    />
  );
}
