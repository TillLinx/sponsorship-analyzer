import { useRef, useState } from "react";

const ACCESS_KEY = "sponsorship-analyzer:access-code";
const RECENT_KEY = "sponsorship-analyzer:recent-brands";
const SUGGESTED_BRANDS = ["瑞幸", "霸王茶姬", "喜茶", "蕉下"];

const OUTREACH_ITEMS = [
  ["wechat", "微信开场白"],
  ["emailSubject", "邮件标题"],
  ["emailBody", "邮件正文"],
  ["referral", "转介绍话术"],
];

const ERROR_HINTS = {
  invalid_input: "输入有误，请检查后重试。",
  unauthorized: "访问码无效，请重新输入。",
  rate_limited: "请求过于频繁，请一分钟后再试。",
  model_timeout: "模型响应超时，请稍后重试。",
  model_failed: "模型调用失败，请稍后重试。",
  missing_key: "服务端未配置模型密钥，请联系工具提供者。",
  network: "网络请求失败，请检查网络后重试。",
  timeout: "请求超时，请重试。",
};

const LEVEL_TONE = { 高: "tone-ok", 中: "tone-warn", 低: "tone-mut" };
const POTENTIAL_TONE = { 优先联系: "tone-ok", 观察: "tone-warn", 暂缓: "tone-mut" };
const REVIEW_SOURCE_HINT = {
  partial: "品牌整理部分完成：部分批次模型不可用，对应标题没有整理。",
  error: "品牌整理模型不可用，候选品牌名单可能不完整。",
  timeout: "品牌整理超时，候选品牌名单可能不完整。",
  none: "品牌整理没有执行，候选品牌名单可能不完整。",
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

function loadRecentBrands() {
  const raw = readStorage(RECENT_KEY, []);
  return Array.isArray(raw) ? raw.map(String).filter(Boolean).slice(0, 6) : [];
}

function createRequest(timeoutMs = 58000) {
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

function safeHref(url) {
  return /^https?:\/\//i.test(String(url || "")) ? String(url) : "#";
}

function BrandRadar() {
  return (
    <div className="radar" aria-hidden="true">
      <svg viewBox="0 0 320 320" role="presentation">
        <circle cx="160" cy="160" r="140" className="radar-ring" />
        <circle cx="160" cy="160" r="100" className="radar-ring" />
        <circle cx="160" cy="160" r="60" className="radar-ring" />
        <line x1="20" y1="160" x2="300" y2="160" className="radar-axis" />
        <line x1="160" y1="20" x2="160" y2="300" className="radar-axis" />
        <g className="radar-sweep">
          <path d="M160 160 L300 160 A140 140 0 0 1 286 208 Z" className="radar-wedge" />
          <line x1="160" y1="160" x2="300" y2="160" className="radar-beam" />
        </g>
        <g className="radar-blip radar-blip-1">
          <circle cx="236" cy="98" r="4" />
          <text x="248" y="102">瑞幸</text>
        </g>
        <g className="radar-blip radar-blip-2">
          <circle cx="84" cy="96" r="4" />
          <text x="72" y="100" textAnchor="end">Miu Miu</text>
        </g>
        <g className="radar-blip radar-blip-3">
          <circle cx="238" cy="226" r="4" />
          <text x="250" y="230">星巴克</text>
        </g>
        <g className="radar-blip radar-blip-4">
          <circle cx="82" cy="232" r="4" />
          <text x="70" y="236" textAnchor="end">小米</text>
        </g>
        <circle cx="160" cy="160" r="5" className="radar-center" />
        <circle cx="160" cy="160" r="16" className="radar-ping" />
      </svg>
      <span className="radar-caption">示意：营销媒体动作里的品牌信号</span>
    </div>
  );
}

function ScoreGauge({ score, tone }) {
  const clamped = Math.max(1, Math.min(10, Number(score) || 1));
  const cx = 120;
  const cy = 100;
  const r = 80;
  const dots = Array.from({ length: 10 }, (_, index) => {
    const angle = Math.PI - ((index + 0.5) / 10) * Math.PI;
    return { x: cx + r * Math.cos(angle), y: cy - r * Math.sin(angle), on: index < clamped };
  });
  const needleAngle = Math.PI - (clamped / 10) * Math.PI;
  const nx = cx + (r - 22) * Math.cos(needleAngle);
  const ny = cy - (r - 22) * Math.sin(needleAngle);
  return (
    <svg className={`gauge fill-${tone}`} viewBox="0 0 240 120" role="img" aria-label={`赞助意愿 ${clamped} / 10`}>
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} className="gauge-track" />
      {dots.map((dot, index) => (
        <circle key={index} cx={dot.x} cy={dot.y} r="4" className={dot.on ? "gauge-dot gauge-dot-on" : "gauge-dot"} />
      ))}
      <line x1={cx} y1={cy} x2={nx} y2={ny} className="gauge-needle" />
      <circle cx={cx} cy={cy} r="4" className="gauge-hub" />
      <text x={cx} y={cy - 12} textAnchor="middle" className="gauge-value">
        {clamped}
      </text>
      <text x={cx} y={cy + 16} textAnchor="middle" className="gauge-unit">
        / 10
      </text>
    </svg>
  );
}

const POTENTIAL_TIERS = [
  ["优先联系", "tone-ok"],
  ["观察", "tone-warn"],
  ["暂缓", "tone-mut"],
];

function TierBar({ results }) {
  const total = results.length || 1;
  return (
    <div className="tier-bar">
      <div className="tier-bar-track" aria-hidden="true">
        {POTENTIAL_TIERS.map(([tier, tone]) => {
          const count = results.filter((item) => item.tier === tier).length;
          if (!count) return null;
          return <span key={tier} className={`tier-bar-seg bg-${tone}`} style={{ width: `${(count / total) * 100}%` }} />;
        })}
      </div>
      <div className="tier-legend">
        {POTENTIAL_TIERS.map(([tier, tone]) => (
          <span key={tier} className="tier-legend-item">
            <span className={`tier-legend-dot bg-${tone}`} aria-hidden="true" />
            {tier} {results.filter((item) => item.tier === tier).length}
          </span>
        ))}
      </div>
    </div>
  );
}

function SourceStatusList({ sourceStatus, webSearch = false }) {
  const list = Array.isArray(sourceStatus) ? sourceStatus : [];
  return (
    <ul className="source-status">
      {list.map((source) => (
        <li key={source.key}>
          <span className={`dot ${source.ok ? "dot-ok" : "dot-bad"}`} aria-hidden="true" />
          <span>{source.name}</span>
          <span className="meta">{source.ok ? `${source.itemCount} 条` : source.error || "不可用"}</span>
        </li>
      ))}
      {webSearch && (
        <li>
          <span className="dot dot-ok" aria-hidden="true" />
          <span>联网搜索</span>
          <span className="meta">近 90 天</span>
        </li>
      )}
    </ul>
  );
}

function SignalList({ signals }) {
  if (!signals || signals.length === 0) {
    return <p className="empty-line">未查到可以确认的近期动作。</p>;
  }
  return (
    <ul className="signals">
      {signals.map((signal, index) => (
        <li className="signal" key={index}>
          <span className="tag">{signal.type}</span>
          <div className="signal-body">
            <p className="signal-content">{signal.content}</p>
            <p className="signal-meta">
              {signal.date && <span>{signal.date}</span>}
              {signal.source && <span>{signal.source}</span>}
              {signal.url && (
                <a href={safeHref(signal.url)} target="_blank" rel="noreferrer">
                  来源 ↗
                </a>
              )}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function EvidenceList({ items }) {
  if (!items || items.length === 0) {
    return <p className="side-note">媒体站内没有检索到相关条目。</p>;
  }
  return (
    <ul className="evidence-list">
      {items.map((item, index) => (
        <li key={index}>
          <a href={safeHref(item.url)} target="_blank" rel="noreferrer">
            {item.title}
          </a>
          <span>
            {item.sourceName}
            {item.publishedAt ? ` · ${item.publishedAt}` : " · 日期未知"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function BrandResultView({ data, onCopy, copiedKey }) {
  const result = data.result;
  const tone = LEVEL_TONE[result.desireLevel] || "tone-mut";
  return (
    <div className="result-grid">
      <div>
        <section className={`verdict ${tone}`}>
          <div className="verdict-top">
            <div>
              <span className="eyebrow">赞助意愿</span>
              <h2>{result.brand}</h2>
            </div>
            <span className="asof">数据时点：{formatUtc8(data.checkedAt)}</span>
          </div>
          <div className="verdict-body">
            <ScoreGauge score={result.desireScore} tone={tone} />
            <div className="verdict-copy">
              <span className={`level-badge ${tone}`}>{result.desireLevel}意愿</span>
              <p>{result.scoreLabel}</p>
            </div>
          </div>
        </section>

        <section className="sheet">
          <h3>近期动作与信号</h3>
          <SignalList signals={result.signals} />
        </section>

        <section className="sheet">
          <h3>判断依据</h3>
          <div className="facts-grid">
            <div>
              <h4>当前营销重点</h4>
              <p>{result.brandStrategy}</p>
            </div>
            <div>
              <h4>目标人群</h4>
              <p>{result.targetAudience}</p>
            </div>
            <div>
              <h4>时机窗口</h4>
              <p>{result.timing}</p>
            </div>
            <div>
              <h4>风险与不确定</h4>
              <p>{result.redFlags}</p>
            </div>
          </div>
        </section>

        <section className="sheet sheet-accent">
          <h3>切入角度</h3>
          <p className="approach-text">{result.approach}</p>
        </section>

        {result.outreach && (
          <section className="sheet">
            <h3>开场话术</h3>
            <div className="outreach-list">
              {OUTREACH_ITEMS.filter(([key]) => result.outreach[key]).map(([key, label]) => (
                <div className="outreach-row" key={key}>
                  <div className="outreach-head">
                    <h4>{label}</h4>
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
          </section>
        )}
      </div>

      <aside className="result-side">
        <section className="side-card">
          <h3>取证来源</h3>
          <SourceStatusList sourceStatus={data.sourceStatus} webSearch={data.webSearch} />
          <p className="side-note">证据只来自公开检索；查不到不等于没有。</p>
        </section>

        <section className="side-card">
          <h3>媒体条目</h3>
          <EvidenceList items={data.evidence} />
        </section>

        <section className="side-card">
          <h3>怎么读评分</h3>
          <dl className="scale-legend">
            <div>
              <dt className="tone-ok">7–10</dt>
              <dd>高意愿：近期投放、联名、代言活跃</dd>
            </div>
            <div>
              <dt className="tone-warn">4–6</dt>
              <dd>中意愿：有零散营销动作</dd>
            </div>
            <div>
              <dt className="tone-mut">1–3</dt>
              <dd>低意愿：未见近期营销动作</dd>
            </div>
          </dl>
        </section>
      </aside>
    </div>
  );
}

function PotentialBrandCard({ item, onCheckBrand }) {
  const tone = POTENTIAL_TONE[item.tier] || "tone-mut";
  return (
    <article className={`brand-card ${tone}`}>
      <div className="brand-card-head">
        <div className="brand-card-title">
          <h3>{item.brand}</h3>
          {item.category && <span>{item.category}</span>}
        </div>
        <span className={`level-badge ${tone}`}>{item.tier}</span>
      </div>
      {item.whyNow && <p className="brand-card-why">{item.whyNow}</p>}
      {item.angle && (
        <p className="brand-card-angle">
          <strong>切入</strong>
          {item.angle}
        </p>
      )}
      {item.evidence?.length > 0 && (
        <ul className="brand-card-evidence">
          {item.evidence.map((evidence) => (
            <li key={evidence.idx}>
              <span className="evidence-num">#{evidence.idx}</span>
              <a href={safeHref(evidence.url)} target="_blank" rel="noreferrer">
                {evidence.title}
              </a>
              <span className="meta">
                {evidence.sourceName}
                {evidence.publishedAt ? ` · ${evidence.publishedAt}` : " · 日期未知"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="brand-card-foot">
        <button type="button" className="link-btn" onClick={() => onCheckBrand(item.brand)}>
          查它的赞助意愿 →
        </button>
      </div>
    </article>
  );
}

export default function App() {
  const [tab, setTab] = useState("brand");
  const [needAccess, setNeedAccess] = useState(false);
  const [accessInput, setAccessInput] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [recentBrands, setRecentBrands] = useState(loadRecentBrands);
  const [brandInput, setBrandInput] = useState("");
  const [brandResult, setBrandResult] = useState({ status: "idle" });
  const [potential, setPotential] = useState({ status: "idle" });
  const pendingRetry = useRef(null);
  const brandReq = useRef(null);
  const potentialReq = useRef(null);

  const checkBrand = async (rawBrand) => {
    const brand = String(rawBrand ?? brandInput).trim().slice(0, 40);
    if (!brand || brandResult.status === "loading") return;
    setTab("brand");
    setBrandInput(brand);
    const request = createRequest(58000);
    brandReq.current = request;
    setBrandResult({ status: "loading", brand });
    try {
      const data = await apiPost("/api/brand-intent", { brand }, request.signal);
      setBrandResult({ status: "done", brand, data });
      setRecentBrands((list) => {
        const next = [brand, ...list.filter((item) => item.toLowerCase() !== brand.toLowerCase())].slice(0, 6);
        writeStorage(RECENT_KEY, next);
        return next;
      });
    } catch (error) {
      if (error.code === "cancelled") {
        setBrandResult(request.timedOut() ? { status: "error", brand, error: ERROR_HINTS.timeout } : { status: "idle" });
      } else if (error.status === 401) {
        pendingRetry.current = "brand";
        setNeedAccess(true);
        setBrandResult({ status: "error", brand, error: ERROR_HINTS.unauthorized });
      } else {
        setBrandResult({ status: "error", brand, error: describeError(error) });
      }
    } finally {
      request.dispose();
      brandReq.current = null;
    }
  };

  const cancelBrand = () => {
    if (brandReq.current) brandReq.current.abort();
  };

  const runPotential = async () => {
    if (potential.status === "loading") return;
    const request = createRequest(58000);
    potentialReq.current = request;
    setPotential({ status: "loading" });
    try {
      const data = await apiPost("/api/potential-brands", {}, request.signal);
      setPotential({ status: "done", data });
    } catch (error) {
      if (error.code === "cancelled") {
        setPotential(request.timedOut() ? { status: "error", error: ERROR_HINTS.timeout } : { status: "idle" });
      } else if (error.status === 401) {
        pendingRetry.current = "potential";
        setNeedAccess(true);
        setPotential({ status: "error", error: ERROR_HINTS.unauthorized });
      } else {
        setPotential({ status: "error", error: describeError(error) });
      }
    } finally {
      request.dispose();
      potentialReq.current = null;
    }
  };

  const cancelPotential = () => {
    if (potentialReq.current) potentialReq.current.abort();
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

  const submitAccess = () => {
    const code = accessInput.trim();
    if (!code) return;
    writeStorage(ACCESS_KEY, code);
    setAccessInput("");
    setNeedAccess(false);
    const retry = pendingRetry.current;
    pendingRetry.current = null;
    if (retry === "brand") checkBrand(brandResult.brand || brandInput);
    else if (retry === "potential") runPotential();
  };

  const potentialResults = potential.status === "done" ? potential.data.results || [] : [];
  const mainResults = potentialResults.filter((item) => item.tier !== "暂缓");
  const pausedResults = potentialResults.filter((item) => item.tier === "暂缓");

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead-inner">
          <div className="brandbar">
            <span className="brand">
              <img src="/logo.svg" alt="" />
              <span>赞助情报分析</span>
            </span>
            <span className="brand-tag">内部邀请试用</span>
          </div>

          <div className="tabs" role="tablist" aria-label="两条线">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "brand"}
              className={`tab${tab === "brand" ? " tab-active" : ""}`}
              onClick={() => setTab("brand")}
            >
              <span className="tab-title">查品牌</span>
              <span className="tab-sub">品牌赞助意愿</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "potential"}
              className={`tab${tab === "potential" ? " tab-active" : ""}`}
              onClick={() => setTab("potential")}
            >
              <span className="tab-title">找潜在品牌</span>
              <span className="tab-sub">数据源扫描</span>
            </button>
          </div>

          <div className="hero-grid">
            <div className="hero-main">
              {tab === "brand" ? (
                <>
                  <div className="hero">
                    <h1>这个品牌，现在想不想花钱赞助？</h1>
                    <p>输入品牌名，联网检索最近 90 天的公开动作，判断赞助意愿，给出切入角度和开场话术。</p>
                  </div>
                  <form
                    className="search"
                    onSubmit={(event) => {
                      event.preventDefault();
                      checkBrand();
                    }}
                  >
                    <input
                      value={brandInput}
                      onChange={(event) => setBrandInput(event.target.value)}
                      placeholder="输入品牌名，例如：瑞幸"
                      maxLength={40}
                      aria-label="品牌名"
                    />
                    <button type="submit" className="btn-cta" disabled={!brandInput.trim() || brandResult.status === "loading"}>
                      {brandResult.status === "loading" ? "查询中…" : "查赞助意愿"}
                    </button>
                  </form>
                  <div className="quick-row">
                    <span className="quick-label">试试</span>
                    {SUGGESTED_BRANDS.map((brand) => (
                      <button
                        key={brand}
                        type="button"
                        className="quick-chip"
                        onClick={() => checkBrand(brand)}
                        disabled={brandResult.status === "loading"}
                      >
                        {brand}
                      </button>
                    ))}
                    {recentBrands.length > 0 && (
                      <>
                        <span className="quick-label">最近查过</span>
                        {recentBrands.map((brand) => (
                          <button
                            key={`recent-${brand}`}
                            type="button"
                            className="quick-chip"
                            onClick={() => checkBrand(brand)}
                            disabled={brandResult.status === "loading"}
                          >
                            {brand}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="hero">
                    <h1>最近哪些品牌，可能愿意掏钱赞助？</h1>
                    <p>拉取数英、广告门、SocialBeta、梅花网最近的品牌动作，自动分析哪些是值得联系的潜在赞助品牌。</p>
                  </div>
                  <div className="scan-bar">
                    <button type="button" className="btn-cta" onClick={runPotential} disabled={potential.status === "loading"}>
                      {potential.status === "loading" ? "扫描分析中…" : "扫描潜在品牌"}
                    </button>
                    <span className="scan-note">四个营销媒体最近动作 · 约 30 秒</span>
                  </div>
                </>
              )}
            </div>
            <BrandRadar />
          </div>
        </div>
      </header>

      <main className="page">
        {needAccess && (
          <div className="gate" role="alert">
            <span>需要访问码</span>
            <input
              type="password"
              value={accessInput}
              onChange={(event) => setAccessInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitAccess();
              }}
              placeholder="输入访问码，确认后自动重试"
              aria-label="访问码"
            />
            <button type="button" className="btn-secondary btn-sm" onClick={submitAccess}>
              确认
            </button>
          </div>
        )}

        {tab === "brand" && (
          <>
            {brandResult.status === "idle" && (
              <section className="state-card">
                <h2>输入一个品牌，看看它现在想不想赞助</h2>
                <p>结果会给出四块内容：赞助意愿评分、近期动作与信号、切入角度，以及可以直接用的开场话术。</p>
                <div className="feature-grid">
                  <div>
                    <h3>近期动作</h3>
                    <p>来自 SocialBeta、数英站内检索和联网搜索，逐条标出时间和来源。</p>
                  </div>
                  <div>
                    <h3>赞助意愿 1–10</h3>
                    <p>近期有活跃投放、联名、代言、新品推广 → 高；只有零散动作 → 中；查不到 → 低。</p>
                  </div>
                  <div>
                    <h3>怎么联系</h3>
                    <p>切入角度，加微信开场白、邮件标题与正文、转介绍话术。</p>
                  </div>
                </div>
              </section>
            )}

            {brandResult.status === "loading" && (
              <section className="state-card">
                <h2>正在查「{brandResult.brand}」</h2>
                <p>检索 SocialBeta、数英的近期条目，再联网搜索最近 90 天的公开营销动作，随后判断赞助意愿。大约需要 10–25 秒。</p>
                <div className="state-actions">
                  <button type="button" className="btn-secondary" onClick={cancelBrand}>
                    取消
                  </button>
                </div>
              </section>
            )}

            {brandResult.status === "error" && (
              <section className="state-card">
                <h2>查询没成功</h2>
                <p className="error-line">{brandResult.error}</p>
                <div className="state-actions">
                  <button
                    type="button"
                    className="btn-cta btn-sm"
                    onClick={() => checkBrand(brandResult.brand || brandInput)}
                  >
                    重新查询
                  </button>
                </div>
              </section>
            )}

            {brandResult.status === "done" && (
              <BrandResultView data={brandResult.data} onCopy={copyText} copiedKey={copiedKey} />
            )}
          </>
        )}

        {tab === "potential" && (
          <>
            {potential.status === "idle" && (
              <section className="state-card">
                <h2>还没有扫描</h2>
                <p>点上方「扫描潜在品牌」：抓取数英、广告门、SocialBeta、梅花网最近的品牌动作，整理品牌名，再判断哪些值得联系。</p>
                <div className="feature-grid">
                  <div>
                    <h3>四源近期动作</h3>
                    <p>数英 · 广告门 · SocialBeta · 梅花网；失败来源会写明原因。</p>
                  </div>
                  <div>
                    <h3>潜在品牌分档</h3>
                    <p>优先联系 / 观察 / 暂缓，非品牌方（代理商、行业机构）标暂缓。</p>
                  </div>
                  <div>
                    <h3>一键深查</h3>
                    <p>每张品牌卡都能跳到「查品牌」，判断它现在的赞助意愿和开场话术。</p>
                  </div>
                </div>
              </section>
            )}

            {potential.status === "loading" && (
              <section className="state-card">
                <h2>正在扫描和分析</h2>
                <p>抓取四个营销媒体的最近动作，整理品牌名，再分析哪些是潜在赞助品牌。约 30 秒。</p>
                <div className="state-actions">
                  <button type="button" className="btn-secondary" onClick={cancelPotential}>
                    取消
                  </button>
                </div>
              </section>
            )}

            {potential.status === "error" && (
              <section className="state-card">
                <h2>扫描没成功</h2>
                <p className="error-line">{potential.error}</p>
                <div className="state-actions">
                  <button type="button" className="btn-cta btn-sm" onClick={runPotential}>
                    重新扫描
                  </button>
                </div>
              </section>
            )}

            {potential.status === "done" && (
              <>
                {potential.data.degraded && (
                  <div className="notice notice-danger">
                    来源异常：四个来源都没有解析到条目。这不代表没有机会，请稍后重试。
                  </div>
                )}
                {potential.data.reviewSource !== "model" && (
                  <div className="notice notice-info">
                    {REVIEW_SOURCE_HINT[potential.data.reviewSource] || "品牌整理没有完整执行。"}
                  </div>
                )}
                {potential.data.analysisSource !== "model" && (
                  <div className="notice notice-info">模型分析暂时不可用，下面先列出候选品牌的近期动作。</div>
                )}

                <section className="sheet sheet-tier">
                  <TierBar results={potentialResults} />
                </section>

                <div className="scan-summary">
                  <p>
                    共扫描 {potential.data.itemCount} 条 · 识别 {potential.data.brandCount} 个品牌 · 筛出 {mainResults.length} 个潜在品牌
                    {pausedResults.length > 0 ? ` · ${pausedResults.length} 个暂缓` : ""}
                  </p>
                  <span className="asof">扫描时点：{formatUtc8(potential.data.generatedAt)}</span>
                </div>

                <section className="sheet sheet-source">
                  <SourceStatusList sourceStatus={potential.data.sourceStatus} />
                </section>

                {mainResults.length === 0 && (
                  <section className="state-card">
                    <h2>这次没有筛出优先联系或观察的品牌</h2>
                    <p>可以稍后重新扫描，或者用「查品牌」直接查一个品牌。</p>
                  </section>
                )}

                {mainResults.length > 0 && (
                  <div className="potential-list">
                    {mainResults.map((item) => (
                      <PotentialBrandCard key={item.brand} item={item} onCheckBrand={checkBrand} />
                    ))}
                  </div>
                )}

                {pausedResults.length > 0 && (
                  <details className="more-group">
                    <summary>另有 {pausedResults.length} 个暂缓（非品牌方或信号不足）</summary>
                    <div className="potential-list">
                      {pausedResults.map((item) => (
                        <PotentialBrandCard key={item.brand} item={item} onCheckBrand={checkBrand} />
                      ))}
                    </div>
                  </details>
                )}
              </>
            )}
          </>
        )}

        <footer className="foot">
          <div className="foot-inner">
            事实来自营销媒体与公开检索；模型只做整理与判断，不补造事实。查不到不等于没有。
          </div>
        </footer>
      </main>
    </div>
  );
}
