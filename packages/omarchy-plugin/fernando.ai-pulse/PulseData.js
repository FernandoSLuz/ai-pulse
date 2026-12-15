// Shared with the QML bar and its isolated regression tests. No network I/O.
// WidgetButton owns its Text children, so escape markup before handing it text.
function widgetText(value) {
  return String(value || "").slice(0, 650)
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/&/g, "＆").replace(/</g, "‹").replace(/>/g, "›")
}

function score(value) {
  return typeof value === "number" && isFinite(value) && value >= 0 ? value.toFixed(1) : "—"
}

function modelLink(value) {
  if (typeof value !== "string") return ""
  if (value === "https://livebench.ai/") return value
  return /^https:\/\/artificialanalysis\.ai\/models\/[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/.test(value) ? value : ""
}

function degraded(state, outcome) {
  return state === "error" || state === "degraded" ||
    (state === "ready" && !!outcome && outcome.source === "rules" && outcome.degraded === true)
}

function snapshot(text) {
  if (!text || text.length > 8388608) throw new Error("Invalid snapshot size")
  var data = JSON.parse(text)
  if (!data || !Array.isArray(data.models) || data.models.length > 3000 ||
      data.models.some(function (m) {
        return !m || typeof m.name !== "string" || m.name.length > 512 ||
          typeof m.slug !== "string" || m.slug.length > 1024 ||
          typeof m.intelligence !== "number" || !isFinite(m.intelligence) || m.intelligence < 0
      })) throw new Error("Unexpected model rows")
  return data
}
