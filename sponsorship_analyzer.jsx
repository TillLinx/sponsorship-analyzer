import { useEffect, useMemo, useRef, useState } from "react";

const PROFILE_KEY = "sponsorship-analyzer:profile";
const COOPERATED_KEY = "sponsorship-analyzer:cooperated";
const ACCESS_KEY = "sponsorship-analyzer:access-code";

const EMPTY_PROFILE = {
  name: "",
  type: "",
  city: "",
  schedule: "",
  audience: "",
  scale: "",
  rights: "",
  exclusives: [],
};

const TIER_ORDER = ["值得接触", "观察", "排除", "证据不足"];

const TIER_TONE = {
  值得接触: "tone-ok",
  观察: "tone-warn",
  排除: "tone-bad",
  证据不足: "tone-mut",
};

const TIER_CARD = {
  值得接触: "card-ok",
  观察: "card-warn",
  排除: "card-bad",
  证据不足: "card-mut",
};

const ERROR_HINTS = {
  invalid_input: "输入有误，请检查后重试。",
  unauthorized: "访问码无效，请在页面顶部重新输入访问码。",
  rate_limited: "请求过于频繁，请一分钟后再试。",
  model_timeout: "模型响应超时，请稍后重试；已抓到的证据仍然有效。",
  model_failed: "模型调用失败，请稍后重试；已抓到的证据仍然有效。",
  missing_key: "服务端未配置模型密钥，请联系工具提供者。",
  network: "网络请求失败，请检查网络后重试。",
  timeout: "请求超时，请重试。",
};

const OUTREACH_ITEMS = [
  ["wechat", "微信开场白"],
  ["emailSubject", "邮件标题"],
  ["emailBody", "邮件正文"],
  ["referral", "转介绍话术"],
];

const PROFILE_BASIC_FIELDS = [
  { key: "name", label: "项目名", placeholder: "例如：XX 电子音乐节", maxLength: 60, required: true },
  { key: "type", label: "类型", placeholder: "音乐节 / 演出 / 赛事 / 内容 IP", maxLength: 40 },
  { key: "city", label: "城市", placeholder: "例如：成都", maxLength: 40 },
  { key: "schedule", label: "档期", placeholder: "例如：2026-06", maxLength: 40 },
];

const PROFILE_DETAIL_FIELDS = [
  { key: "audience", label: "观众画像", placeholder: "年龄、性别、城市层级…", maxLength: 300, span: true },
  { key: "scale", label: "量级", placeholder: "现场人数、线上曝光…", maxLength: 300 },
  { key: "rights", label: "权益包", placeholder: "可给的露出位与形式：冠名、展位、联名…", maxLength: 300 },
];

const SAMPLE_PROFILE = {
  name: "2026 成都电子音乐节",
  type: "音乐节",
  city: "成都",
  schedule: "2026-06",
  audience: "18-30 岁城市青年，女性约 60%，一二线为主",
  scale: "现场 2 万人，线上曝光 5000 万",
  rights: "舞台冠名、现场展位、社媒联名、票务权益",
  exclusives: ["啤酒", "饮料"],
};

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: keep in memory only
  }
}

function loadProfile() {
  const raw = readStorage(PROFILE_KEY, null);
  if (!raw || typeof raw !== "object") return { ...EMPTY_PROFILE };
  const text = (value) => (typeof value === "string" ? value : "");
  return {
    name: text(raw.name),
    type: text(raw.type),
    city: text(raw.city),
    schedule: text(raw.schedule),
    audience: text(raw.audience),
    scale: text(raw.scale),
    rights: text(raw.rights),
    exclusives: Array.isArray(raw.exclusives) ? raw.exclusives.map(String).filter(Boolean) : [],
  };
}

function loadCooperated() {
  const raw = readStorage(COOPERATED_KEY, []);
  return Array.isArray(raw) ? raw.map(String).filter(Boolean) : [];
}

function createRequest(timeoutMs = 45000) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    abort: () => controller.abort(),
    timedOut: () => timedOut,
    dispose: () => clearTimeout(timer),
  };
}

async function apiPost(path, body, signal) {
  const headers = { "Content-Type": "application/json" };
  const code = readStorage(ACCESS_KEY, "");
  if (code) headers["x-access-code"] = code;

  let response;
  try {
    response = await fetch(path, { method: "POST", headers, body: JSON.stringify(body), signal });
  } catch (error) {
    if (error?.name === "AbortError") throw Object.assign(new Error("cancelled"), { code: "cancelled" });
    throw Object.assign(new Error("网络请求失败"), { code: "network" });
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const err = data?.error || {};
    throw Object.assign(new Error(err.message || `HTTP ${response.status}`), {
      code: err.code || "unknown",
      status: response.status,
    });
  }
  return data;
}

function describeError(error) {
  return ERROR_HINTS[error?.code] || error?.message || "请求失败，请重试。";
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatUtc8(iso) {
  const date = iso ? new Date(iso) : new Date();
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} ${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())} (UTC+8)`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(url) {
  return /^https?:\/\//i.test(String(url || "")) ? String(url) : "#";
}

function profileMeta(profile) {
  return [profile.type, profile.city, profile.schedule].filter(Boolean).join(" · ");
}

function formatSourceCoverage(sourceStatus) {
  const list = Array.isArray(sourceStatus) ? sourceStatus : [];
  const ok = list.filter((source) => source.ok).map((source) => `${source.name} ${source.itemCount} 条`);
  const bad = list.filter((source) => !source.ok).map((source) => `${source.name} 不可用`);
  return [...ok, ...bad].join("、") || "无";
}

function isCooperatedBrand(brand, cooperated) {
  const target = String(brand || "").trim().toLowerCase();
  if (!target) return false;
  return (cooperated || []).some((item) => String(item || "").trim().toLowerCase() === target);
}

function applyCooperatedResults(results, cooperated) {
  const rank = { 值得接触: 0, 观察: 1, 排除: 2, 证据不足: 3 };
  return (results || [])
    .map((result) => {
      const wasHit = Boolean(result.criteria?.cooperation?.hit);
      const nowHit = isCooperatedBrand(result.brand, cooperated);
      if (nowHit === wasHit) {
        return wasHit
          ? result
          : { ...result, criteria: { ...result.criteria, cooperation: { hit: false, reason: "" } } };
      }
      if (!nowHit) return result;
      return {
        ...result,
        tier: result.tier === "证据不足" ? "证据不足" : "排除",
        criteria: { ...result.criteria, cooperation: { hit: true, reason: "已标记为已合作" } },
        outreach: null,
      };
    })
    .sort((a, b) => (rank[a.tier] ?? 9) - (rank[b.tier] ?? 9));
}

const ACTION_PRIORITY = ["代言", "联名", "新品", "campaign", "出海", "门店", "其他"];

function brandHitsExclusive(brand, exclusives) {
  const text = String(brand || "").trim().toLowerCase();
  if (!text) return false;
  return (exclusives || []).some((word) => {
    const needle = String(word || "").trim().toLowerCase();
    return Boolean(needle) && text.includes(needle);
  });
}

function pickAutoCandidateIds(items, exclusives = [], cooperated = []) {
  const coopKeys = new Set((cooperated || []).map((brand) => String(brand || "").trim().toLowerCase()));
  const ranked = [];
  const seen = new Set();
  for (const item of items || []) {
    const brand = String(item.brand || "").trim();
    if (!brand) continue;
    const key = brand.toLowerCase();
    if (seen.has(key) || coopKeys.has(key) || brandHitsExclusive(brand, exclusives)) continue;
    seen.add(key);
    const actionRank = ACTION_PRIORITY.indexOf(item.actionType);
    ranked.push({
      key,
      rank: actionRank === -1 ? ACTION_PRIORITY.length : actionRank,
      dated: item.publishedAt ? 0 : 1,
    });
  }
  ranked.sort((a, b) => a.rank - b.rank || a.dated - b.dated);
  const chosenKeys = new Set(ranked.slice(0, 8).map((entry) => entry.key));
  return new Set(
    (items || [])
      .filter((item) => item.brand && chosenKeys.has(String(item.brand).trim().toLowerCase()))
      .map((item) => item.id)
  );
}

function buildCandidatesFrom(items, selectedIds, manualBrands = []) {
  const byBrand = new Map();
  for (const item of items || []) {
    if (!selectedIds.has(item.id) || !item.brand) continue;
    if (!byBrand.has(item.brand)) byBrand.set(item.brand, { brand: item.brand, evidence: [] });
    const entry = byBrand.get(item.brand);
    if (entry.evidence.length < 6) {
      entry.evidence.push({
        title: item.title,
        url: item.url,
        sourceName: item.sourceName,
        publishedAt: item.publishedAt,
      });
    }
  }
  for (const brand of manualBrands) {
    if (byBrand.has(brand)) continue;
    const needle = brand.toLowerCase();
    const evidence = (items || [])
      .filter((item) => item.title.toLowerCase().includes(needle))
      .slice(0, 6)
      .map((item) => ({
        title: item.title,
        url: item.url,
        sourceName: item.sourceName,
        publishedAt: item.publishedAt,
      }));
    byBrand.set(brand, { brand, evidence });
  }
  return [...byBrand.values()];
}

function buildReportText({ profile, results, assessedAt, scan }) {
  const lines = ["赞助线索报告"];
  lines.push(`项目：${profile.name}${profileMeta(profile) ? `（${profileMeta(profile)}）` : ""}`);
  lines.push(`数据时点：${formatUtc8(assessedAt)}`);
  if (scan?.generatedAt) lines.push(`扫描时点：${formatUtc8(scan.generatedAt)}`);
  if (scan?.sourceStatus) lines.push(`扫描来源：${formatSourceCoverage(scan.sourceStatus)}`);
  lines.push("");

  for (const tier of TIER_ORDER) {
    const group = results.filter((result) => result.tier === tier);
    if (!group.length) continue;
    lines.push(`【${tier}】${group.length} 个`);
    for (const result of group) {
      lines.push(`- ${result.brand}${result.brandCategory ? `｜${result.brandCategory}` : ""}`);
      for (const reason of result.reasons || []) lines.push(`  理由：${reason}`);
      for (const evidence of result.evidence || []) {
        const num = evidence.idx ? `#${evidence.idx}` : "";
        lines.push(`  证据${num}：${evidence.sourceName || "来源"}${evidence.publishedAt ? ` · ${evidence.publishedAt}` : ""} · ${evidence.title}`);
        lines.push(`        ${evidence.url}`);
      }
      if (result.outreach) {
        for (const [key, label] of OUTREACH_ITEMS) {
          if (result.outreach[key]) lines.push(`  ${label}：${result.outreach[key]}`);
        }
      }
    }
    lines.push("");
  }

  lines.push("——");
  lines.push("证据来自营销媒体列表页标题与链接，日期取自列表页，可能缺失。");
  lines.push("本报告由 AI 辅助整理，经人工校验后交付。未获取 ≠ 不存在。");
  return lines.join("\n");
}

function buildReportHtml({ profile, results, assessedAt, scan }) {
  const scanMeta = scan?.generatedAt
    ? `<br/>扫描时点：${escapeHtml(formatUtc8(scan.generatedAt))}`
    : "";
  const sourceMeta = scan?.sourceStatus
    ? `<br/>扫描来源：${escapeHtml(formatSourceCoverage(scan.sourceStatus))}`
    : "";

  const tierBlocks = TIER_ORDER.map((tier) => {
    const group = results.filter((result) => result.tier === tier);
    if (!group.length) return "";
    const cards = group
      .map((result) => {
        const reasons = (result.reasons || []).map((reason) => `<li>${escapeHtml(reason)}</li>`).join("");
        const evidence = (result.evidence || [])
          .map((item) => {
            const meta = [item.sourceName, item.publishedAt].filter(Boolean).join(" · ");
            const num = item.idx ? `<span class="num">#${escapeHtml(item.idx)}</span>` : "";
            return `<div class="ev">${num}<a href="${escapeHtml(safeHref(item.url))}" target="_blank" rel="noreferrer">${escapeHtml(item.title)}</a><span>${escapeHtml(meta)}</span></div>`;
          })
          .join("");
        const outreach = result.outreach
          ? `<div class="outreach">${OUTREACH_ITEMS.filter(([key]) => result.outreach[key])
              .map(([key, label]) => `<div><b>${escapeHtml(label)}</b><p>${escapeHtml(result.outreach[key])}</p></div>`)
              .join("")}</div>`
          : "";
        return `<article class="card">
  <h3>${escapeHtml(result.brand)}${result.brandCategory ? ` <small>${escapeHtml(result.brandCategory)}</small>` : ""}</h3>
  <ul class="reasons">${reasons}</ul>
  ${evidence ? `<div class="evidence">${evidence}</div>` : ""}
  ${outreach}
</article>`;
      })
      .join("\n");
    return `<section class="tier"><h2>${escapeHtml(tier)} <span>${group.length}</span></h2>${cards}</section>`;
  }).join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>赞助线索报告 · ${escapeHtml(profile.name)}</title>
<style>
  body { margin: 0; padding: 28px 20px 60px; background: #ffffff; color: #1a1d21; font-family: -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; line-height: 1.65; }
  main { max-width: 760px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: #5f6670; font-size: 12px; margin: 0 0 20px; }
  h2 { font-size: 15px; margin: 26px 0 10px; }
  h2 span { color: #5f6670; font-weight: 400; font-size: 12px; }
  .card { background: #ffffff; border: 1px solid #e3e6ea; border-radius: 6px; padding: 14px 16px; margin-bottom: 10px; }
  .card h3 { font-size: 15px; margin: 0 0 8px; }
  .card h3 small { color: #5f6670; font-weight: 400; font-size: 12px; margin-left: 6px; }
  .reasons { margin: 0 0 10px; padding-left: 18px; font-size: 13px; }
  .ev { font-size: 12px; margin-bottom: 4px; }
  .ev a { color: #3d434b; word-break: break-all; }
  .ev span { color: #5f6670; margin-left: 6px; }
  .ev .num { margin: 0 4px 0 0; }
  .outreach { border-top: 1px dashed #d3d7dd; margin-top: 10px; padding-top: 8px; font-size: 13px; }
  .outreach b { font-size: 12px; color: #5f6670; }
  .outreach p { margin: 2px 0 8px; white-space: pre-wrap; }
  footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e3e6ea; color: #5f6670; font-size: 12px; }
</style>
</head>
<body>
<main>
  <h1>赞助线索报告 · ${escapeHtml(profile.name)}</h1>
  <p class="meta">${escapeHtml(profileMeta(profile))}<br/>数据时点：${escapeHtml(formatUtc8(assessedAt))}${scanMeta}${sourceMeta}</p>
  ${tierBlocks}
  <footer>本报告由 AI 辅助整理，经人工校验后交付。未获取 ≠ 不存在。<br/>证据来自营销媒体列表页标题与链接，日期取自列表页，可能缺失。<br/>数据时点：${escapeHtml(formatUtc8(assessedAt))}</footer>
</main>
</body>
</html>`;
}

function StepRail({ steps, current, onSelect }) {
  return (
    <nav className="step-rail" aria-label="流程步骤">
      {steps.map((step, index) => {
        const active = step.key === current;
        return (
          <button
            key={step.key}
            type="button"
            className={`step${active ? " step-active" : ""}`}
            onClick={() => onSelect(step.key)}
            aria-current={active ? "step" : undefined}
          >
            <span className="step-index">{index + 1}</span>
            <span className="step-body">
              <span className="step-label">{step.label}</span>
              <span className="step-hint">{step.hint}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function ScanRow({ item, selectable, selected, onToggle }) {
  return (
    <li className="scan-row">
      {selectable && (
        <input
          type="checkbox"
          className="scan-check"
          checked={selected}
          onChange={() => onToggle(item.id)}
          aria-label={`选择 ${item.brand || item.title}`}
        />
      )}
      <div className="scan-main">
        <span className="scan-title">
          {item.brand && <strong>{item.brand}</strong>}
          {item.brand && <span className="scan-sep">·</span>}
          {item.title}
        </span>
        <span className="scan-meta">
          {item.actionType && <span className="tag">{item.actionType}</span>}
          <span>{item.sourceName}</span>
          <span>{item.publishedAt || "日期未知"}</span>
          <a href={safeHref(item.url)} target="_blank" rel="noreferrer">
            原文 ↗
          </a>
        </span>
      </div>
    </li>
  );
}

function TierBadge({ tier }) {
  return <span className={`tier-badge ${TIER_TONE[tier] || "tone-mut"}`}>{tier}</span>;
}

function CriteriaRows({ result }) {
  const criteria = result.criteria || {};
  const rows = [
    ["人群重合", criteria.audience?.level, criteria.audience?.reason],
    ["场景适配", criteria.scenario?.level, criteria.scenario?.reason],
    ["时点", criteria.timing?.level, criteria.timing?.reason],
    ["品类排他", criteria.exclusivity?.hit ? "命中" : "无", criteria.exclusivity?.reason],
    ["已合作", criteria.cooperation?.hit ? "是" : "否", criteria.cooperation?.reason],
  ];
  return (
    <dl className="criteria">
      {rows.map(([label, value, reason]) => (
        <div className="criteria-row" key={label}>
          <dt>{label}</dt>
          <dd className="criteria-value">{value || "—"}</dd>
          <dd className="criteria-reason">{reason || ""}</dd>
        </div>
      ))}
    </dl>
  );
}

function ResultCard({ result, cooperated, onToggleCooperated, onCopy, copiedKey }) {
  const isCooperated = isCooperatedBrand(result.brand, cooperated);
  return (
    <article className={`result-card ${TIER_CARD[result.tier] || "card-mut"}`}>
      <header className="result-head">
        <div className="result-id">
          <h3>{result.brand}</h3>
          {result.brandCategory && <span className="result-cat">{result.brandCategory}</span>}
        </div>
        <div className="result-actions">
          <TierBadge tier={result.tier} />
          <button
            type="button"
            className={`btn-ghost btn-xs${isCooperated ? " is-on" : ""}`}
            onClick={() => onToggleCooperated(result.brand)}
          >
            {isCooperated ? "已标记合作" : "标记已合作"}
          </button>
        </div>
      </header>

      <CriteriaRows result={result} />

      {result.reasons?.length > 0 && (
        <ul className="reasons">
          {result.reasons.map((reason, index) => (
            <li key={index}>{reason}</li>
          ))}
        </ul>
      )}

      {result.evidenceIds?.length > 0 && (
        <p className="cite-line">模型引用证据：{result.evidenceIds.map((id) => `#${id}`).join("、")}</p>
      )}

      {result.evidence?.length > 0 && (
        <ol className="evidence">
          {result.evidence.map((item, index) => (
            <li key={index}>
              {item.idx && <span className="evidence-num">#{item.idx}</span>}
              <a href={safeHref(item.url)} target="_blank" rel="noreferrer">
                {item.title}
              </a>
              <span className="evidence-meta">
                {item.sourceName}
                {item.publishedAt ? ` · ${item.publishedAt}` : " · 日期未知"}
              </span>
            </li>
          ))}
        </ol>
      )}

      {result.outreach && (
        <div className="outreach">
          {OUTREACH_ITEMS.filter(([key]) => result.outreach[key]).map(([key, label]) => (
            <div className="outreach-item" key={key}>
              <div className="outreach-head">
                <span>{label}</span>
                <button
                  type="button"
                  className="btn-ghost btn-xs"
                  onClick={() => onCopy(result.outreach[key], `${result.brand}:${key}`)}
                >
                  {copiedKey === `${result.brand}:${key}` ? "已复制" : "复制"}
                </button>
              </div>
              <p>{result.outreach[key]}</p>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export default function App() {
  const [profile, setProfile] = useState(loadProfile);
  const [step, setStep] = useState(() => (loadProfile().name.trim() ? "find" : "profile"));
  const [detailsOpen, setDetailsOpen] = useState(() => {
    const saved = loadProfile();
    return (
      ["type", "city", "schedule", "audience", "scale", "rights"].some((key) => saved[key].trim()) ||
      saved.exclusives.length > 0
    );
  });
  const [cooperated, setCooperated] = useState(loadCooperated);
  const [needAccess, setNeedAccess] = useState(false);
  const [accessInput, setAccessInput] = useState("");
  const [scan, setScan] = useState({ status: "idle" });
  const [selected, setSelected] = useState(() => new Set());
  const [manualInput, setManualInput] = useState("");
  const [manualBrands, setManualBrands] = useState([]);
  const [assess, setAssess] = useState({ status: "idle" });
  const [copiedKey, setCopiedKey] = useState("");
  const [verified, setVerified] = useState(false);
  const scanReq = useRef(null);
  const assessReq = useRef(null);
  const pendingRetry = useRef(null);

  useEffect(() => {
    writeStorage(PROFILE_KEY, profile);
  }, [profile]);

  useEffect(() => {
    writeStorage(COOPERATED_KEY, cooperated);
  }, [cooperated]);

  const items = scan.status === "done" ? scan.data.items || [] : [];
  const brandedItems = items.filter((item) => item.brand);
  const unbrandedItems = items.filter((item) => !item.brand && item.reviewed);
  const unreviewedItems = items.filter((item) => !item.brand && !item.reviewed);
  const selectedItems = useMemo(() => items.filter((item) => selected.has(item.id)), [items, selected]);
  const discoveredBrands = useMemo(() => {
    const seen = new Set();
    for (const item of selectedItems) if (item.brand) seen.add(item.brand);
    return [...seen];
  }, [selectedItems]);
  const candidateBrands = useMemo(() => {
    const all = [...discoveredBrands];
    for (const brand of manualBrands) if (!all.includes(brand)) all.push(brand);
    return all;
  }, [discoveredBrands, manualBrands]);

  const setField = (key, value) => setProfile((previous) => ({ ...previous, [key]: value }));

  const setExclusivesText = (text) =>
    setProfile((previous) => ({
      ...previous,
      exclusives: text
        .split(/[,，、]/)
        .map((part) => part.trim())
        .filter(Boolean)
        .slice(0, 10),
    }));

  const toggleItem = (id) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const runScan = async (options = {}) => {
    if (scan.status === "loading") return;
    const request = createRequest();
    scanReq.current = request;
    setScan({ status: "loading" });
    try {
      const data = await apiPost("/api/discover-brands", {}, request.signal);
      setScan({ status: "done", data });
      const exclusives = options.exclusives || profile.exclusives;
      const coopBrands = options.cooperated || cooperated;
      const manualList = Array.isArray(options.manualBrandsOverride) ? options.manualBrandsOverride : manualBrands;
      const autoIds = pickAutoCandidateIds(data.items || [], exclusives, coopBrands);
      setSelected(autoIds);
      const autoCandidates = buildCandidatesFrom(data.items || [], autoIds, manualList);
      if (autoCandidates.length > 0) {
        runAssess({
          candidates: autoCandidates,
          scanData: data,
          profileOverride: options.profileOverride,
        });
      }
    } catch (error) {
      if (error.code === "cancelled") {
        setScan(request.timedOut() ? { status: "error", error: ERROR_HINTS.timeout } : { status: "idle" });
      } else if (error.status === 401) {
        pendingRetry.current = "scan";
        setNeedAccess(true);
        setScan({ status: "error", error: ERROR_HINTS.unauthorized });
      } else {
        setScan({ status: "error", error: describeError(error) });
      }
    } finally {
      request.dispose();
      scanReq.current = null;
    }
  };

  const cancelScan = () => {
    if (scanReq.current) scanReq.current.abort();
  };

  const addManual = () => {
    const parts = manualInput
      .split(/[,，、\n]/)
      .map((part) => part.trim().slice(0, 40))
      .filter(Boolean);
    if (!parts.length) return;
    setManualBrands((list) => {
      const next = [...list];
      for (const brand of parts) if (!next.includes(brand)) next.push(brand);
      return next.slice(0, 8);
    });
    setManualInput("");
  };

  const removeManual = (brand) => setManualBrands((list) => list.filter((item) => item !== brand));

  const toggleCooperated = (brand) =>
    setCooperated((list) => (list.includes(brand) ? list.filter((item) => item !== brand) : [...list, brand]));

  const startFind = () => {
    if (!profile.name.trim()) return;
    if (scan.status === "done" && items.length > 0) {
      setStep("find");
      const reuseSelection = selected.size > 0 ? selected : pickAutoCandidateIds(items, profile.exclusives, cooperated);
      if (selected.size === 0) setSelected(reuseSelection);
      const autoCandidates = buildCandidatesFrom(items, reuseSelection, manualBrands);
      if (autoCandidates.length > 0) runAssess({ candidates: autoCandidates, scanData: scan.data });
      return;
    }
    setStep("find");
    runScan();
  };

  const useSample = () => {
    const sample = { ...SAMPLE_PROFILE, exclusives: [...SAMPLE_PROFILE.exclusives] };
    setProfile(sample);
    setManualBrands([]);
    setAssess({ status: "idle" });
    setStep("find");
    runScan({
      exclusives: sample.exclusives,
      profileOverride: sample,
      manualBrandsOverride: [],
    });
  };

  const buildCandidates = () => buildCandidatesFrom(items, selected, manualBrands);

  const runAssess = async (options = {}) => {
    if (assess.status === "loading") return;
    const activeProfile = options.profileOverride || profile;
    if (!activeProfile.name.trim()) {
      setStep("profile");
      setAssess({ status: "error", error: "先填项目名，再找品牌方。" });
      return;
    }
    const candidates = options.candidates || buildCandidates();
    if (!candidates.length) {
      setAssess({ status: "error", error: "还没有可匹配的品牌方。先扫描，或手动添加品牌名。" });
      return;
    }
    if (candidates.length > 8) {
      setAssess({ status: "error", error: "品牌方最多 8 个，请减少勾选或手动品牌。" });
      return;
    }

    const request = createRequest();
    assessReq.current = request;
    setVerified(false);
    setAssess({ status: "loading" });
    setStep("assess");
    try {
      const data = await apiPost("/api/assess", { profile: activeProfile, candidates, cooperated }, request.signal);
      const scanSource = options.scanData || (scan.status === "done" ? scan.data : null);
      const scanSnapshot = scanSource
        ? {
            generatedAt: scanSource.generatedAt,
            sourceStatus: scanSource.sourceStatus,
            degraded: scanSource.degraded,
            itemCount: (scanSource.items || []).length,
          }
        : null;
      setAssess({
        status: "done",
        data,
        profileSnapshot: activeProfile,
        cooperatedSnapshot: cooperated,
        scanSnapshot,
      });
    } catch (error) {
      if (error.code === "cancelled") {
        setAssess(request.timedOut() ? { status: "error", error: ERROR_HINTS.timeout } : { status: "idle" });
      } else if (error.status === 401) {
        pendingRetry.current = "assess";
        setNeedAccess(true);
        setAssess({ status: "error", error: ERROR_HINTS.unauthorized });
      } else {
        setAssess({ status: "error", error: describeError(error) });
      }
    } finally {
      request.dispose();
      assessReq.current = null;
    }
  };

  const cancelAssess = () => {
    if (assessReq.current) assessReq.current.abort();
  };

  const copyText = async (text, key) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? "" : current)), 1600);
    } catch {
      setCopiedKey("");
    }
  };

  const results = useMemo(() => {
    if (assess.status !== "done") return [];
    return applyCooperatedResults(assess.data.results, cooperated);
  }, [assess, cooperated]);

  const staleCooperation =
    assess.status === "done" &&
    results.some(
      (result) =>
        result.tier === "排除" &&
        result.criteria?.cooperation?.hit &&
        !isCooperatedBrand(result.brand, cooperated)
    );

  const scanData = scan.status === "done" ? scan.data : null;

  const reportPayload = () => ({
    profile: assess.profileSnapshot || profile,
    results,
    assessedAt: assess.data.assessedAt,
    scan: assess.scanSnapshot || null,
  });

  const copyReportText = () => {
    if (assess.status !== "done" || !verified) return;
    copyText(buildReportText(reportPayload()), "report-text");
  };

  const exportReportHtml = () => {
    if (assess.status !== "done" || !verified) return;
    const html = buildReportHtml(reportPayload());
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = (profile.name || "项目").replace(/[\\/:*?"<>|]/g, "");
    link.href = url;
    link.download = `赞助线索-${safeName}-${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const submitAccess = () => {
    const code = accessInput.trim();
    if (!code) return;
    writeStorage(ACCESS_KEY, code);
    setAccessInput("");
    setNeedAccess(false);
    const retry = pendingRetry.current;
    pendingRetry.current = null;
    if (retry === "scan") runScan();
    else if (retry === "assess") runAssess();
  };

  const steps = [
    {
      key: "profile",
      label: "项目",
      hint: profile.name.trim() || "填项目名",
    },
    {
      key: "find",
      label: "找品牌方",
      hint:
        scan.status === "loading"
          ? "扫描中…"
          : scanData
          ? `已扫 ${scanData.items.length} 条 · 已选 ${candidateBrands.length} 个`
          : "扫描或手动添加",
    },
    {
      key: "assess",
      label: "品牌方名单",
      hint:
        assess.status === "loading"
          ? "匹配中…"
          : assess.status === "done"
          ? `找到 ${results.length} 个`
          : "看名单与话术",
    },
  ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="wordmark" onClick={() => setStep("profile")}>
            <img src="/logo.svg" alt="" />
            <span className="wordmark-text">
              <span className="wordmark-title">赞助情报分析</span>
              <span className="wordmark-sub">输入项目名，找到能联系的品牌与开场话术</span>
            </span>
          </button>
        </div>
      </header>

      <main className="page">
        {needAccess && (
          <div className="notice notice-warn">
            <span>需要访问码</span>
            <input
              value={accessInput}
              onChange={(event) => setAccessInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitAccess();
              }}
              placeholder="输入访问码，确认后自动重试"
              type="password"
            />
            <button type="button" className="btn-primary btn-sm" onClick={submitAccess}>
              确认
            </button>
          </div>
        )}

        <StepRail steps={steps} current={step} onSelect={setStep} />

        {step === "profile" && (
          <section aria-label="项目">
            <div className="hero">
              <h1>输入你的项目，直接找到能来赞助的品牌方。</h1>
              <p>扫描数英、广告门、SocialBeta、梅花网最近的品牌动作，自动筛出适合你项目的品牌方，附原文证据和开场话术。</p>
            </div>
            <form
              className="command"
              onSubmit={(event) => {
                event.preventDefault();
                startFind();
              }}
            >
              <div className="command-row">
                <input
                  id="pf-name"
                  value={profile.name}
                  maxLength={60}
                  placeholder="输入项目名，例如：2026 成都电子音乐节"
                  aria-label="项目名"
                  onChange={(event) => setField("name", event.target.value)}
                />
                <button type="submit" className="btn-primary" disabled={!profile.name.trim()}>
                  找品牌方
                </button>
              </div>
              <p className="command-hint">你会得到：品牌方名单 · 优先联系建议 · 原文证据 · 开场话术 · 可转发报告</p>

              <details
                className="command-more"
                open={detailsOpen}
                onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
              >
                <summary>补充观众、权益、独家等信息（可选，让判断更准）</summary>
                <div className="form-grid command-grid">
                  {PROFILE_BASIC_FIELDS.filter((field) => field.key !== "name").map((field) => (
                    <div className="field" key={field.key}>
                      <label htmlFor={`pf-${field.key}`}>{field.label}</label>
                      <input
                        id={`pf-${field.key}`}
                        value={profile[field.key]}
                        maxLength={field.maxLength}
                        placeholder={field.placeholder}
                        onChange={(event) => setField(field.key, event.target.value)}
                      />
                    </div>
                  ))}
                  <div className="field">
                    <label htmlFor="pf-exclusives">已签独家品类</label>
                    <input
                      id="pf-exclusives"
                      value={profile.exclusives.join("，")}
                      placeholder="逗号分隔，例如：啤酒，饮料"
                      onChange={(event) => setExclusivesText(event.target.value)}
                    />
                  </div>
                  {PROFILE_DETAIL_FIELDS.map((field) => (
                    <div className={`field${field.span ? " field-span" : ""}`} key={field.key}>
                      <label htmlFor={`pf-${field.key}`}>{field.label}</label>
                      <textarea
                        id={`pf-${field.key}`}
                        value={profile[field.key]}
                        maxLength={field.maxLength}
                        placeholder={field.placeholder}
                        onChange={(event) => setField(field.key, event.target.value)}
                      />
                    </div>
                  ))}
                </div>
              </details>

              <div className="command-foot">
                <span className="hint">只填项目名也能开始；空字段不会被猜测。信息自动保存在本机浏览器。</span>
                <button type="button" className="btn-ghost btn-xs" onClick={useSample}>
                  用示例项目体验
                </button>
              </div>
            </form>
          </section>
        )}

        {step === "find" && (
          <section className="panel" aria-label="找品牌">
            <div className="panel-head">
              <h2>找品牌方</h2>
              {scanData && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => runScan()}
                  disabled={scan.status === "loading"}
                >
                  重新扫描
                </button>
              )}
            </div>
            <p className="panel-desc">
              从最近的品牌动作里自动挑出候选品牌方；可以增减勾选，再生成品牌方名单。扫不到也可以手动添加。
            </p>

            {scan.status === "error" && <p className="err">{scan.error}</p>}

            {!scanData && scan.status === "idle" && (
              <div className="empty">
                <p>还没有扫描。</p>
                <p className="empty-sub">从四个营销媒体抓取最近的品牌动作，并整理出品牌名和动作类型，约半分钟。</p>
                <button type="button" className="btn-primary" onClick={runScan}>
                  扫描品牌动作
                </button>
              </div>
            )}

            {!scanData && scan.status === "error" && (
              <div className="empty">
                <button type="button" className="btn-primary" onClick={runScan}>
                  重新扫描
                </button>
              </div>
            )}

            {scan.status === "loading" && (
              <div className="empty">
                <p>正在抓取四个营销媒体并整理品牌…</p>
                <button type="button" className="btn-secondary" onClick={cancelScan}>
                  取消
                </button>
              </div>
            )}

            {scanData && (
              <>
                {scanData.degraded && (
                  <div className="notice notice-danger">
                    来源异常：四个来源都没有解析到条目。这不代表没有机会，请稍后重试或检查来源。
                  </div>
                )}

                <div className="scan-summary">
                  <span>
                    共 {scanData.items.length} 条 · 识别品牌 {brandedItems.length} 条
                  </span>
                </div>

                <div className="source-list">
                  {scanData.sourceStatus.map((source) => (
                    <span
                      className={`source-chip${source.ok ? "" : " source-chip-bad"}`}
                      key={source.key}
                      title={source.error || ""}
                    >
                      {source.name} · {source.ok ? `${source.itemCount} 条` : source.error || "不可用"}
                    </span>
                  ))}
                </div>

                {scanData.items.length > 0 && scanData.reviewSource === "partial" && (
                  <div className="notice notice-info">
                    品牌整理部分完成：部分批次模型不可用，对应标题未整理。
                  </div>
                )}

                {scanData.items.length > 0 && !["model", "partial"].includes(scanData.reviewSource) && (
                  <div className="notice notice-info">
                    品牌整理未完成（{scanData.reviewSource === "none" ? "未配置模型" : "模型不可用"}）。下面只能看原始标题，无法勾选品牌方。
                  </div>
                )}

                {brandedItems.length > 0 && (
                  <ul className="scan-list">
                    {brandedItems.map((item) => (
                      <ScanRow
                        key={item.id}
                        item={item}
                        selectable
                        selected={selected.has(item.id)}
                        onToggle={toggleItem}
                      />
                    ))}
                  </ul>
                )}

                {unbrandedItems.length > 0 && (
                  <details className="scan-more">
                    <summary>其余 {unbrandedItems.length} 条未识别品牌（不可勾选）</summary>
                    <ul className="scan-list">
                      {unbrandedItems.map((item) => (
                        <ScanRow key={item.id} item={item} selectable={false} />
                      ))}
                    </ul>
                  </details>
                )}

                {unreviewedItems.length > 0 && (
                  <details className="scan-more">
                    <summary>另有 {unreviewedItems.length} 条未整理品牌（不可勾选）</summary>
                    <ul className="scan-list">
                      {unreviewedItems.map((item) => (
                        <ScanRow key={item.id} item={item} selectable={false} />
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}

            <div className="manual">
              <div className="manual-row">
                <input
                  value={manualInput}
                  onChange={(event) => setManualInput(event.target.value)}
                  placeholder="手动添加品牌名（逗号分隔）"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addManual();
                    }
                  }}
                />
                <button type="button" className="btn-secondary" onClick={addManual}>
                  添加
                </button>
              </div>
              <p className="hint" style={{ margin: "8px 0 0" }}>
                手动品牌按标题包含匹配扫描结果；找不到证据会标「证据不足」。
              </p>
              {manualBrands.length > 0 && (
                <div className="chips">
                  {manualBrands.map((brand) => (
                    <span className="chip" key={brand}>
                      {brand}
                      <button type="button" onClick={() => removeManual(brand)} aria-label={`移除 ${brand}`}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="panel-actions panel-actions-split">
              <button type="button" className="btn-ghost" onClick={() => setStep("profile")}>
                ← 项目档案
              </button>
              {assess.status === "error" && <span className="err">{assess.error}</span>}
              <div className="actions-right">
                {assess.status === "loading" && (
                  <button type="button" className="btn-secondary" onClick={cancelAssess}>
                    取消
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => runAssess()}
                  disabled={assess.status === "loading"}
                >
                  {assess.status === "loading" ? "生成中…" : `生成品牌方名单（${candidateBrands.length}）`}
                </button>
              </div>
            </div>
          </section>
        )}

        {step === "assess" && (
          <section className="panel" aria-label="品牌方名单">
            <div className="panel-head">
              <h2>品牌方名单</h2>
              {assess.status === "done" && (
                <span className="panel-note">数据时点：{formatUtc8(assess.data.assessedAt)}</span>
              )}
            </div>

            {assess.status === "idle" && (
              <div className="empty">
                <p>还没有品牌方名单。</p>
                <button type="button" className="btn-primary" onClick={() => setStep("find")}>
                  去挑选品牌方
                </button>
              </div>
            )}

            {assess.status === "loading" && (
              <div className="empty">
                <p>正在为你的项目匹配品牌方…</p>
                <button type="button" className="btn-secondary" onClick={cancelAssess}>
                  取消
                </button>
              </div>
            )}

            {assess.status === "error" && (
              <div className="empty">
                <p className="err">{assess.error}</p>
                <div className="actions-right">
                  <button type="button" className="btn-primary" onClick={() => runAssess()}>
                    重新生成名单
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setStep("find")}>
                    返回找品牌方
                  </button>
                </div>
              </div>
            )}

            {assess.status === "done" && (
              <>
                <div className="tally">
                  {TIER_ORDER.map((tier) => (
                    <span className={`tally-item ${TIER_TONE[tier]}`} key={tier}>
                      {tier} {results.filter((result) => result.tier === tier).length}
                    </span>
                  ))}
                </div>

                {staleCooperation && (
                  <div className="notice notice-info">
                    已取消部分品牌的「已合作」标记；这些品牌需重新生成名单后才会恢复原判断。
                  </div>
                )}

                <div className="export-bar">
                  <label className="verify">
                    <input
                      type="checkbox"
                      checked={verified}
                      onChange={(event) => setVerified(event.target.checked)}
                    />
                    我已点开关键证据核对
                  </label>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={copyReportText}
                    disabled={!verified}
                  >
                    {copiedKey === "report-text" ? "已复制" : "复制文本"}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={exportReportHtml}
                    disabled={!verified}
                  >
                    导出 HTML
                  </button>
                </div>

                {results.length === 0 && (
                  <div className="empty">
                    <p>没有结果。</p>
                  </div>
                )}

                {TIER_ORDER.map((tier) => {
                  const group = results.filter((result) => result.tier === tier);
                  if (!group.length) return null;
                  return (
                    <div className="tier-group" key={tier}>
                      <div className="tier-head">
                        <TierBadge tier={tier} />
                        <span className="tier-count">{group.length} 个</span>
                      </div>
                      {group.map((result) => (
                        <ResultCard
                          key={result.brand}
                          result={result}
                          cooperated={cooperated}
                          onToggleCooperated={toggleCooperated}
                          onCopy={copyText}
                          copiedKey={copiedKey}
                        />
                      ))}
                    </div>
                  );
                })}

                <div className="panel-actions">
                  <button type="button" className="btn-ghost" onClick={() => setStep("find")}>
                    ← 换一批品牌方
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        <footer className="page-foot">
          事实只来自抓取到的标题、来源与日期；模型只做匹配判断和话术，不补充输入之外的事实。抓不到证据的品牌标「证据不足」。未获取 ≠ 不存在。
        </footer>
      </main>
    </div>
  );
}
