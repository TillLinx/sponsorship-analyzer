import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./src/icons.jsx";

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

const TIER_STYLES = {
  值得接触: { background: "var(--color-background-success)", border: "var(--color-border-success)", color: "var(--color-text-success)" },
  观察: { background: "var(--color-background-warning)", border: "var(--color-border-warning)", color: "var(--color-text-warning)" },
  排除: { background: "var(--color-background-danger)", border: "var(--color-border-danger)", color: "var(--color-text-danger)" },
  证据不足: { background: "var(--color-background-secondary)", border: "var(--color-border-secondary)", color: "var(--color-text-secondary)" },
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

const PROFILE_FIELDS = [
  { key: "name", label: "项目名（必填）", placeholder: "例如：XX 电子音乐节", maxLength: 60 },
  { key: "type", label: "类型", placeholder: "音乐节 / 演出 / 赛事 / 内容 IP", maxLength: 40 },
  { key: "city", label: "城市", placeholder: "例如：成都", maxLength: 40 },
  { key: "schedule", label: "档期", placeholder: "例如：2026-06", maxLength: 40 },
  { key: "audience", label: "观众画像", placeholder: "年龄、性别、城市层级…", maxLength: 300, textarea: true },
  { key: "scale", label: "量级", placeholder: "现场人数、线上曝光…", maxLength: 300, textarea: true },
  { key: "rights", label: "权益包", placeholder: "可给的露出位与形式：冠名、展位、联名…", maxLength: 300, textarea: true },
  { key: "exclusives", label: "已签独家品类", placeholder: "逗号分隔，例如：啤酒，饮料", maxLength: 200 },
];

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

function buildReportText({ profile, results, assessedAt }) {
  const lines = ["赞助线索报告"];
  lines.push(`项目：${profile.name}${profileMeta(profile) ? `（${profileMeta(profile)}）` : ""}`);
  lines.push(`数据时点：${formatUtc8(assessedAt)}`);
  lines.push("");

  for (const tier of TIER_ORDER) {
    const group = results.filter((result) => result.tier === tier);
    if (!group.length) continue;
    lines.push(`【${tier}】${group.length} 个`);
    for (const result of group) {
      lines.push(`- ${result.brand}${result.brandCategory ? `｜${result.brandCategory}` : ""}`);
      for (const reason of result.reasons || []) lines.push(`  理由：${reason}`);
      for (const evidence of result.evidence || []) {
        lines.push(`  证据：${evidence.sourceName || "来源"}${evidence.publishedAt ? ` · ${evidence.publishedAt}` : ""} · ${evidence.title}`);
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
  lines.push("本报告由 AI 辅助整理，经人工校验后交付。未获取 ≠ 不存在。");
  return lines.join("\n");
}

function buildReportHtml({ profile, results, assessedAt }) {
  const tierBlocks = TIER_ORDER.map((tier) => {
    const group = results.filter((result) => result.tier === tier);
    if (!group.length) return "";
    const cards = group
      .map((result) => {
        const reasons = (result.reasons || []).map((reason) => `<li>${escapeHtml(reason)}</li>`).join("");
        const evidence = (result.evidence || [])
          .map((item) => {
            const meta = [item.sourceName, item.publishedAt].filter(Boolean).join(" · ");
            return `<div class="ev"><a href="${escapeHtml(safeHref(item.url))}" target="_blank" rel="noreferrer">${escapeHtml(item.title)}</a><span>${escapeHtml(meta)}</span></div>`;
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
  body { margin: 0; padding: 28px 20px 60px; background: #f6f8f7; color: #16211f; font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; line-height: 1.65; }
  main { max-width: 760px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: #697571; font-size: 12px; margin: 0 0 20px; }
  h2 { font-size: 15px; margin: 26px 0 10px; }
  h2 span { color: #697571; font-weight: 400; font-size: 12px; }
  .card { background: #fff; border: 1px solid #dde5e2; border-radius: 12px; padding: 14px 16px; margin-bottom: 10px; }
  .card h3 { font-size: 15px; margin: 0 0 8px; }
  .card h3 small { color: #697571; font-weight: 400; font-size: 12px; margin-left: 6px; }
  .reasons { margin: 0 0 10px; padding-left: 18px; font-size: 13px; }
  .ev { font-size: 12px; margin-bottom: 4px; }
  .ev a { color: #0f766e; word-break: break-all; }
  .ev span { color: #697571; margin-left: 6px; }
  .outreach { border-top: 1px dashed #dde5e2; margin-top: 10px; padding-top: 8px; font-size: 13px; }
  .outreach b { font-size: 12px; color: #697571; }
  .outreach p { margin: 2px 0 8px; white-space: pre-wrap; }
  footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #dde5e2; color: #697571; font-size: 12px; }
</style>
</head>
<body>
<main>
  <h1>赞助线索报告 · ${escapeHtml(profile.name)}</h1>
  <p class="meta">${escapeHtml(profileMeta(profile))}<br/>数据时点：${escapeHtml(formatUtc8(assessedAt))}</p>
  ${tierBlocks}
  <footer>本报告由 AI 辅助整理，经人工校验后交付。未获取 ≠ 不存在。<br/>数据时点：${escapeHtml(formatUtc8(assessedAt))}</footer>
</main>
</body>
</html>`;
}

function ScanRow({ item, selectable, selected, onToggle }) {
  return (
    <li className="sa-item-row">
      {selectable && <input type="checkbox" checked={selected} onChange={() => onToggle(item.id)} />}
      <div className="sa-item-main">
        <div className="sa-item-title">
          {item.brand ? <strong>{item.brand}</strong> : null}
          {item.brand ? " · " : ""}
          {item.title}
        </div>
        <div className="sa-item-meta">
          {item.actionType && <span className="sa-badge">{item.actionType}</span>}
          <span>{item.sourceName}</span>
          <span>{item.publishedAt || "日期未知"}</span>
          <a className="sa-item-link" href={safeHref(item.url)} target="_blank" rel="noreferrer">
            原文 <Icon name="external-link" size={11} />
          </a>
        </div>
      </div>
    </li>
  );
}

function TierBadge({ tier }) {
  const style = TIER_STYLES[tier] || TIER_STYLES["证据不足"];
  return (
    <span className="sa-tier-badge" style={{ background: style.background, borderColor: style.border, color: style.color }}>
      {tier}
    </span>
  );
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
    <div className="sa-crit">
      {rows.map(([label, level, reason]) => (
        <div className="sa-crit-row" key={label}>
          <span className="sa-crit-label">{label}</span>
          <span className="sa-crit-level">{level || "—"}</span>
          <span className="sa-crit-reason">{reason}</span>
        </div>
      ))}
    </div>
  );
}

function ResultCard({ result, cooperated, onToggleCooperated, onCopy, copiedKey }) {
  const isCooperated = cooperated.includes(result.brand);
  return (
    <article className="sa-rescard">
      <div className="sa-res-head">
        <div className="sa-res-title">
          <strong>{result.brand}</strong>
          {result.brandCategory ? <span className="sa-res-cat">{result.brandCategory}</span> : null}
          <TierBadge tier={result.tier} />
        </div>
        <button
          type="button"
          className={`sa-btn-ghost sa-btn-sm ${isCooperated ? "sa-btn-active" : ""}`}
          onClick={() => onToggleCooperated(result.brand)}
        >
          <Icon name="bookmark" size={13} />
          {isCooperated ? "已标记合作" : "标记已合作"}
        </button>
      </div>

      <CriteriaRows result={result} />

      {result.reasons?.length > 0 && (
        <ul className="sa-reasons">
          {result.reasons.map((reason, index) => (
            <li key={index}>{reason}</li>
          ))}
        </ul>
      )}

      {result.evidence?.length > 0 && (
        <div className="sa-evidence">
          {result.evidence.map((item, index) => (
            <div className="sa-evidence-item" key={index}>
              <Icon name="link" size={13} />
              <a href={safeHref(item.url)} target="_blank" rel="noreferrer">
                {item.title}
              </a>
              <span className="sa-evidence-meta">
                {item.sourceName}
                {item.publishedAt ? ` · ${item.publishedAt}` : " · 日期未知"}
              </span>
            </div>
          ))}
        </div>
      )}

      {result.outreach && (
        <div className="sa-outreach">
          {OUTREACH_ITEMS.filter(([key]) => result.outreach[key]).map(([key, label]) => (
            <div className="sa-outreach-item" key={key}>
              <div className="sa-outreach-top">
                <span className="sa-outreach-label">{label}</span>
                <button
                  type="button"
                  className="sa-btn-ghost sa-btn-sm"
                  onClick={() => onCopy(result.outreach[key], `${result.brand}:${key}`)}
                >
                  <Icon name={copiedKey === `${result.brand}:${key}` ? "check" : "copy"} size={13} />
                  {copiedKey === `${result.brand}:${key}` ? "已复制" : "复制"}
                </button>
              </div>
              <p className="sa-outreach-text">{result.outreach[key]}</p>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export default function App() {
  const [profile, setProfile] = useState(loadProfile);
  const [cooperated, setCooperated] = useState(loadCooperated);
  const [needAccess, setNeedAccess] = useState(false);
  const [accessInput, setAccessInput] = useState("");
  const [scan, setScan] = useState({ status: "idle" });
  const [selected, setSelected] = useState(() => new Set());
  const [manualInput, setManualInput] = useState("");
  const [manualBrands, setManualBrands] = useState([]);
  const [assess, setAssess] = useState({ status: "idle" });
  const [copiedKey, setCopiedKey] = useState("");
  const scanReq = useRef(null);
  const assessReq = useRef(null);

  useEffect(() => {
    writeStorage(PROFILE_KEY, profile);
  }, [profile]);

  useEffect(() => {
    writeStorage(COOPERATED_KEY, cooperated);
  }, [cooperated]);

  const items = scan.status === "done" ? scan.data.items || [] : [];
  const brandedItems = items.filter((item) => item.brand);
  const unbrandedItems = items.filter((item) => !item.brand);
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

  const runScan = async () => {
    if (scan.status === "loading") return;
    const request = createRequest();
    scanReq.current = request;
    setScan({ status: "loading" });
    try {
      const data = await apiPost("/api/discover-brands", {}, request.signal);
      setScan({ status: "done", data });
      setSelected(new Set());
    } catch (error) {
      if (error.code === "cancelled") {
        setScan(request.timedOut() ? { status: "error", error: ERROR_HINTS.timeout } : { status: "idle" });
      } else if (error.status === 401) {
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

  const buildCandidates = () => {
    const byBrand = new Map();
    for (const brand of discoveredBrands) {
      const evidence = selectedItems
        .filter((item) => item.brand === brand)
        .slice(0, 6)
        .map((item) => ({
          title: item.title,
          url: item.url,
          sourceName: item.sourceName,
          publishedAt: item.publishedAt,
        }));
      byBrand.set(brand, { brand, evidence });
    }
    for (const brand of manualBrands) {
      if (byBrand.has(brand)) continue;
      const needle = brand.toLowerCase();
      const evidence = items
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
  };

  const runAssess = async () => {
    if (assess.status === "loading") return;
    if (!profile.name.trim()) {
      setAssess({ status: "error", error: "先填项目名，再评估。" });
      return;
    }
    const candidates = buildCandidates();
    if (!candidates.length) {
      setAssess({ status: "error", error: "先勾选品牌动作，或手动添加品牌名。" });
      return;
    }
    if (candidates.length > 8) {
      setAssess({ status: "error", error: "候选品牌最多 8 个，请减少勾选或手动品牌。" });
      return;
    }

    const request = createRequest();
    assessReq.current = request;
    setAssess({ status: "loading" });
    try {
      const data = await apiPost("/api/assess", { profile, candidates, cooperated }, request.signal);
      setAssess({ status: "done", data, profileSnapshot: profile });
    } catch (error) {
      if (error.code === "cancelled") {
        setAssess(request.timedOut() ? { status: "error", error: ERROR_HINTS.timeout } : { status: "idle" });
      } else if (error.status === 401) {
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

  const reportPayload = () => ({
    profile: assess.profileSnapshot || profile,
    results: assess.data.results,
    assessedAt: assess.data.assessedAt,
  });

  const copyReportText = () => {
    if (assess.status !== "done") return;
    copyText(buildReportText(reportPayload()), "report-text");
  };

  const exportReportHtml = () => {
    if (assess.status !== "done") return;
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
  };

  const results = assess.status === "done" ? assess.data.results : [];
  const scanData = scan.status === "done" ? scan.data : null;

  return (
    <div className="sa-shell">
      <style>{`
        .sa-shell { min-height: 100vh; background: var(--color-background-secondary); color: var(--color-text-primary); }
        .sa-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 22px; background: var(--color-background-primary); border-bottom: 1px solid var(--color-border-tertiary); }
        .sa-brand { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 650; }
        .sa-brand img { width: 28px; height: 28px; }
        .sa-header-sub { font-size: 12px; color: var(--color-text-secondary); }
        .sa-main { max-width: 1120px; margin: 0 auto; padding: 20px 16px 60px; }
        .sa-grid { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 18px; align-items: start; }
        .sa-card { background: var(--color-background-primary); border: 1px solid var(--color-border-tertiary); border-radius: var(--border-radius-lg); padding: 18px; margin-bottom: 16px; }
        .sa-card-title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 650; margin-bottom: 4px; }
        .sa-card-desc { font-size: 12px; color: var(--color-text-secondary); margin-bottom: 14px; line-height: 1.5; }
        .sa-form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; }
        .sa-field { display: flex; flex-direction: column; gap: 4px; }
        .sa-field label { font-size: 12px; color: var(--color-text-secondary); }
        .sa-field input, .sa-field textarea { width: 100%; border: 1px solid var(--color-border-secondary); border-radius: 10px; padding: 0.5rem 0.7rem; font: inherit; color: var(--color-text-primary); background: var(--color-background-primary); outline: none; }
        .sa-field textarea { min-height: 66px; resize: vertical; }
        .sa-field input:focus, .sa-field textarea:focus { border-color: var(--color-border-info); box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.16); }
        .sa-field-span { grid-column: 1 / -1; }
        .sa-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
        .sa-btn-secondary { background: var(--color-background-primary); color: var(--color-text-primary); border-color: var(--color-border-secondary); }
        .sa-btn-secondary:hover:not(:disabled) { background: var(--color-background-secondary); }
        .sa-btn-ghost { background: transparent; border-color: transparent; color: var(--color-text-secondary); }
        .sa-btn-ghost:hover:not(:disabled) { background: var(--color-background-secondary); color: var(--color-text-primary); }
        .sa-btn-sm { min-height: 28px; padding: 0 8px; font-size: 12px; border-radius: 8px; }
        .sa-btn-active { color: var(--color-text-warning); background: var(--color-background-warning); }
        .sa-error { color: var(--color-text-danger); font-size: 13px; margin: 10px 0 0; }
        .sa-note { color: var(--color-text-secondary); font-size: 12px; }
        .sa-banner { border: 1px solid var(--color-border-secondary); border-radius: 10px; padding: 10px 12px; font-size: 12px; line-height: 1.5; margin: 12px 0 0; }
        .sa-banner-danger { background: var(--color-background-danger); border-color: var(--color-border-danger); color: var(--color-text-danger); }
        .sa-banner-info { background: var(--color-background-info); border-color: var(--color-border-info); color: var(--color-text-info); }
        .sa-source-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
        .sa-source-item { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; border: 1px solid var(--color-border-tertiary); border-radius: 999px; padding: 3px 9px; }
        .sa-source-ok { color: var(--color-text-success); border-color: var(--color-border-success); background: var(--color-background-success); }
        .sa-source-bad { color: var(--color-text-danger); border-color: var(--color-border-danger); background: var(--color-background-danger); }
        .sa-item-list { list-style: none; margin: 12px 0 0; padding: 0; max-height: 340px; overflow: auto; border: 1px solid var(--color-border-tertiary); border-radius: 10px; }
        .sa-unbranded { margin-top: 10px; font-size: 12px; color: var(--color-text-secondary); }
        .sa-unbranded summary { cursor: pointer; }
        .sa-unbranded .sa-item-list { max-height: 240px; }
        .sa-item-row { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border-bottom: 1px solid var(--color-border-tertiary); font-size: 13px; }
        .sa-item-row:last-child { border-bottom: none; }
        .sa-item-row input { min-height: 0; width: 15px; height: 15px; margin-top: 3px; }
        .sa-item-main { flex: 1; min-width: 0; }
        .sa-item-title { line-height: 1.45; }
        .sa-item-meta { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 3px; font-size: 11px; color: var(--color-text-secondary); }
        .sa-badge { background: var(--color-background-info); color: var(--color-text-info); border: 1px solid var(--color-border-info); border-radius: 6px; padding: 1px 6px; font-size: 11px; }
        .sa-item-link { color: var(--color-text-info); text-decoration: none; }
        .sa-item-link:hover { text-decoration: underline; }
        .sa-manual { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
        .sa-manual input { flex: 1; min-width: 180px; min-height: 38px; }
        .sa-manual button { min-height: 38px; }
        .sa-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .sa-chip { display: inline-flex; align-items: center; gap: 4px; background: var(--color-background-secondary); border: 1px solid var(--color-border-tertiary); border-radius: 999px; padding: 2px 6px 2px 10px; font-size: 12px; }
        .sa-chip button { min-height: 0; width: 18px; height: 18px; padding: 0; border: none; background: transparent; color: var(--color-text-secondary); }
        .sa-chip button:hover { background: var(--color-border-tertiary); }
        .sa-res-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
        .sa-res-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .sa-res-cat { font-size: 12px; color: var(--color-text-secondary); }
        .sa-tier-badge { font-size: 12px; border: 1px solid; border-radius: 999px; padding: 2px 9px; }
        .sa-rescard { border: 1px solid var(--color-border-tertiary); border-radius: 10px; padding: 12px 14px; margin-top: 10px; background: var(--color-background-primary); }
        .sa-crit { display: grid; gap: 4px; margin: 6px 0 8px; font-size: 12px; }
        .sa-crit-row { display: flex; gap: 8px; align-items: baseline; }
        .sa-crit-label { width: 58px; color: var(--color-text-secondary); flex: none; }
        .sa-crit-level { width: 28px; font-weight: 600; flex: none; }
        .sa-crit-reason { color: var(--color-text-secondary); }
        .sa-reasons { margin: 4px 0 8px; padding-left: 18px; font-size: 13px; line-height: 1.55; }
        .sa-evidence { display: grid; gap: 4px; margin: 6px 0; font-size: 12px; }
        .sa-evidence-item { display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap; }
        .sa-evidence-item a { color: var(--color-text-info); }
        .sa-evidence-meta { color: var(--color-text-secondary); }
        .sa-outreach { border-top: 1px dashed var(--color-border-tertiary); margin-top: 8px; padding-top: 8px; display: grid; gap: 8px; }
        .sa-outreach-top { display: flex; justify-content: space-between; align-items: center; }
        .sa-outreach-label { font-size: 12px; color: var(--color-text-secondary); }
        .sa-outreach-text { margin: 2px 0 0; font-size: 13px; white-space: pre-wrap; line-height: 1.55; }
        .sa-tier-head { display: flex; align-items: center; gap: 8px; margin: 18px 0 4px; font-size: 14px; font-weight: 650; }
        .sa-tier-count { font-size: 12px; color: var(--color-text-secondary); font-weight: 400; }
        .sa-kv { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 5px 0; border-bottom: 1px solid var(--color-border-tertiary); }
        .sa-kv:last-child { border-bottom: none; }
        .sa-kv span:first-child { color: var(--color-text-secondary); }
        .sa-gate { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; background: var(--color-background-warning); border: 1px solid var(--color-border-warning); border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; font-size: 13px; }
        .sa-gate input { flex: 1; min-width: 160px; min-height: 36px; }
        .sa-gate button { min-height: 36px; }
        .sa-empty { text-align: center; color: var(--color-text-secondary); font-size: 13px; padding: 24px 10px; }
        @media (max-width: 880px) { .sa-grid { grid-template-columns: 1fr; } .sa-side { order: -1; } }
        @media (max-width: 640px) { .sa-form-grid { grid-template-columns: 1fr; } }
      `}</style>

      <header className="sa-header">
        <div className="sa-brand">
          <img src="/logo.svg" alt="" />
          赞助情报分析
        </div>
        <div className="sa-header-sub">项目档案 · 品牌动作 · 带证据的接触名单</div>
      </header>

      <main className="sa-main">
        {needAccess && (
          <div className="sa-gate">
            <span>需要访问码</span>
            <input
              value={accessInput}
              onChange={(event) => setAccessInput(event.target.value)}
              placeholder="输入访问码"
              type="password"
            />
            <button type="button" onClick={submitAccess}>
              确认
            </button>
          </div>
        )}

        <div className="sa-grid">
          <section>
            <div className="sa-card">
              <div className="sa-card-title">
                <Icon name="clipboard-data" size={15} />
                1 · 项目档案
              </div>
              <div className="sa-card-desc">
                填一次，存在本机浏览器。评估时会拿这些信息对照品牌做判断；空字段会标「档案未填」。
              </div>
              <div className="sa-form-grid">
                {PROFILE_FIELDS.map((field) => (
                  <div
                    className={`sa-field ${field.textarea ? "sa-field-span" : ""}`}
                    key={field.key}
                  >
                    <label htmlFor={`pf-${field.key}`}>{field.label}</label>
                    {field.textarea ? (
                      <textarea
                        id={`pf-${field.key}`}
                        value={profile[field.key]}
                        maxLength={field.maxLength}
                        placeholder={field.placeholder}
                        onChange={(event) => setField(field.key, event.target.value)}
                      />
                    ) : field.key === "exclusives" ? (
                      <input
                        id="pf-exclusives"
                        value={profile.exclusives.join("，")}
                        placeholder={field.placeholder}
                        onChange={(event) => setExclusivesText(event.target.value)}
                      />
                    ) : (
                      <input
                        id={`pf-${field.key}`}
                        value={profile[field.key]}
                        maxLength={field.maxLength}
                        placeholder={field.placeholder}
                        onChange={(event) => setField(field.key, event.target.value)}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="sa-card">
              <div className="sa-card-title">
                <Icon name="radar-2" size={15} />
                2 · 找品牌
              </div>
              <div className="sa-card-desc">
                扫描数英、广告门、SocialBeta、梅花网最近的品牌动作。走不通的来源会写明原因；抓不到证据的品牌不会被推荐。
              </div>

              <div className="sa-row">
                <button type="button" onClick={runScan} disabled={scan.status === "loading"}>
                  <Icon name="radar-2" size={14} />
                  {scan.status === "loading" ? "扫描中…" : "扫描品牌动作"}
                </button>
                {scan.status === "loading" && (
                  <button type="button" className="sa-btn-secondary" onClick={cancelScan}>
                    取消
                  </button>
                )}
              </div>

              {scan.status === "error" && <p className="sa-error">{scan.error}</p>}

              {scanData && (
                <>
                  {scanData.degraded && (
                    <div className="sa-banner sa-banner-danger">
                      来源异常：四个来源都没有解析到条目。这不代表没有机会，请稍后重试或检查来源。
                    </div>
                  )}

                  <div className="sa-source-list">
                    {scanData.sourceStatus.map((source) => (
                      <span
                        className={`sa-source-item ${source.ok ? "sa-source-ok" : "sa-source-bad"}`}
                        key={source.key}
                        title={source.error || ""}
                      >
                        <Icon name={source.ok ? "check" : "alert-triangle"} size={12} />
                        {source.name} · {source.ok ? `${source.itemCount} 条` : source.error || "不可用"}
                      </span>
                    ))}
                  </div>

                  {scanData.items.length > 0 && !["model", "partial"].includes(scanData.reviewSource) && (
                    <div className="sa-banner sa-banner-info">
                      品牌整理未完成（{scanData.reviewSource === "none" ? "未配置模型" : "模型不可用"}）。下面只能看原始标题，无法勾选评估。
                    </div>
                  )}

                  {brandedItems.length > 0 && (
                    <ul className="sa-item-list">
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
                    <details className="sa-unbranded">
                      <summary>
                        其余 {unbrandedItems.length} 条未识别品牌（不可勾选）
                      </summary>
                      <ul className="sa-item-list">
                        {unbrandedItems.map((item) => (
                          <ScanRow key={item.id} item={item} selectable={false} />
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}

              <div className="sa-manual">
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
                <button type="button" className="sa-btn-secondary" onClick={addManual}>
                  <Icon name="plus" size={14} />
                  添加
                </button>
              </div>

              {manualBrands.length > 0 && (
                <div className="sa-chips">
                  {manualBrands.map((brand) => (
                    <span className="sa-chip" key={brand}>
                      {brand}
                      <button type="button" onClick={() => removeManual(brand)} aria-label={`移除 ${brand}`}>
                        <Icon name="x" size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="sa-row" style={{ marginTop: 14 }}>
                <button type="button" onClick={runAssess} disabled={assess.status === "loading"}>
                  <Icon name="list-check" size={14} />
                  {assess.status === "loading" ? "评估中…" : `评估所选（${candidateBrands.length}）`}
                </button>
                {assess.status === "loading" && (
                  <button type="button" className="sa-btn-secondary" onClick={cancelAssess}>
                    取消
                  </button>
                )}
                {assess.status === "error" && <span className="sa-error">{assess.error}</span>}
              </div>
            </div>

            <div className="sa-card">
              <div className="sa-card-title">
                <Icon name="antenna" size={15} />
                3 · 结果
              </div>
              {assess.status !== "done" && (
                <div className="sa-empty">
                  {assess.status === "loading" ? "正在评估…" : "评估后会按 值得接触 / 观察 / 排除 / 证据不足 分组显示。"}
                </div>
              )}
              {assess.status === "done" && results.length === 0 && <div className="sa-empty">没有结果。</div>}
              {assess.status === "done" && results.length > 0 && (
                <>
                  {TIER_ORDER.map((tier) => {
                    const group = results.filter((result) => result.tier === tier);
                    if (!group.length) return null;
                    return (
                      <div key={tier}>
                        <div className="sa-tier-head">
                          {tier}
                          <span className="sa-tier-count">{group.length} 个</span>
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
                  <div className="sa-row" style={{ marginTop: 14 }}>
                    <button type="button" className="sa-btn-secondary" onClick={copyReportText}>
                      <Icon name={copiedKey === "report-text" ? "check" : "copy"} size={14} />
                      {copiedKey === "report-text" ? "已复制" : "复制文本"}
                    </button>
                    <button type="button" className="sa-btn-secondary" onClick={exportReportHtml}>
                      <Icon name="download" size={14} />
                      导出 HTML
                    </button>
                    <span className="sa-note">数据时点：{formatUtc8(assess.data.assessedAt)}</span>
                  </div>
                </>
              )}
            </div>
          </section>

          <aside className="sa-side">
            <div className="sa-card">
              <div className="sa-card-title">
                <Icon name="clipboard-data" size={14} />
                当前摘要
              </div>
              <div className="sa-kv">
                <span>项目</span>
                <span>{profile.name || "未填"}</span>
              </div>
              <div className="sa-kv">
                <span>候选品牌</span>
                <span>{candidateBrands.length}</span>
              </div>
              <div className="sa-kv">
                <span>评估</span>
                <span>
                  {assess.status === "done"
                    ? formatUtc8(assess.data.assessedAt).replace(" (UTC+8)", "")
                    : assess.status === "loading"
                    ? "进行中…"
                    : "未评估"}
                </span>
              </div>
              <div className="sa-kv">
                <span>已合作标记</span>
                <span>{cooperated.length} 个</span>
              </div>
            </div>

            <div className="sa-card">
              <div className="sa-card-title">
                <Icon name="info-circle" size={14} />
                口径
              </div>
              <p className="sa-note" style={{ lineHeight: 1.6, margin: 0 }}>
                事实只来自抓取到的标题、来源与日期。模型只做匹配判断和话术，不补充输入之外的事实。
                抓不到证据的品牌标「证据不足」，不进推荐档。未获取 ≠ 不存在。
              </p>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
