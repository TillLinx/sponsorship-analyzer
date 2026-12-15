import { useRef, useState } from "react";

const ACCESS_KEY = "sponsorship-analyzer:access-code";
const RECENT_KEY = "sponsorship-analyzer:recent-brands";
const SUGGESTED_BRANDS = ["瑞幸", "霸王茶姬", "喜茶", "蕉下"];
const DATA_SOURCES = ["数英", "广告门", "SocialBeta", "梅花网"];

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

const RADAR_TICKS = Array.from({ length: 36 }, (_, index) => {
  const angle = (index / 36) * Math.PI * 2;
  const inner = index % 3 === 0 ? 183 : 187;
  return {
    x1: 220 + inner * Math.cos(angle),
    y1: 220 + inner * Math.sin(angle),
    x2: 220 + 190 * Math.cos(angle),
    y2: 220 + 190 * Math.sin(angle),
    major: index % 3 === 0,
  };
});

const RADAR_BLIPS = [
  { name: "瑞幸", cx: 322, cy: 132, tx: 336, ty: 137, anchor: "start", delay: "0s" },
  { name: "星巴克", cx: 124, cy: 170, tx: 110, ty: 175, anchor: "end", delay: "0.6s" },
  { name: "小米", cx: 150, cy: 318, tx: 136, ty: 323, anchor: "end", delay: "1.2s" },
  { name: "Miu Miu", cx: 320, cy: 304, tx: 334, ty: 309, anchor: "start", delay: "1.8s" },
  { name: "霸王茶姬", cx: 222, cy: 72, tx: 222, ty: 48, anchor: "middle", delay: "2.4s" },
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

function SearchIcon() {
  return (
    <svg className="search-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M20 20l-4.2-4.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function ModeTabs({ tab, onChange, dark = false }) {
  return (
    <div className={`mode-tabs${dark ? " mode-tabs-dark" : ""}`} role="tablist" aria-label="两条线">
      <button
        type="button"
        role="tab"
        aria-selected={tab === "brand"}
        className={`mode-tab${tab === "brand" ? " is-active" : ""}`}
        onClick={() => onChange("brand")}
      >
        查品牌
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === "potential"}
        className={`mode-tab${tab === "potential" ? " is-active" : ""}`}
        onClick={() => onChange("potential")}
      >
        找潜在品牌
      </button>
    </div>
  );
}

function BrandRadar() {
  return (
    <svg viewBox="0 0 440 440" aria-hidden="true">
      <defs>
        <radialGradient id="radar-sweep-grad" cx="220" cy="220" r="205" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#5EEAD4" stopOpacity="0.5" />
          <stop offset="0.55" stopColor="#2DD4BF" stopOpacity="0.14" />
          <stop offset="1" stopColor="#2DD4BF" stopOpacity="0" />
        </radialGradient>
        <filter id="radar-glow" x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <circle cx="220" cy="220" r="190" className="radar-ring radar-ring-outer" />
      <circle cx="220" cy="220" r="150" className="radar-ring" />
      <circle cx="220" cy="220" r="105" className="radar-ring" />
      <circle cx="220" cy="220" r="60" className="radar-ring" />
      <line x1="30" y1="220" x2="410" y2="220" className="radar-axis" />
      <line x1="220" y1="30" x2="220" y2="410" className="radar-axis" />

      {RADAR_TICKS.map((tick, index) => (
        <line
          key={index}
          x1={tick.x1}
          y1={tick.y1}
          x2={tick.x2}
          y2={tick.y2}
          className={tick.major ? "radar-tick radar-tick-major" : "radar-tick"}
        />
      ))}

      <g className="radar-sweep">
        <path d="M220 220 L410 220 A190 190 0 0 1 381 321 Z" fill="url(#radar-sweep-grad)" />
        <line x1="220" y1="220" x2="410" y2="220" stroke="#5EEAD4" strokeWidth="2" strokeLinecap="round" />
      </g>

      {RADAR_BLIPS.map((blip) => (
        <g key={blip.name}>
          <circle cx={blip.cx} cy={blip.cy} r="10" className="radar-pulse" style={{ animationDelay: blip.delay }} />
          <circle cx={blip.cx} cy={blip.cy} r="5" fill="#5EEAD4" filter="url(#radar-glow)" />
          <text
            x={blip.tx}
            y={blip.ty}
            textAnchor={blip.anchor}
            className="radar-blip-label"
          >
            {blip.name}
          </text>
        </g>
      ))}

      <circle cx="220" cy="220" r="22" className="radar-center-ring" />
      <circle cx="220" cy="220" r="6" className="radar-center-core" filter="url(#radar-glow)" />
    </svg>
  );
}

function ScoreRing({ score, tone }) {
  const value = Math.max(1, Math.min(10, Number(score) || 1));
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - value / 10);
  return (
    <div className={`score-ring ${tone}`}>
      <svg viewBox="0 0 132 132" role="img" aria-label={`赞助意愿 ${value} / 10`}>
        <circle cx="66" cy="66" r={radius} className="ring-track" />
        <circle
          cx="66"
          cy="66"
          r={radius}
          className="ring-progress"
          transform="rotate(-90 66 66)"
          style={{ strokeDasharray: circumference, strokeDashoffset: offset, "--ring-circ": circumference, "--ring-offset": offset }}
        />
      </svg>
      <div className="ring-center">
        <span className="ring-value">{value}</span>
        <span className="ring-unit">/ 10</span>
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
    <ul className="signal-list">
      {signals.map((signal, index) => (
        <li className="signal-item" key={index}>
          <span className="signal-tag">{signal.type}</span>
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

function BrandResult({ data, onCopy, copiedKey }) {
  const result = data.result;
  const tone = LEVEL_TONE[result.desireLevel] || "tone-mut";
  return (
    <div className="brand-layout">
      <div className="stack">
        <section className="card verdict-card">
          <ScoreRing score={result.desireScore} tone={tone} />
          <div className="verdict-info">
            <span className="verdict-kicker">赞助意愿</span>
            <h2>{result.brand}</h2>
            <div className="verdict-line">
              <span className={`tier-pill ${tone}`}>{result.desireLevel}意愿</span>
              <p>{result.scoreLabel}</p>
            </div>
            <span className="meta-time">数据时点：{formatUtc8(data.checkedAt)}</span>
          </div>
        </section>

        <section className="card">
          <h3 className="card-title">近期动作与信号</h3>
          <SignalList signals={result.signals} />
        </section>

        <section className="card">
          <h3 className="card-title">判断依据</h3>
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

        <section className="approach-card">
          <span className="approach-kicker">切入角度</span>
          <p>{result.approach}</p>
        </section>

        {result.outreach && (
          <section className="card">
            <h3 className="card-title">开场话术</h3>
            <div className="outreach-list">
              {OUTREACH_ITEMS.filter(([key]) => result.outreach[key]).map(([key, label]) => (
                <div className="outreach-row" key={key}>
                  <div className="outreach-head">
                    <h4>{label}</h4>
                    <button
                      type="button"
                      className="copy-btn"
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

      <aside className="brand-side">
        <section className="card side-card">
          <h3 className="card-title">取证来源</h3>
          <SourceStatusList sourceStatus={data.sourceStatus} webSearch={data.webSearch} />
          <p className="side-note">证据只来自公开检索；查不到不等于没有。</p>
        </section>

        <section className="card side-card">
          <h3 className="card-title">媒体条目</h3>
          <EvidenceList items={data.evidence} />
        </section>

        <section className="card side-card">
          <h3 className="card-title">怎么读评分</h3>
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

const POTENTIAL_TIERS = [
  ["优先联系", "tone-ok"],
  ["观察", "tone-warn"],
  ["暂缓", "tone-mut"],
];

function TierBar({ results }) {
  const total = results.length || 1;
  return (
    <div className="tier-summary">
      <div className="tier-bar" aria-hidden="true">
        {POTENTIAL_TIERS.map(([tier, tone]) => {
          const count = results.filter((item) => item.tier === tier).length;
          if (!count) return null;
          return <span key={tier} className={`tier-seg bg-${tone}`} style={{ width: `${(count / total) * 100}%` }} />;
        })}
      </div>
      <div className="tier-legend">
        {POTENTIAL_TIERS.map(([tier, tone]) => (
          <span key={tier} className="tier-legend-item">
            <span className={`legend-dot bg-${tone}`} aria-hidden="true" />
            {tier} {results.filter((item) => item.tier === tier).length}
          </span>
        ))}
      </div>
    </div>
  );
}

function PotentialBrandCard({ item, onCheckBrand }) {
  const tone = POTENTIAL_TONE[item.tier] || "tone-mut";
  const initial = Array.from(String(item.brand || "").trim())[0] || "?";
  return (
    <article className={`lead-card ${tone}`}>
      <div className="lead-head">
        <div className="lead-id">
          <span className={`lead-mark ${tone}`} aria-hidden="true">
            {initial}
          </span>
          <div>
            <h3>{item.brand}</h3>
            {item.category && <span className="lead-cat">{item.category}</span>}
          </div>
        </div>
        <span className={`tier-pill ${tone}`}>{item.tier}</span>
      </div>
      {item.whyNow && <p className="lead-why">{item.whyNow}</p>}
      {item.angle && (
        <p className="lead-angle">
          <span>切入</span>
          {item.angle}
        </p>
      )}
      {item.evidence?.length > 0 && (
        <ul className="lead-evidence">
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
      <div className="lead-foot">
        <button type="button" className="btn-primary btn-sm" onClick={() => onCheckBrand(item.brand)}>
          查它的赞助意愿 →
        </button>
      </div>
    </article>
  );
}

function PotentialResult({ data, onCheckBrand }) {
  const results = data.results || [];
  const main = results.filter((item) => item.tier !== "暂缓");
  const paused = results.filter((item) => item.tier === "暂缓");
  return (
    <div className="potential-result">
      {data.degraded && (
        <div className="banner banner-danger">来源异常：四个来源都没有解析到条目。这不代表没有机会，请稍后重试。</div>
      )}
      {data.reviewSource !== "model" && (
        <div className="banner banner-info">{REVIEW_SOURCE_HINT[data.reviewSource] || "品牌整理没有完整执行。"}</div>
      )}
      {data.analysisSource !== "model" && (
        <div className="banner banner-info">模型分析暂时不可用，下面先列出候选品牌的近期动作。</div>
      )}

      <section className="card summary-card">
        <div className="summary-stats">
          <div>
            <span className="stat-num">{data.itemCount}</span>
            <span className="stat-label">扫描条目</span>
          </div>
          <div>
            <span className="stat-num">{data.brandCount}</span>
            <span className="stat-label">识别品牌</span>
          </div>
          <div>
            <span className="stat-num">{main.length}</span>
            <span className="stat-label">潜在品牌</span>
          </div>
        </div>
        <div className="summary-side">
          <TierBar results={results} />
          <span className="meta-time">扫描时点：{formatUtc8(data.generatedAt)}</span>
        </div>
      </section>

      <div className="source-row-card">
        <SourceStatusList sourceStatus={data.sourceStatus} />
      </div>

      {main.length === 0 && <div className="card empty-card">这次没有筛出优先联系或观察的品牌。</div>}

      {main.length > 0 && (
        <div className="lead-list">
          {main.map((item) => (
            <PotentialBrandCard key={item.brand} item={item} onCheckBrand={onCheckBrand} />
          ))}
        </div>
      )}

      {paused.length > 0 && (
        <details className="paused-group">
          <summary>另有 {paused.length} 个暂缓（非品牌方或信号不足）</summary>
          <div className="lead-list">
            {paused.map((item) => (
              <PotentialBrandCard key={item.brand} item={item} onCheckBrand={onCheckBrand} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function BrandSkeleton() {
  return (
    <div className="brand-layout">
      <div className="stack">
        <div className="card skeleton-card">
          <div className="sk sk-ring" />
          <div className="sk-lines">
            <div className="sk sk-line w30" />
            <div className="sk sk-line w50 sk-tall" />
            <div className="sk sk-line w70" />
          </div>
        </div>
        <div className="card">
          <div className="sk-lines">
            <div className="sk sk-line w30" />
            <div className="sk sk-line w100" />
            <div className="sk sk-line w90" />
            <div className="sk sk-line w70" />
          </div>
        </div>
        <div className="card">
          <div className="sk sk-grid">
            <div className="sk sk-block" />
            <div className="sk sk-block" />
            <div className="sk sk-block" />
            <div className="sk sk-block" />
          </div>
        </div>
      </div>
      <div className="brand-side">
        <div className="card skeleton-card">
          <div className="sk-lines">
            <div className="sk sk-line w50" />
            <div className="sk sk-line w100" />
            <div className="sk sk-line w90" />
          </div>
        </div>
        <div className="card skeleton-card">
          <div className="sk-lines">
            <div className="sk sk-line w50" />
            <div className="sk sk-line w100" />
            <div className="sk sk-line w80" />
          </div>
        </div>
      </div>
    </div>
  );
}

function PotentialSkeleton() {
  return (
    <div className="potential-result">
      <div className="card skeleton-card">
        <div className="sk-lines">
          <div className="sk sk-line w30" />
          <div className="sk sk-line w60" />
        </div>
      </div>
      <div className="lead-list">
        {[0, 1, 2].map((item) => (
          <div className="card skeleton-card" key={item}>
            <div className="sk sk-mark" />
            <div className="sk-lines">
              <div className="sk sk-line w40 sk-tall" />
              <div className="sk sk-line w100" />
              <div className="sk sk-line w80" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry, retryLabel = "重新查询" }) {
  return (
    <section className="card state-card">
      <h2>没有成功</h2>
      <p>{message}</p>
      <button type="button" className="btn-primary" onClick={onRetry}>
        {retryLabel}
      </button>
    </section>
  );
}

function AccessModal({ value, onChange, onSubmit, error }) {
  return (
    <div className="gate-overlay">
      <div className="gate-modal" role="dialog" aria-modal="true" aria-labelledby="gate-title">
        <h2 id="gate-title">需要访问码</h2>
        <p>这是内部邀请试用，请输入朋友给你的访问码。确认后会自动继续刚才的操作。</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <input
            type="password"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="输入访问码"
            aria-label="访问码"
            autoFocus
          />
          <button type="submit" className="btn-primary">
            确认
          </button>
        </form>
        {error && <p className="gate-error">{error}</p>}
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState("brand");
  const [brandHome, setBrandHome] = useState(true);
  const [potentialHome, setPotentialHome] = useState(true);
  const [needAccess, setNeedAccess] = useState(false);
  const [gateError, setGateError] = useState("");
  const [accessInput, setAccessInput] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [recentBrands, setRecentBrands] = useState(loadRecentBrands);
  const [brandInput, setBrandInput] = useState("");
  const [brandResult, setBrandResult] = useState({ status: "idle" });
  const [potential, setPotential] = useState({ status: "idle" });
  const pendingRetry = useRef(null);
  const authAttempted = useRef(false);
  const brandReq = useRef(null);
  const potentialReq = useRef(null);

  const checkBrand = async (rawBrand) => {
    const brand = String(rawBrand ?? brandInput).trim().slice(0, 40);
    if (!brand || brandResult.status === "loading") return;
    setTab("brand");
    setBrandHome(false);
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
        setGateError(authAttempted.current ? "访问码不正确，请再试一次。" : "");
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
    setTab("potential");
    setPotentialHome(false);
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
        setGateError(authAttempted.current ? "访问码不正确，请再试一次。" : "");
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
    authAttempted.current = true;
    writeStorage(ACCESS_KEY, code);
    setAccessInput("");
    setGateError("");
    setNeedAccess(false);
    const retry = pendingRetry.current;
    pendingRetry.current = null;
    if (retry === "brand") checkBrand(brandResult.brand || brandInput);
    else if (retry === "potential") runPotential();
  };

  const goHome = () => {
    setTab("brand");
    setBrandHome(true);
  };

  const recentToShow = recentBrands.filter((brand) => !SUGGESTED_BRANDS.includes(brand));
  const isBrandEntry = tab === "brand" && (brandResult.status === "idle" || brandHome);
  const isPotentialEntry = tab === "potential" && (potential.status === "idle" || potentialHome);
  const atHome = isBrandEntry || isPotentialEntry;

  const modal = needAccess ? (
    <AccessModal
      value={accessInput}
      onChange={setAccessInput}
      onSubmit={submitAccess}
      error={gateError}
    />
  ) : null;

  if (atHome) {
    return (
      <>
        <div className="home">
          <header className="container hero-top">
            <button type="button" className="home-brand" onClick={() => setTab("brand")}>
              <img src="/logo.svg" alt="" />
              <span>赞助情报分析</span>
            </button>
            <span className="invite-pill">内部邀请试用</span>
          </header>

          <main className="container hero-main">
            <div className="hero-copy">
              <ModeTabs tab={tab} onChange={setTab} dark />

              {tab === "brand" ? (
                <>
                  <h1>
                    这个品牌，
                    <br />
                    <span className="hl">现在想不想花钱赞助？</span>
                  </h1>
                  <p className="hero-sub">输入品牌名，联网检索最近 90 天的公开动作，判断它的赞助意愿，给出切入角度和开场话术。</p>
                  <form
                    className="hero-search"
                    onSubmit={(event) => {
                      event.preventDefault();
                      checkBrand();
                    }}
                  >
                    <SearchIcon />
                    <input
                      value={brandInput}
                      onChange={(event) => setBrandInput(event.target.value)}
                      placeholder="输入品牌名，例如：瑞幸"
                      maxLength={40}
                      aria-label="品牌名"
                    />
                    <button type="submit" className="hero-cta" disabled={!brandInput.trim()}>
                      查赞助意愿
                    </button>
                  </form>
                  <div className="hero-tries">
                    <span className="tries-label">试试</span>
                    {SUGGESTED_BRANDS.map((brand) => (
                      <button key={brand} type="button" className="try-chip" onClick={() => checkBrand(brand)}>
                        {brand}
                      </button>
                    ))}
                    {recentToShow.length > 0 && (
                      <>
                        <span className="tries-label">最近</span>
                        {recentToShow.map((brand) => (
                          <button key={`recent-${brand}`} type="button" className="try-chip" onClick={() => checkBrand(brand)}>
                            {brand}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                  {brandResult.status === "done" && (
                    <button type="button" className="hero-recall" onClick={() => setBrandHome(false)}>
                      上次查询：{brandResult.brand} · 查看结果 →
                    </button>
                  )}
                </>
              ) : (
                <>
                  <h1>
                    最近哪些品牌，
                    <br />
                    <span className="hl">可能愿意掏钱赞助？</span>
                  </h1>
                  <p className="hero-sub">拉取数英、广告门、SocialBeta、梅花网最近的品牌动作，自动找出值得联系的潜在赞助品牌。</p>
                  <div className="hero-prompt">
                    <p>扫描四个营销媒体最近的品牌动作，分析潜在赞助品牌</p>
                    <button type="button" className="hero-cta" onClick={runPotential}>
                      开始扫描 →
                    </button>
                  </div>
                  <div className="hero-tries">
                    <span className="tries-label">数据源</span>
                    {DATA_SOURCES.map((source) => (
                      <span key={source} className="hero-source">
                        {source}
                      </span>
                    ))}
                    <span className="tries-label">约 30 秒 · 失败源如实标出</span>
                  </div>
                </>
              )}
            </div>

            <div className="hero-radar">
              <BrandRadar />
            </div>
          </main>

          <footer className="home-foot">事实来自营销媒体与公开检索 · 模型只做整理与判断，不补造事实 · 查不到不等于没有</footer>
        </div>
        {modal}
      </>
    );
  }

  const isBrandLoading = tab === "brand" && brandResult.status === "loading";
  const isBrandError = tab === "brand" && brandResult.status === "error";
  const isPotentialLoading = tab === "potential" && potential.status === "loading";
  const isPotentialError = tab === "potential" && potential.status === "error";

  return (
    <>
      <div className="workspace">
        <header className="wb-header">
          <div className="wb-header-top">
            <div className="container wb-header-top-inner">
              <button type="button" className="wb-brand" onClick={goHome} title="返回首页">
                <img src="/logo.svg" alt="" />
                <span>赞助情报分析</span>
              </button>
              <ModeTabs tab={tab} onChange={setTab} />
              <button type="button" className="wb-home" onClick={goHome}>
                ← 返回首页
              </button>
            </div>
          </div>
          <div className="container wb-header-bottom">
            {tab === "brand" ? (
              <form
                className="wb-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  checkBrand();
                }}
              >
                <SearchIcon />
                <input
                  value={brandInput}
                  onChange={(event) => setBrandInput(event.target.value)}
                  placeholder="输入品牌名，例如：瑞幸"
                  maxLength={40}
                  aria-label="品牌名"
                />
                <button type="submit" className="btn-primary btn-sm" disabled={!brandInput.trim() || isBrandLoading}>
                  {isBrandLoading ? "查询中…" : "查赞助意愿"}
                </button>
              </form>
            ) : (
              <div className="wb-source-bar">
                <span>数据源：{DATA_SOURCES.join(" · ")}</span>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={runPotential}
                  disabled={isPotentialLoading}
                >
                  {isPotentialLoading ? "扫描中…" : "重新扫描"}
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="container wb-main">
          {tab === "brand" && (
            <>
              {isBrandLoading && (
                <>
                  <div className="loading-note">
                    <span className="spinner" aria-hidden="true" />
                    正在查「{brandResult.brand}」：检索媒体条目，联网搜索近 90 天动作，再判断赞助意愿。约 10–25 秒。
                    <button type="button" className="btn-text" onClick={cancelBrand}>
                      取消
                    </button>
                  </div>
                  <BrandSkeleton />
                </>
              )}
              {isBrandError && (
                <ErrorState
                  message={brandResult.error}
                  onRetry={() => checkBrand(brandResult.brand || brandInput)}
                  retryLabel="重新查询"
                />
              )}
              {tab === "brand" && brandResult.status === "done" && (
                <BrandResult data={brandResult.data} onCopy={copyText} copiedKey={copiedKey} />
              )}
            </>
          )}

          {tab === "potential" && (
            <>
              {isPotentialLoading && (
                <>
                  <div className="loading-note">
                    <span className="spinner" aria-hidden="true" />
                    正在抓取四个营销媒体的最近动作、整理品牌、分析潜在赞助品牌。约 30 秒。
                    <button type="button" className="btn-text" onClick={cancelPotential}>
                      取消
                    </button>
                  </div>
                  <PotentialSkeleton />
                </>
              )}
              {isPotentialError && (
                <ErrorState message={potential.error} onRetry={runPotential} retryLabel="重新扫描" />
              )}
              {tab === "potential" && potential.status === "done" && (
                <PotentialResult data={potential.data} onCheckBrand={checkBrand} />
              )}
            </>
          )}
        </main>

        <footer className="wb-foot">
          <div className="container">事实来自营销媒体与公开检索 · 模型只做整理与判断，不补造事实 · 查不到不等于没有</div>
        </footer>
      </div>
      {modal}
    </>
  );
}
