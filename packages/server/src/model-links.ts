import { liveModel } from "./shared/measurements.js";
import { LIVE_ROOT } from "./shared/livebench.js";
import { modelUrl } from "./shared/aa.js";

/** Link benchmark results to their exact source configuration. */
export function getModelLink(slug: string, _creator: string): string | null {
  if (!slug) return null;
  // Link each result to the evidence for that exact tested configuration.
  return liveModel({slug}) ? LIVE_ROOT : modelUrl(slug);
}

export function withModelLinks<T extends { slug: string; creator: string }>(
  models: T[]
): (T & { url: string | null })[] {
  return models.map((m) => ({ ...m, url: getModelLink(m.slug, m.creator) }));
}
