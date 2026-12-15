import { MODELS, recommend } from "../shared/models.js";

export type LocalAiProfile = keyof typeof MODELS | "light" | "balanced";

export interface LocalAiModelSpec {
  id: string;
  label: string;
  repo: string;
  revision: string;
  file: string;
  sha256: string;
  sizeBytes: number;
  minRamBytes: number;
  license?: string;
  quantization?: string;
  source?: string;
  usage?: string;
}

export interface LocalAiRuntimeSpec {
  version: string;
  url: string;
  sha256: string;
  archive: "tar.gz" | "zip";
  executable: string;
  sizeBytes?: number;
}

// Pinned to published upstream artifacts. The LFS oid is SHA-256 and the
// release asset digest is supplied by GitHub's release API.
export const LOCAL_AI_MODELS: Record<LocalAiProfile, LocalAiModelSpec> = {
  ...MODELS,
  // Existing installations keep working until the user chooses an upgrade.
  light: {
    id: "qwen3.5-0.8b-q4",
    label: "Qwen3.5 0.8B · Light",
    repo: "ggml-org/Qwen3.5-0.8B-GGUF",
    revision: "8fea620810c4afa23dd6443f999a48574c1611a3",
    file: "Qwen3.5-0.8B-Q4_0.gguf",
    sha256: "57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf",
    sizeBytes: 563036064,
    minRamBytes: 4 * 1024 ** 3,
  },
  balanced: {
    id: "qwen3-1.7b-q8",
    label: "Qwen3 1.7B (Q8_0)",
    repo: "Qwen/Qwen3-1.7B-GGUF",
    revision: "90862c4b9d2787eaed51d12237eafdfe7c5f6077",
    file: "Qwen3-1.7B-Q8_0.gguf",
    sha256: "061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a",
    sizeBytes: 1834426016,
    minRamBytes: 8 * 1024 ** 3,
  },
};

// b13304 no longer provides an Intel Mac binary. Keep the audited CPU
// build on that target and for manifests created before 2.1.
type Asset = readonly [file: string, sizeBytes: number, sha256: string];
const CPU_ASSETS: Record<string, Record<string, Asset>> = {
  b11474: {
    "linux-x64": ["ubuntu-x64.tar.gz", 17737147, "98abe0fac169db55712ce96b0e30adf99fa47fa5386fddef8fef84fe21f4a690"],
    "linux-arm64": ["ubuntu-arm64.tar.gz", 13728127, "9631a59cd041905c3a4eec61a2c8ef3cc60ada44f16c32952e1db121614911f4"],
    "win32-x64": ["win-cpu-x64.zip", 19440991, "5a39102a1b27d75ab8a9d777c6cf2ce373c468265dc1797a2566dec085501a95"],
    "win32-arm64": ["win-cpu-arm64.zip", 12269479, "2874f37ef48f12edfab2346f3857d7c866f4d423b2e9da045baf14312201db71"],
    "darwin-x64": ["macos-x64.tar.gz", 11530937, "46381da99834f84ead41c78d091c9137755bac27d9423e56ea1fd0bc51104d60"],
    "darwin-arm64": ["macos-arm64.tar.gz", 12011955, "ae7f002f2b477d14fea8ac4d93438684344cd18ec10d2b0ee9d5518b2a74def5"],
  },
  b13304: {
    "linux-x64": ["ubuntu-x64.tar.gz", 24341592, "d7de277f65d7238fd8751d9e784e20a87e6db1b2c89204f0d042378ad310c805"],
    "linux-arm64": ["ubuntu-arm64.tar.gz", 19809353, "4b7fc8c3cc08d5d9afbdc7036ad7e79e1dce1c2cfd4e0717d083b8bc7ca5a882"],
    "win32-x64": ["win-cpu-x64.zip", 27307322, "8faafd3b3c02daf102bfcfba21714a6299b1d71511fea34f28cf6c262e90dead"],
    "win32-arm64": ["win-cpu-arm64.zip", 15245992, "9894bfa902cc1a5b773735b380eb80f76643c98ef4760b6200a26233ef5cc12d"],
    "darwin-arm64": ["macos-arm64.tar.gz", 17586324, "6c4d5ed3789979c6fc1849fea865f81e1bb3cc076eda7c2dfeb5b8a00e27f769"],
  },
};

export function runtimeSpec(platform: NodeJS.Platform, arch: string, legacy = false): LocalAiRuntimeSpec | null {
  const target = platform + "-" + arch;
  const version = !legacy && CPU_ASSETS.b13304[target] ? "b13304" : "b11474";
  const asset = CPU_ASSETS[version][target];
  if (!asset) return null;
  const [file, sizeBytes, sha256] = asset;
  return {
    version, sha256, sizeBytes,
    url: `https://github.com/ggml-org/llama.cpp/releases/download/${version}/llama-${version}-bin-${file}`,
    archive: platform === "win32" ? "zip" : "tar.gz",
    executable: platform === "win32" ? "llama-server.exe" : "llama-server",
  };
}

export function chooseProfile(ramBytes: number, availableBytes = ramBytes): LocalAiProfile {
  return recommend(ramBytes, availableBytes) ?? "compact";
}
