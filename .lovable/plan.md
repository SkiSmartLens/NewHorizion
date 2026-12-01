# Remove all Nemotron models

## What changes
- The model list drops all four Nemotron models: Nemotron 3, Nemotron 3.5 VL, Nemotron Lightning and Nemotron Nano.
- Remaining models: Gemma 4, Gemma 4 26B, GPT-OSS 120B (Groq) and Qwen 3.8 (Groq).
- The chat page's backup list (used only if the main list can't load) also drops Nemotron 3.
- The NVIDIA free-endpoint notice (the short line above the model buttons and its "Read the full notice" dialog) is removed, since it only applies to NVIDIA models.
- People who had a Nemotron model saved in their own custom model list will no longer have it tried: their saved list is cleaned of Nemotron entries when the page loads.

## What stays the same
- Automatic switching to the next model on limits, keeping the conversation.
- Images still go to Gemma models (both can read pictures).
- Hard questions go first to GPT-OSS 120B, the only remaining "reasoning" model.

## Technical details
- `src/lib/models.ts`: delete the four `nvidia/nemotron-*` entries.
- `public/new-horizon.html`: remove the Nemotron entry from `FALLBACK_MODELS`; remove the notice line and `#discOverlay` dialog plus their open/close script; filter ids starting with `nvidia/` out of the stored `customModels` and `serverModels` on load.
- Bump the `?v=` number in `src/routes/index.tsx`.
- Check: open the preview fresh, confirm no Nemotron in the model picker, no notice, and a test message gets a reply.
