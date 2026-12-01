// The built-in AI models for New Horizon. The chat page loads this list from /api/models,
// so adding or removing a model here reaches every user without clearing their browser storage.
//
// tags drive automatic routing:
//   reasoning: tried first for code, math and long, complex questions
//   fast:      tried first for short, simple messages
//   vision:    can read images; only these models get messages with pictures
export type ModelTag = "reasoning" | "fast" | "vision";
export type Provider = "openrouter" | "groq";
export interface ModelInfo {
  id: string;
  name: string;
  provider: Provider;
  tags: ModelTag[];
}

export const DEFAULT_MODELS: ModelInfo[] = [
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b:free",
    name: "Nemotron 3",
    provider: "openrouter",
    tags: ["reasoning"],
  },
  { id: "google/gemma-4-31b-it:free", name: "Gemma 4", provider: "openrouter", tags: ["vision"] },
  {
    id: "google/gemma-4-26b-a4b-it:free",
    name: "Gemma 4 26B",
    provider: "openrouter",
    tags: ["fast", "vision"],
  },
  {
    id: "nvidia/nemotron-3.5-super-vl:free",
    name: "Nemotron 3.5 VL",
    provider: "openrouter",
    tags: ["vision"],
  },
  {
    id: "nvidia/nemotron-3.5-lightning:free",
    name: "Nemotron Lightning",
    provider: "openrouter",
    tags: ["fast"],
  },
  {
    id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    name: "Nemotron Nano",
    provider: "openrouter",
    tags: ["reasoning", "vision"],
  },
  {
    id: "openai/gpt-oss-120b",
    name: "GPT-OSS 120B",
    provider: "groq",
    tags: ["reasoning", "fast"],
  },
  { id: "qwen/qwen3.8-27b", name: "Qwen 3.8", provider: "groq", tags: ["fast"] },
];
