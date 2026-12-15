import { CAPABILITIES, AA_URL, AA_API_DOCS, REFERENCE_TESTS } from "./shared/aa.js";
import { LABS } from "./shared/curation.js";
import { liveCreator, liveModel } from "./shared/measurements.js";

export function usesRanking(source) {
  return source === "ranked" || CAPABILITIES.some(item => source === item.key);
}
export function matchesLab(model, selection, labs) {
  return !selection || selection === "all" || LABS.some(lab => {
    const included = selection === "mine" ? labs.includes(lab.name) : selection === lab.name;
    return included && lab.match.some(alias => alias.toLowerCase() === model.creator?.toLowerCase());
  });
}

export function boardOptions(boards, snapshot) {
  const models = snapshot?.testedModels ?? [];
  const live = !models.length || liveModel(models[0]);
  const indices = live ? [] : CAPABILITIES.filter(c => models.some(m => Number.isFinite(m.evaluations?.[c.key])));
  const suites = boards.find(board=>board.id==="livebench")?.columns ?? [];
  const options = [
    new Option(live ? "LiveBench · model ranking" : "AA · Intelligence Index", "ranked"),
    ...indices.map(test => new Option("AA · " + test.label + " Index", test.key)),
    ...suites.map(column => new Option("LiveBench · " + column.key, "livebench:" + column.key)),
    ...boards.map(board => new Option(live && board.id === "livebench" ? "LiveBench · suite details" : board.name, board.id)),
  ];
  return options;
}
export function referenceLinks(container) {
  for (const test of REFERENCE_TESTS) {
    const row = document.createElement("p");
    const link = document.createElement("a");
    link.href = "https://artificialanalysis.ai/evaluations/" + test.key;
    link.target = "_blank";
    link.rel = "noreferrer noopener";
    link.textContent = test.label;
    row.append(link, " · " + test.description);
    container.append(row);
  }
}

export function capabilityBoard(key, snapshot, selection, labs) {
  const test = CAPABILITIES.find(t => t.key === key);
  if (!test) return null;
  const rows = (snapshot?.testedModels ?? []).filter(model =>
    !liveModel(model) && matchesLab(model, selection, labs) && Number.isFinite(model.evaluations?.[key]))
    .map(model => ({
      id: model.slug, name: model.name, url: model.url, detail: model.creator, score: model.evaluations[key],
    })).sort((a,b) => b.score - a.score);
  return {
    name: "Artificial Analysis · " + test.label + " Index",
    description: "Index points reported by the Free API. Only configurations with a published result appear.",
    entityLabel: "Tested configuration", metricLabel: "Index points", rows,
    sourceUrl: AA_URL, methodologyUrl: AA_API_DOCS, fetchedAt: snapshot?.updatedAt,
    stale: snapshot?.health?.stale, error: snapshot?.health?.warning,
  };
}

export function selectSuite(board, picker, selection, labs, quick = null) {
  const current = quick ?? picker.value;
  const suites = board?.id === "livebench" ? board.columns : [];
  picker.parentElement.hidden = Boolean(quick) || !suites.length;
  if (!suites.length) return board;
  const suite = suites.find(column => column.key === current);
  picker.replaceChildren(new Option("Overall", ""), ...suites.map(column => new Option(column.key, column.key)));
  const rows = board.rows.map(row => ({...row,detail:liveCreator(row.id)}))
    .filter(row => matchesLab({creator:row.detail},selection,labs));
  if (!suite) return quick ? null : {...board,rows};
  picker.value = suite.key;
  return {
    ...board, name:board.name + " · " + suite.key, metricLabel: "Suite / 100",
    description:"Mean of the tasks in this suite. Only complete suite results are shown.",
    rows:rows.filter(row => Number.isFinite(row.values[suite.key]))
      .map(row => ({...row, score: row.values[suite.key], warning: undefined}))
      .sort((a,b) => b.score - a.score),
  };
}
