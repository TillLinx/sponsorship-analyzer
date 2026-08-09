import { useEffect, useMemo, useState } from "react";

const TYPE_COLORS = {
  融资: { bg: "var(--color-background-info)", color: "var(--color-text-info)" },
  人事: { bg: "var(--color-background-success)", color: "var(--color-text-success)" },
  品牌: { bg: "var(--color-background-secondary)", color: "var(--color-text-primary)" },
  产品: { bg: "var(--color-background-warning)", color: "var(--color-text-warning)" },
};

const FAVORITES_KEY = "sponsorship-analyzer:favorites";

const OUTREACH_ITEMS = [
  { key: "wechat", label: "微信", icon: "ti-brand-wechat" },
  { key: "email", label: "邮件", icon: "ti-mail" },
  { key: "referral", label: "转介绍", icon: "ti-user-plus" },
];

function scoreStyle(s) {
  if (s >= 8) return { bg: "var(--color-background-success)", border: "var(--color-border-success)", text: "var(--color-text-success)" };
  if (s >= 5) return { bg: "var(--color-background-warning)", border: "var(--color-border-warning)", text: "var(--color-text-warning)" };
  return { bg: "var(--color-background-danger)", border: "var(--color-border-danger)", text: "var(--color-text-danger)" };
}

function scoreTierLabel(score) {
  if (score >= 8) return "优先接触";
  if (score >= 5) return "培育跟进";
  return "谨慎观察";
}

function favoriteKey(company) {
  return company.trim().toLowerCase();
}

function loadFavorites() {
  if (typeof window === "undefined") return [];

  try {
    const parsed = JSON.parse(window.localStorage.getItem(FAVORITES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatFavoriteTime(value) {
  if (!value) return "";

  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function reviewSourceLabel(value) {
  if (value === "model") return "AI 复核";
  if (value === "heuristic") return "规则评分";
  return "待确认";
}

function sourceStatusLabel(statuses) {
  if (!Array.isArray(statuses) || statuses.length === 0) return "数据源未知";
  const okCount = statuses.filter((source) => source.ok).length;
  return `${okCount}/${statuses.length} 数据源可用`;
}

function sourceStatusTitle(statuses) {
  if (!Array.isArray(statuses) || statuses.length === 0) return "";
  return statuses
    .map((source) => `${source.name || source.key}: ${source.ok ? "可用" : source.error || "不可用"}`)
    .join("\n");
}

function sourceHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "来源";
  }
}

function Card({ icon, label, content, accentType }) {
  const accentColors = {
    info:    { border: "var(--color-border-info)",    labelColor: "var(--color-text-info)" },
    success: { border: "var(--color-border-success)", labelColor: "var(--color-text-success)" },
    warning: { border: "var(--color-border-warning)", labelColor: "var(--color-text-warning)" },
  };
  const accent = accentType ? accentColors[accentType] : null;
  return (
    <div style={{
      background: "var(--color-background-primary)",
      border: `1px solid ${accent ? accent.border : "var(--color-border-tertiary)"}`,
      borderRadius: 16,
      padding: "1rem 1.25rem",
      boxShadow: "0 18px 40px rgba(22, 33, 31, 0.08)",
    }}>
      <div style={{
        fontSize: 12,
        color: accent ? accent.labelColor : "var(--color-text-secondary)",
        marginBottom: 8,
        display: "flex",
        alignItems: "center",
        gap: 5,
      }}>
        <i className={`ti ${icon}`} style={{ fontSize: 14 }} aria-hidden="true" />
        {label}
      </div>
      <p style={{ fontSize: 14, color: "var(--color-text-secondary)", margin: 0, lineHeight: 1.65 }}>
        {content}
      </p>
    </div>
  );
}

function buildOutreachItems(outreach) {
  const source = outreach && typeof outreach === "object" ? outreach : {};
  const emailText = [source.emailSubject && `主题：${source.emailSubject}`, source.emailBody]
    .filter(Boolean)
    .join("\n\n");

  return OUTREACH_ITEMS.map((item) => ({
    ...item,
    text: item.key === "email" ? emailText : source[item.key],
  })).filter((item) => String(item.text || "").trim());
}

export default function App() {
  const [input, setInput]   = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult]   = useState(null);
  const [error, setError]     = useState("");
  const [activeCompany, setActiveCompany] = useState("");
  const [favorites, setFavorites] = useState(loadFavorites);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [leadSearchOpen, setLeadSearchOpen] = useState(false);
  const [leadSearchLoading, setLeadSearchLoading] = useState(false);
  const [leadSearchResult, setLeadSearchResult] = useState(null);
  const [leadSearchError, setLeadSearchError] = useState("");
  const [copiedOutreachKey, setCopiedOutreachKey] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  }, [favorites]);

  const analyzeCompany = async (company) => {
    const targetCompany = String(company || "").trim();
    if (!targetCompany || loading) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: targetCompany }),
      });
      if (!res.ok) throw new Error("Request failed");
      const data = await res.json();
      setInput(targetCompany);
      setActiveCompany(targetCompany);
      setResult(data.result);
      setCopiedOutreachKey("");
    } catch {
      setError("分析失败，请重试");
    } finally {
      setLoading(false);
    }
  };

  const analyze = async () => {
    await analyzeCompany(input);
  };

  const discoverLeads = async () => {
    if (leadSearchLoading) return;
    setLeadSearchLoading(true);
    setLeadSearchError("");
    setLeadSearchResult(null);
    try {
      const res = await fetch("/api/discover-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lookbackDays: 3,
          brandLookbackDays: 14,
          maxItemsPerSource: 40,
          useModel: true,
        }),
      });
      if (!res.ok) throw new Error("Request failed");
      const data = await res.json();
      setLeadSearchResult(data);
    } catch {
      setLeadSearchError("智能检索失败，请稍后重试");
    } finally {
      setLeadSearchLoading(false);
    }
  };

  const openLeadSearch = () => {
    if (leadSearchOpen) {
      setLeadSearchOpen(false);
      return;
    }

    setFavoritesOpen(false);
    setLeadSearchOpen(true);
    discoverLeads();
  };

  const analyzeLead = async (company) => {
    setLeadSearchOpen(false);
    await analyzeCompany(company);
  };

  const currentFavorite = useMemo(() => {
    if (!result || !activeCompany) return null;
    const key = favoriteKey(activeCompany);
    return favorites.find((favorite) => favoriteKey(favorite.company) === key) || null;
  }, [activeCompany, favorites, result]);

  const isFavorited = Boolean(currentFavorite);

  const toggleFavorite = () => {
    if (!result || !activeCompany) return;

    const key = favoriteKey(activeCompany);
    if (isFavorited) {
      setFavorites((items) => items.filter((item) => favoriteKey(item.company) !== key));
      return;
    }

    const nextFavorite = {
      id: `${key}-${Date.now()}`,
      company: activeCompany,
      score: result.score,
      scoreLabel: result.scoreLabel,
      result,
      createdAt: new Date().toISOString(),
    };

    setFavorites((items) => [
      nextFavorite,
      ...items.filter((item) => favoriteKey(item.company) !== key),
    ]);
  };

  const openFavorite = (favorite) => {
    setInput(favorite.company);
    setActiveCompany(favorite.company);
    setResult(favorite.result);
    setCopiedOutreachKey("");
    setError("");
    setLoading(false);
    setFavoritesOpen(false);
  };

  const deleteFavorite = (id, event) => {
    event.stopPropagation();
    setFavorites((items) => items.filter((item) => item.id !== id));
  };

  const copyOutreach = async (key, text) => {
    const value = String(text || "").trim();
    if (!value) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = value;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedOutreachKey(key);
      window.setTimeout(() => setCopiedOutreachKey((current) => (current === key ? "" : current)), 1600);
    } catch {
      setCopiedOutreachKey("");
    }
  };

  const outreachItems = useMemo(() => buildOutreachItems(result?.outreach), [result]);

  const sc = result ? scoreStyle(result.score) : null;

  return (
    <div className="sponsorship-shell">
      <style>{`
        .sponsorship-shell {
          min-height: 100dvh;
          padding: 28px 18px 96px;
          overflow-x: hidden;
          background:
            radial-gradient(circle at 12% -8%, rgba(15, 118, 110, 0.1), transparent 34%),
            linear-gradient(180deg, #f6f8f7 0, #eef5f3 44%, #f8faf9 100%);
        }

        .sponsorship-page {
          max-width: 1120px;
          margin: 0 auto;
        }

        .sponsorship-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          margin-bottom: 18px;
        }

        .sponsorship-title {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }

        .sponsorship-logo {
          width: 118px;
          height: 43px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          overflow: visible;
          flex-shrink: 0;
        }

        .sponsorship-logo img {
          width: 100%;
          height: 100%;
          display: block;
          object-fit: contain;
        }

        .layout-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 320px;
          gap: 18px;
          align-items: start;
        }

        .workspace-main {
          min-width: 0;
        }

        .sponsorship-page,
        .workspace-main,
        .workspace-side,
        .side-panel,
        .empty-state,
        .loading-state,
        .score-card,
        .signal-card {
          overflow-wrap: anywhere;
        }

        .workspace-side {
          position: sticky;
          top: 18px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .sponsorship-command {
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          border-radius: 16px;
          padding: 16px;
          box-shadow: 0 24px 70px rgba(22, 33, 31, 0.1);
          margin-bottom: 14px;
        }

        .sponsorship-input-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 0.75rem;
        }

        .sponsorship-input-wrap {
          position: relative;
        }

        .sponsorship-input-wrap i {
          position: absolute;
          left: 0.9rem;
          top: 50%;
          transform: translateY(-50%);
          color: var(--color-text-tertiary);
          pointer-events: none;
        }

        .sponsorship-input-wrap input {
          width: 100%;
          padding-left: 2.35rem;
        }

        .sponsorship-meta-row {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          margin-top: 0.75rem;
        }

        .sponsorship-chip {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          min-height: 28px;
          padding: 0 0.65rem;
          border-radius: 999px;
          background: var(--color-background-secondary);
          border: 1px solid var(--color-border-tertiary);
          color: var(--color-text-secondary);
          font-size: 12px;
          line-height: 1;
        }

        .result-stack {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .insight-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 12px;
        }

        .score-card {
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          border-radius: 16px;
          padding: 18px;
          display: flex;
          align-items: center;
          gap: 16px;
          box-shadow: 0 18px 48px rgba(22, 33, 31, 0.08);
        }

        .result-actions {
          display: flex;
          justify-content: center;
          padding: 4px 0 0;
        }

        .secondary-action {
          min-height: 38px;
          border-color: var(--color-border-tertiary);
          background: var(--color-background-primary);
          color: var(--color-text-secondary);
          box-shadow: 0 14px 34px rgba(22, 33, 31, 0.07);
        }

        .secondary-action:hover:not(:disabled) {
          background: var(--color-background-secondary);
          color: var(--color-text-primary);
        }

        .score-copy {
          min-width: 0;
          flex: 1;
        }

        .outreach-card {
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          border-radius: 16px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          box-shadow: 0 18px 48px rgba(22, 33, 31, 0.08);
        }

        .outreach-title {
          display: flex;
          align-items: center;
          gap: 7px;
          color: var(--color-text-secondary);
          font-size: 12px;
          line-height: 1;
        }

        .outreach-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .outreach-item {
          border: 1px solid var(--color-border-tertiary);
          border-radius: 12px;
          background: rgba(246, 248, 247, 0.9);
          padding: 12px;
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 12px;
          align-items: start;
        }

        .outreach-item-head {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-bottom: 7px;
          color: var(--color-text-info);
          font-size: 12px;
          font-weight: 650;
        }

        .outreach-text {
          color: var(--color-text-secondary);
          font-size: 13px;
          line-height: 1.65;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .copy-action {
          min-height: 34px;
          border-radius: 10px;
          padding: 0 0.75rem;
          font-size: 12px;
          white-space: nowrap;
        }

        .icon-button {
          width: 36px;
          height: 36px;
          padding: 0;
          border-radius: 12px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .icon-button i {
          margin: 0;
          font-size: 17px;
        }

        .favorite-active {
          color: var(--color-text-warning);
          background: var(--color-background-warning);
          border-color: var(--color-border-warning);
        }

        .empty-state,
        .loading-state {
          border-radius: 16px;
          padding: 42px 24px;
          text-align: center;
          font-size: 14px;
        }

        .empty-state {
          border: 1px dashed var(--color-border-secondary);
          color: var(--color-text-tertiary);
          background:
            linear-gradient(135deg, rgba(15, 118, 110, 0.08), transparent 48%),
            rgba(255, 255, 255, 0.92);
        }

        .loading-state {
          background: var(--color-background-secondary);
          border: 1px solid var(--color-border-tertiary);
          color: var(--color-text-secondary);
        }

        .side-panel {
          background: rgba(255, 255, 255, 0.92);
          border: 1px solid var(--color-border-tertiary);
          border-radius: 16px;
          padding: 16px;
          box-shadow: 0 20px 54px rgba(22, 33, 31, 0.09);
        }

        .side-panel-title {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          font-weight: 650;
          margin-bottom: 12px;
        }

        .metric-row {
          display: grid;
          grid-template-columns: 72px minmax(0, 1fr);
          gap: 12px;
          padding: 12px 0;
          border-top: 1px solid var(--color-border-tertiary);
        }

        .metric-row:first-of-type {
          border-top: 0;
          padding-top: 0;
        }

        .metric-label {
          color: var(--color-text-tertiary);
          font-size: 12px;
        }

        .metric-value {
          color: var(--color-text-primary);
          font-size: 13px;
          line-height: 1.55;
        }

        .signal-card {
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          border-radius: 16px;
          padding: 16px 18px;
        }

        .floating-launcher {
          position: fixed;
          right: 1.25rem;
          width: 50px;
          height: 50px;
          padding: 0;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          color: var(--color-text-info);
          box-shadow: 0 18px 50px rgba(22, 33, 31, 0.13);
          z-index: 20;
          transition: transform 0.16s ease, border-color 0.16s ease, background 0.16s ease, box-shadow 0.16s ease;
        }

        .floating-launcher:hover:not(:disabled) {
          background: var(--color-background-info);
          border-color: var(--color-border-info);
          box-shadow: 0 22px 58px rgba(22, 33, 31, 0.16);
          transform: translateY(-1px);
        }

        .floating-launcher:active:not(:disabled) {
          transform: translateY(0);
        }

        .floating-launcher i {
          font-size: 20px;
          margin: 0;
        }

        .lead-launcher {
          bottom: 5.1rem;
        }

        .favorites-launcher {
          bottom: 1.25rem;
        }

        .lead-popover {
          position: fixed;
          right: 1.25rem;
          bottom: 9rem;
          width: min(430px, calc(100vw - 2rem));
          max-height: min(680px, calc(100vh - 10.5rem));
          display: flex;
          flex-direction: column;
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          border-radius: 16px;
          box-shadow: 0 28px 80px rgba(22, 33, 31, 0.16);
          overflow: hidden;
          z-index: 19;
        }

        .lead-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          padding: 0.9rem 1rem;
          border-bottom: 1px solid var(--color-border-tertiary);
        }

        .lead-list {
          padding: 0.75rem;
          overflow: auto;
          display: flex;
          flex-direction: column;
          gap: 0.7rem;
        }

        .lead-summary {
          border: 1px solid var(--color-border-tertiary);
          border-radius: 12px;
          padding: 0.75rem 0.85rem;
          background: var(--color-background-secondary);
          color: var(--color-text-secondary);
          font-size: 12px;
          line-height: 1.6;
        }

        .lead-summary-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 0.45rem;
          margin-top: 0.6rem;
        }

        .lead-meta-pill {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          min-height: 24px;
          padding: 0 0.55rem;
          border-radius: 999px;
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          color: var(--color-text-secondary);
          font-size: 11px;
          white-space: nowrap;
        }

        .lead-warning {
          border: 1px solid var(--color-border-warning);
          border-radius: 12px;
          padding: 0.65rem 0.75rem;
          background: var(--color-background-warning);
          color: var(--color-text-warning);
          font-size: 12px;
          line-height: 1.55;
        }

        .lead-card {
          border: 1px solid var(--color-border-tertiary);
          border-radius: 14px;
          padding: 0.85rem;
          background: var(--color-background-secondary);
          color: var(--color-text-primary);
        }

        .lead-card-top {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 0.75rem;
          margin-bottom: 0.55rem;
        }

        .lead-score {
          min-width: 42px;
          height: 30px;
          border-radius: 10px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--color-background-info);
          border: 1px solid var(--color-border-info);
          color: var(--color-text-info);
          font-size: 13px;
          font-weight: 650;
          flex-shrink: 0;
        }

        .lead-section {
          margin-top: 0.5rem;
          font-size: 12px;
          color: var(--color-text-secondary);
          line-height: 1.55;
        }

        .lead-section strong {
          color: var(--color-text-primary);
          font-weight: 650;
        }

        .lead-links {
          display: flex;
          flex-wrap: wrap;
          gap: 0.45rem;
          margin-top: 0.65rem;
        }

        .lead-links a {
          min-height: 26px;
          display: inline-flex;
          align-items: center;
          gap: 0.25rem;
          border: 1px solid var(--color-border-tertiary);
          border-radius: 999px;
          padding: 0 0.55rem;
          background: var(--color-background-primary);
          color: var(--color-text-secondary);
          font-size: 11px;
          text-decoration: none;
        }

        .lead-links a:hover {
          color: var(--color-text-info);
          border-color: var(--color-border-info);
        }

        .lead-card-actions {
          display: flex;
          justify-content: flex-end;
          margin-top: 0.75rem;
        }

        .lead-card-actions button {
          min-height: 34px;
          border-radius: 10px;
          font-size: 12px;
          padding: 0 0.75rem;
        }

        .lead-empty,
        .lead-loading,
        .lead-error {
          border: 1px dashed var(--color-border-secondary);
          border-radius: 12px;
          padding: 2rem 1rem;
          text-align: center;
          color: var(--color-text-tertiary);
          font-size: 13px;
          line-height: 1.6;
        }

        .lead-loading {
          border-style: solid;
          color: var(--color-text-secondary);
          background: var(--color-background-secondary);
        }

        .lead-error {
          border-color: var(--color-border-danger);
          color: var(--color-text-danger);
          background: var(--color-background-danger);
        }

        .lead-spinner {
          width: 34px;
          height: 34px;
          border-radius: 999px;
          border: 3px solid var(--color-border-tertiary);
          border-top-color: var(--color-text-info);
          margin: 0 auto 12px;
          animation: spin 0.9s linear infinite;
        }

        @keyframes spin {
          to { transform: rotate(360deg); }
        }

        .favorites-count {
          position: absolute;
          top: -5px;
          right: -5px;
          min-width: 19px;
          height: 19px;
          padding: 0 5px;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--color-background-danger);
          color: var(--color-text-danger);
          border: 1px solid var(--color-border-danger);
          font-size: 11px;
          line-height: 1;
        }

        .favorites-popover {
          position: fixed;
          right: 1.25rem;
          bottom: 5.25rem;
          width: min(360px, calc(100vw - 2rem));
          max-height: min(620px, calc(100vh - 7rem));
          display: flex;
          flex-direction: column;
          background: var(--color-background-primary);
          border: 1px solid var(--color-border-tertiary);
          border-radius: 16px;
          box-shadow: 0 28px 80px rgba(22, 33, 31, 0.16);
          overflow: hidden;
          z-index: 19;
        }

        .favorites-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          padding: 0.9rem 1rem;
          border-bottom: 1px solid var(--color-border-tertiary);
        }

        .favorites-list {
          padding: 0.75rem;
          overflow: auto;
          display: flex;
          flex-direction: column;
          gap: 0.65rem;
        }

        .favorite-card {
          width: 100%;
          text-align: left;
          border: 1px solid var(--color-border-tertiary);
          background: var(--color-background-secondary);
          border-radius: 14px;
          padding: 0.8rem;
          color: var(--color-text-primary);
          cursor: pointer;
        }

        .favorite-card:hover {
          border-color: var(--color-border-info);
          background: var(--color-background-primary);
        }

        .favorite-card-top {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 0.75rem;
        }

        .favorite-score {
          min-width: 36px;
          height: 28px;
          border-radius: 10px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;
          font-weight: 600;
          flex-shrink: 0;
        }

        .favorite-delete {
          width: 28px;
          height: 28px;
          border-radius: 10px;
          padding: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .favorite-delete i {
          margin: 0;
          font-size: 14px;
        }

        @media (max-width: 900px) {
          .layout-grid {
            grid-template-columns: minmax(0, 1fr);
          }

          .workspace-side {
            position: static;
          }
        }

        @media (max-width: 640px) {
          .sponsorship-shell {
            padding: 1.25rem 0.8rem 6rem;
          }

          .sponsorship-header {
            flex-direction: column;
            align-items: flex-start;
          }

          .sponsorship-logo {
            width: 118px;
            height: 43px;
          }

          .sponsorship-title {
            width: 100%;
          }

          .sponsorship-input-row {
            grid-template-columns: minmax(0, 1fr);
          }

          .score-card {
            align-items: flex-start;
          }

          .outreach-item {
            grid-template-columns: minmax(0, 1fr);
          }

          .copy-action {
            width: 100%;
          }

          .insight-grid {
            grid-template-columns: minmax(0, 1fr);
          }

          .favorites-popover {
            right: 0.75rem;
            bottom: 4.9rem;
            width: calc(100vw - 1.5rem);
          }

          .floating-launcher {
            right: 0.75rem;
          }

          .lead-launcher {
            bottom: 5rem;
          }

          .lead-popover {
            right: 0.75rem;
            bottom: 8.75rem;
            width: calc(100vw - 1.5rem);
            max-height: calc(100vh - 10rem);
          }
        }
      `}</style>

      <main className="sponsorship-page">
        <header className="sponsorship-header">
          <div className="sponsorship-title">
            <div className="sponsorship-logo" aria-hidden="true">
              <img src="/logo.svg" alt="" />
            </div>
            <div>
              <h2 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 5px 0", letterSpacing: 0 }}>
                赞助情报分析
              </h2>
              <p style={{ fontSize: 14, color: "var(--color-text-secondary)", margin: 0 }}>
                输入品牌名，AI 判断赞助就绪度与 BD 切入角度
              </p>
            </div>
          </div>
          <span className="sponsorship-chip">
            <i className="ti ti-bookmark" style={{ fontSize: 14 }} aria-hidden="true" />
            {favorites.length} 个收藏
          </span>
        </header>

        <div className="layout-grid">
          <section className="workspace-main">
            <form
              className="sponsorship-command"
              onSubmit={(event) => {
                event.preventDefault();
                analyze();
              }}
            >
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 4 }}>品牌检索</div>
                <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
                  生成赞助就绪度、接触时机和 BD 切入建议。
                </div>
              </div>
              <div className="sponsorship-input-row">
                <div className="sponsorship-input-wrap">
                  <i className="ti ti-search" style={{ fontSize: 16 }} aria-hidden="true" />
                  <input
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    placeholder="输入品牌或公司名称，例如：完美日记"
                  />
                </div>
                <button type="submit" disabled={loading || !input.trim()}>
                  <i className="ti ti-sparkles" style={{ fontSize: 15, marginRight: 6, verticalAlign: -2 }} aria-hidden="true" />
                  {loading ? "分析中..." : "生成分析"}
                </button>
              </div>
              <div className="sponsorship-meta-row">
                <span className="sponsorship-chip">
                  <i className="ti ti-gauge" style={{ fontSize: 14 }} aria-hidden="true" />
                  就绪度评分
                </span>
                <span className="sponsorship-chip">
                  <i className="ti ti-antenna" style={{ fontSize: 14 }} aria-hidden="true" />
                  关键信号
                </span>
                <span className="sponsorship-chip">
                  <i className="ti ti-message-2" style={{ fontSize: 14 }} aria-hidden="true" />
                  BD 话术建议
                </span>
              </div>
            </form>

            {error && (
              <p style={{ color: "var(--color-text-danger)", fontSize: 14, margin: "0 0 1rem" }}>{error}</p>
            )}

            {!loading && !result && !error && (
              <div className="empty-state">
                <i className="ti ti-building-store" style={{ fontSize: 32, display: "block", marginBottom: 12 }} aria-hidden="true" />
                <div style={{ fontSize: 15, color: "var(--color-text-primary)", fontWeight: 650, marginBottom: 6 }}>
                  准备生成第一份赞助简报
                </div>
                <div>输入品牌名称后，系统会整理出可直接用于 BD 跟进的判断。</div>
              </div>
            )}

            {loading && (
              <div className="loading-state">
                <style>{`@keyframes pulseLine { 0%, 100% { opacity: .35 } 50% { opacity: 1 } }`}</style>
                <div style={{ display: "grid", gap: 10, maxWidth: 360, margin: "0 auto 16px" }}>
                  {[0, 1, 2].map((item) => (
                    <div
                      key={item}
                      style={{
                        height: item === 0 ? 18 : 12,
                        borderRadius: 999,
                        background: "var(--color-border-secondary)",
                        animation: "pulseLine 1.1s ease-in-out infinite",
                        animationDelay: `${item * 0.12}s`,
                        width: item === 0 ? "68%" : item === 1 ? "100%" : "84%",
                        margin: "0 auto",
                      }}
                    />
                  ))}
                </div>
                正在分析 {input} 的赞助就绪度...
              </div>
            )}

            {result && (
              <div className="result-stack">

          <div className="score-card">
            <div style={{
              width: 60, height: 60,
              borderRadius: "50%",
              background: sc.bg,
              border: `2px solid ${sc.border}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}>
              <span style={{ fontSize: 22, fontWeight: 500, color: sc.text }}>{result.score}</span>
            </div>
            <div className="score-copy">
              <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 4 }}>
                {activeCompany ? `${activeCompany} · ` : ""}赞助就绪度 / 10
              </div>
              <div style={{ fontSize: 15, fontWeight: 500 }}>{result.scoreLabel}</div>
            </div>
            <button
              type="button"
              className={`icon-button ${isFavorited ? "favorite-active" : ""}`}
              onClick={toggleFavorite}
              title={isFavorited ? "取消收藏当前分析" : "收藏当前分析"}
              aria-label={isFavorited ? "取消收藏当前分析" : "收藏当前分析"}
            >
              <i className={`ti ${isFavorited ? "ti-star-filled" : "ti-star"}`} aria-hidden="true" />
            </button>
          </div>

          {result.signals?.length > 0 && (
            <div className="signal-card">
              <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 12, display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-antenna" style={{ fontSize: 14 }} aria-hidden="true" />
                关键信号
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {result.signals.map((s, i) => {
                  const c = TYPE_COLORS[s.type] || TYPE_COLORS["品牌"];
                  return (
                    <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                      <span style={{
                        background: c.bg,
                        color: c.color,
                        fontSize: 11,
                        padding: "2px 8px",
                        borderRadius: "var(--border-radius-md)",
                        whiteSpace: "nowrap",
                        flexShrink: 0,
                        marginTop: 1,
                      }}>{s.type}</span>
                      <span style={{ fontSize: 14, color: "var(--color-text-secondary)", lineHeight: 1.6 }}>{s.content}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="insight-grid">
            <Card icon="ti-trending-up" label="品牌战略" content={result.brandStrategy} />
            <Card icon="ti-users" label="目标人群" content={result.targetAudience} />
          </div>

          <Card icon="ti-clock-bolt" label="时机窗口" content={result.timing} accentType="info" />
          <Card icon="ti-bulb" label="BD 切入角度" content={result.approach} accentType="success" />
          {outreachItems.length > 0 && (
            <div className="outreach-card">
              <div className="outreach-title">
                <i className="ti ti-copy" style={{ fontSize: 14 }} aria-hidden="true" />
                可复制开场
              </div>
              <div className="outreach-list">
                {outreachItems.map((item) => (
                  <div key={item.key} className="outreach-item">
                    <div>
                      <div className="outreach-item-head">
                        <i className={`ti ${item.icon}`} style={{ fontSize: 14 }} aria-hidden="true" />
                        {item.label}
                      </div>
                      <div className="outreach-text">{item.text}</div>
                    </div>
                    <button
                      type="button"
                      className="copy-action"
                      onClick={() => copyOutreach(item.key, item.text)}
                      aria-label={`复制${item.label}开场话术`}
                    >
                      <i className={`ti ${copiedOutreachKey === item.key ? "ti-check" : "ti-copy"}`} style={{ fontSize: 13 }} aria-hidden="true" />
                      {copiedOutreachKey === item.key ? "已复制" : "复制"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <Card icon="ti-alert-triangle" label="风险提示" content={result.redFlags} accentType="warning" />

          <div className="result-actions">
            <button
              type="button"
              className="secondary-action"
              onClick={() => { setResult(null); setInput(""); setActiveCompany(""); }}
              style={{ fontSize: 13 }}
            >
              <i className="ti ti-refresh" style={{ fontSize: 14 }} aria-hidden="true" />
              继续分析
            </button>
          </div>

              </div>
            )}
          </section>

          <aside className="workspace-side" aria-label="分析摘要">
            <div className="side-panel">
              <div className="side-panel-title">
                <i className="ti ti-clipboard-data" style={{ fontSize: 16 }} aria-hidden="true" />
                当前摘要
              </div>
              {result ? (
                <>
                  <div className="metric-row">
                    <div className="metric-label">品牌</div>
                    <div className="metric-value">{activeCompany || "当前结果"}</div>
                  </div>
                  <div className="metric-row">
                    <div className="metric-label">建议</div>
                    <div className="metric-value">{scoreTierLabel(result.score)}</div>
                  </div>
                  <div className="metric-row">
                    <div className="metric-label">收藏</div>
                    <div className="metric-value">{isFavorited ? "已加入收藏列表" : "可收藏后稍后复盘"}</div>
                  </div>
                </>
              ) : (
                <div style={{ color: "var(--color-text-secondary)", fontSize: 13, lineHeight: 1.6 }}>
                  分析完成后，这里会显示跟进优先级和收藏状态。
                </div>
              )}
            </div>

          </aside>
        </div>
      </main>

      {leadSearchOpen && (
        <aside className="lead-popover" role="dialog" aria-label="智能检索潜在品牌">
          <div className="lead-header">
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 3 }}>智能检索</div>
              <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
                近 3 天融资品牌 · 36氪 + 虎嗅
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="icon-button"
                onClick={discoverLeads}
                disabled={leadSearchLoading}
                title="重新检索"
                aria-label="重新检索潜在品牌"
              >
                <i className="ti ti-refresh" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => setLeadSearchOpen(false)}
                title="关闭"
                aria-label="关闭智能检索"
              >
                <i className="ti ti-x" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="lead-list">
            {leadSearchLoading && (
              <div className="lead-loading">
                <div className="lead-spinner" aria-hidden="true" />
                正在检索近期融资品牌...
              </div>
            )}

            {!leadSearchLoading && leadSearchError && (
              <div className="lead-error">{leadSearchError}</div>
            )}

            {!leadSearchLoading && !leadSearchError && leadSearchResult && (
              <>
                <div className="lead-summary">
                  <div>{leadSearchResult.summary || "已根据近期融资与品牌动态生成潜在线索。"}</div>
                  <div className="lead-summary-meta">
                    <span className="lead-meta-pill">
                      <i className="ti ti-sparkles" aria-hidden="true" />
                      {reviewSourceLabel(leadSearchResult.reviewSource)}
                    </span>
                    <span className="lead-meta-pill" title={sourceStatusTitle(leadSearchResult.sourceStatus)}>
                      <i className="ti ti-antenna" aria-hidden="true" />
                      {sourceStatusLabel(leadSearchResult.sourceStatus)}
                    </span>
                    <span className="lead-meta-pill">
                      <i className="ti ti-building" aria-hidden="true" />
                      {leadSearchResult.leads?.length || 0} 条线索
                    </span>
                  </div>
                </div>

                {leadSearchResult.modelError && (
                  <div className="lead-warning">
                    AI 复核未完成，当前展示规则评分结果。
                  </div>
                )}
              </>
            )}

            {!leadSearchLoading && !leadSearchError && leadSearchResult && leadSearchResult.leads?.length === 0 && (
              <div className="lead-empty">
                <i className="ti ti-search-off" style={{ fontSize: 28, display: "block", marginBottom: 10 }} aria-hidden="true" />
                无匹配潜在品牌
              </div>
            )}

            {!leadSearchLoading && !leadSearchError && leadSearchResult?.leads?.map((lead) => (
              <article key={`${lead.company}-${lead.score}`} className="lead-card">
                <div className="lead-card-top">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 650, marginBottom: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {lead.company}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--color-text-secondary)", lineHeight: 1.55 }}>
                      {lead.sponsorshipFit}
                    </div>
                  </div>
                  <span className="lead-score">{lead.score}</span>
                </div>

                <div className="lead-section">
                  <strong>资金用途：</strong>{lead.fundingUse || "不确定"}
                </div>

                {lead.whyNow?.length > 0 && (
                  <div className="lead-section">
                    <strong>接触理由：</strong>{lead.whyNow.slice(0, 2).join("；")}
                  </div>
                )}

                {lead.risks?.length > 0 && (
                  <div className="lead-section">
                    <strong>风险：</strong>{lead.risks.slice(0, 2).join("；")}
                  </div>
                )}

                {lead.recommendedApproach && (
                  <div className="lead-section">
                    <strong>BD 建议：</strong>{lead.recommendedApproach}
                  </div>
                )}

                {lead.sourceUrls?.length > 0 && (
                  <div className="lead-links" aria-label={`${lead.company} 的来源链接`}>
                    {lead.sourceUrls.slice(0, 3).map((url) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer">
                        <i className="ti ti-link" aria-hidden="true" />
                        {sourceHost(url)}
                      </a>
                    ))}
                  </div>
                )}

                <div className="lead-card-actions">
                  <button type="button" onClick={() => analyzeLead(lead.company)}>
                    <i className="ti ti-sparkles" style={{ fontSize: 13 }} aria-hidden="true" />
                    分析
                  </button>
                </div>
              </article>
            ))}
          </div>
        </aside>
      )}

      {favoritesOpen && (
        <aside className="favorites-popover" role="dialog" aria-label="收藏分析列表">
          <div className="favorites-header">
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 3 }}>收藏分析</div>
              <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>{favorites.length} 个品牌分析结果</div>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={() => setFavoritesOpen(false)}
              title="关闭"
              aria-label="关闭收藏列表"
            >
              <i className="ti ti-x" aria-hidden="true" />
            </button>
          </div>

          <div className="favorites-list">
            {favorites.length === 0 ? (
              <div style={{
                border: "0.5px dashed var(--color-border-secondary)",
                borderRadius: 8,
                padding: "2rem 1rem",
                textAlign: "center",
                color: "var(--color-text-tertiary)",
                fontSize: 13,
              }}>
                <i className="ti ti-bookmark-off" style={{ fontSize: 26, display: "block", marginBottom: 10 }} aria-hidden="true" />
                暂无收藏结果
              </div>
            ) : favorites.map((favorite) => {
              const favoriteScore = scoreStyle(favorite.score);

              return (
                <div
                  key={favorite.id}
                  role="button"
                  tabIndex={0}
                  className="favorite-card"
                  onClick={() => openFavorite(favorite)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openFavorite(favorite);
                    }
                  }}
                >
                  <div className="favorite-card-top">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {favorite.company}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--color-text-secondary)", lineHeight: 1.5 }}>
                        {favorite.scoreLabel}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                      <span
                        className="favorite-score"
                        style={{
                          background: favoriteScore.bg,
                          border: `1px solid ${favoriteScore.border}`,
                          color: favoriteScore.text,
                        }}
                      >
                        {favorite.score}
                      </span>
                      <button
                        type="button"
                        className="favorite-delete"
                        title="删除收藏"
                        aria-label={`删除 ${favorite.company} 的收藏`}
                        onClick={(event) => deleteFavorite(favorite.id, event)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            deleteFavorite(favorite.id, event);
                          }
                        }}
                      >
                        <i className="ti ti-trash" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--color-text-tertiary)", marginTop: 9 }}>
                    {formatFavoriteTime(favorite.createdAt)}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      <button
        type="button"
        className="floating-launcher lead-launcher"
        onClick={openLeadSearch}
        title="智能检索"
        aria-label="打开智能检索"
      >
        <i className="ti ti-radar-2" aria-hidden="true" />
      </button>

      <button
        type="button"
        className="floating-launcher favorites-launcher"
        onClick={() => {
          setLeadSearchOpen(false);
          setFavoritesOpen((open) => !open);
        }}
        title="收藏列表"
        aria-label="打开收藏列表"
      >
        <i className="ti ti-bookmarks" aria-hidden="true" />
        {favorites.length > 0 && <span className="favorites-count">{favorites.length}</span>}
      </button>
    </div>
  );
}
