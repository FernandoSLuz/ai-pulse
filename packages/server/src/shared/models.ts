/** SHA-256 values are LFS object IDs of the exact, immutable files. */
export const MODELS = {
  compact: {
    id: "qwen3.5-0.8b-q4km", label: "Qwen3.5 0.8B", quantization: "Q4_K_M",
    repo: "unsloth/Qwen3.5-0.8B-GGUF", revision: "6ab461498e2023f6e3c1baea90a8f0fe38ab64d0",
    file: "Qwen3.5-0.8B-Q4_K_M.gguf", sizeBytes: 532517120,
    sha256: "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517",
    license: "Apache-2.0", source: "https://huggingface.co/Qwen/Qwen3.5-0.8B",
    minRamBytes: 4 * 1024 ** 3, usage: "For short news triage. Unreliable on comparisons. Use the tables for scores.",
  },
  standard: {
    id: "qwen3.5-2b-q4km", label: "Qwen3.5 2B", quantization: "Q4_K_M",
    repo: "unsloth/Qwen3.5-2B-GGUF", revision: "f6d5376be1edb4d416d56da11e5397a961aca8ae",
    file: "Qwen3.5-2B-Q4_K_M.gguf", sizeBytes: 1280835840,
    sha256: "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
    license: "Apache-2.0", source: "https://huggingface.co/Qwen/Qwen3.5-2B",
    minRamBytes: 8 * 1024 ** 3, usage: "For news triage and short multilingual chat. Verify numbers in the linked tables.",
  },
  efficient: {
    id: "lfm3-1.7b-q4km", label: "LFM3 1.7B", quantization: "Q4_K_M",
    repo: "LiquidAI/LFM3-1.7B-GGUF", revision: "cd0c74c575b5c416f3011b5b4c298077f26ca8c2",
    file: "LFM3-1.7B-Q4_K_M.gguf", sizeBytes: 1099627808,
    sha256: "3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4",
    license: "LFM Open License v1.0 · commercial limits", source: "https://huggingface.co/LiquidAI/LFM3-1.7B/blob/main/LICENSE",
    minRamBytes: 6 * 1024 ** 3, usage: "Experimental · missed the missing-price check. Review license before commercial use.",
  },
} as const;

export function recommend(ramBytes: number, availableBytes = ramBytes): keyof typeof MODELS | null {
  const gib = 1024 ** 3;
  if (ramBytes < 4 * gib || availableBytes < 1.5 * gib) return null;
  return ramBytes >= 8 * gib && availableBytes >= 3 * gib ? "standard" : "compact";
}
