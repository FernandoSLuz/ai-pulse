import { readLimitedText } from "./limited.js";
import { CAPABILITIES, modelUrl } from "../shared/aa.js";
import type { ModelRecord } from "../types.js";

const API = "https://artificialanalysis.ai/api/v2/language/models/free";
const MAX_PAGES = 20;
type Json = Record<string, unknown>;

function record(value: unknown): Json {
  if (value == null || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid AA API response");
  return value as Json;
}
function measure(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error("Invalid AA API measurement");
  return value;
}
function required(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 250) throw new Error("Invalid AA API label");
  return value.trim();
}

/** Official /free payload only. Page/version checks happen before any DB write. */
export function parsePage(input: unknown, page: number, fetchedAt: string) {
  const body = record(input);
  const version = measure(body.intelligence_index_version);
  if (!version) throw new Error("Missing Intelligence Index version");
  const pagination = record(body.pagination);
  const total = pagination.total_pages;
  const size = pagination.page_size;
  if (typeof total !== "number" || !Number.isInteger(total) || total < page || total > MAX_PAGES ||
      typeof size !== "number" || !Number.isInteger(size) || size < 1 || size > 1000 ||
      pagination.page !== page || pagination.has_more !== (page < total) ||
      !Array.isArray(body.data) || body.data.length > size || !body.data.length ||
      (page < total && body.data.length !== size)) throw new Error("Incomplete AA API page");
  const models: ModelRecord[] = [];
  for (const item of body.data) {
    const row = record(item);
    const metrics = record(row.evaluations);
    const intelligence = measure(metrics.artificial_analysis_intelligence_index);
    if (intelligence === null || row.deprecated === true) continue;
    const id = required(row.id);
    const release = required(row.slug);
    if (!/^[a-z0-9-]{1,80}$/i.test(id) || !/^[a-z0-9][a-z0-9._-]{0,179}$/i.test(release)) {
      throw new Error("Invalid AA API model ID");
    }
    const slug = release + "~" + id;
    const evaluations: Record<string, number> = {};
    for (const {key} of CAPABILITIES) {
      const value = measure(metrics["artificial_analysis_" + key + "_index"]);
      if (value !== null) evaluations[key] = value;
    }
    const pricing = record(row.pricing ?? {});
    const perf = record(row.performance_v3 ?? {});
    const priceInput = measure(pricing.price_1m_input_tokens);
    const priceOutput = measure(pricing.price_1m_output_tokens);
    models.push({
      slug, configurationId: id, name: required(row.name), creator: required(record(row.model_creator).name),
      indexVersion: "AA v" + version, intelligence, evaluations,
      coding: evaluations.coding ?? 0, math: 0,
      priceInput, priceOutput,
      priceBlended: priceInput !== null && priceOutput !== null ? (3 * priceInput + priceOutput) / 4 : null,
      speed: measure(perf.mean_output_tokens_per_second) ?? 0,
      latency: measure(perf.mean_time_to_first_token_seconds) ?? 0,
      accessibility:"Unknown", accessibilityScore:0, license:null, licenseUrl:null, weightsUrl:null,
      priceSourceUrl:modelUrl(slug), fetchedAt, url:modelUrl(slug),
    });
  }
  return { version, total, size, models };
}

export async function fetchArtificialAnalysisModels(apiKey?: string): Promise<ModelRecord[]> {
  if (!apiKey) return [];
  const fetchedAt = new Date().toISOString();
  const models = new Map<string, ModelRecord>();
  let first: ReturnType<typeof parsePage> | undefined;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await fetch(API + "?page=" + page, {
      redirect:"error", credentials:"omit", headers:{ "x-api-key":apiKey, Accept:"application/json" },
      signal:AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Artificial Analysis API HTTP " + response.status);
    }
    const part = parsePage(JSON.parse(await readLimitedText(response,8 * 1024 * 1024)),page,fetchedAt);
    first ??= part;
    if (part.version !== first.version || part.total !== first.total || part.size !== first.size) {
      throw new Error("AA API version or pagination changed mid-refresh");
    }
    for (const model of part.models) {
      if (models.has(model.configurationId!)) throw new Error("Duplicated AA API configuration");
      models.set(model.configurationId!,model);
    }
    if (page === part.total) break;
  }
  if (!models.size) throw new Error("No scored AA API models");
  return [...models.values()].sort((a,b) => b.intelligence - a.intelligence);
}
