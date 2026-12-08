<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- AI chat calls go through the server route /api/chat (Groq or OpenRouter per model `provider`); keys stay in server secrets, never in the browser.
- The built-in AI model list is `src/lib/models.ts` (served at /api/models). Add or remove models there, not in public/new-horizon.html. Tags: `reasoning`, `fast`, `vision` (vision = model accepts images).
- /api/chat takes an ordered `candidates` list and fails over between them server-side; /api/search uses TAVILY_API_KEY or BRAVE_API_KEY if set, otherwise Wikipedia.
- After changing public/new-horizon.html, bump the `?v=` number in src/routes/index.tsx.
- Accounts are username + password: the UI maps a username to a synthetic email (<name>@users.newhorizon.app) with auto-confirm on, since there is no real email; password reset by email is not possible. Guest chats stay in localStorage; signed-in chats save to public.profiles.chats (images stripped).
- Hurty (provider `hurty`) has no fixed URL: `src/lib/hurty.ts` reads its Hugging Face status note per request and uses `<url>/v1`; key is the HURTY_API_KEY secret. Server routes replace Supabase Edge Functions on this stack.
