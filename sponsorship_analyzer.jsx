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

function ScoreMeter({ score, tone }) {
  const value = Math.max(1, Math.min(10, Number(score) || 1));
  return (
    <div className={`score-meter fill-${tone}`} role="img" aria-label={`赞助意愿 ${value} / 10`}>
      {Array.from({ length: 10 }, (_, index) => (
        <span key={index} className={index < value ? "score-seg score-seg-on" : "score-seg"} />
      ))}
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
    <div className="result">
      <section className="result-head">
        <div className="result-head-top">
          <div>
            <span className="eyebrow">赞助意愿</span>
            <h2>{result.brand}</h2>
          </div>
          <span className="asof">数据时点：{formatUtc8(data.checkedAt)}</span>
        </div>
        <div className="score-row">
          <span className="score-num">{result.desireScore}</span>
          <span className="score-max">/10</span>
          <span className={`level-badge ${tone}`}>{result.desireLevel}意愿</span>
          <p className="score-label">{result.scoreLabel}</p>
        </div>
        <ScoreMeter score={result.desireScore} tone={tone} />
      </section>

      <section className="block">
        <h3>近期动作与信号</h3>
        <SignalList signals={result.signals} />
      </section>

      <section className="block">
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

      <section className="block">
        <h3>切入角度</h3>
        <p className="approach-text">{result.approach}</p>
      </section>

      {result.outreach && (
        <section className="block">
          <h3>开场话术</h3>
          <div className="outreach-list">
            {OUTREACH_ITEMS.filter(([key]) => result.outreach[key]).map(([key, label]) => (
              <div className="outreach-row" key={key}>
                <div className="outreach-head">
                  <h4>{label}</h4>
                  <button
                    type="button"
                    className="btn-text"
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

      <section className="block">
        <div className="sources-grid">
          <div>
            <h3>取证来源</h3>
            <SourceStatusList sourceStatus={data.sourceStatus} webSearch={data.webSearch} />
            <p className="side-note">证据只来自公开检索；查不到不等于没有。</p>
          </div>
          <div>
            <h3>媒体条目</h3>
            <EvidenceList items={data.evidence} />
          </div>
        </div>
      </section>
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
        <button type="button" className="btn-text" onClick={() => onCheckBrand(item.brand)}>
          查它的赞助意愿 →
        </button>
      </div>
    </article>
  );
}

export default function App() {
  const [tab, setTab] = useState("brand");
  const [brandHome, setBrandHome] = useState(true);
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
  const recentToShow = recentBrands.filter((brand) => !SUGGESTED_BRANDS.includes(brand));
  const atBrandHome = tab === "brand" && (brandHome || brandResult.status === "idle");
  const goHome = () => {
    setTab("brand");
    setBrandHome(true);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand" onClick={goHome} title="返回首页">
            <img src="/logo.svg" alt="" />
            <span>赞助情报分析</span>
          </button>
          <span className="topbar-note">内部邀请试用</span>
        </div>
      </header>

      <main className="main">
        <nav className="mode-bar" role="tablist" aria-label="两条线">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "brand"}
            className={`mode-tab${tab === "brand" ? " is-active" : ""}`}
            onClick={() => setTab("brand")}
          >
            查品牌
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "potential"}
            className={`mode-tab${tab === "potential" ? " is-active" : ""}`}
            onClick={() => setTab("potential")}
          >
            找潜在品牌
          </button>
          {!atBrandHome && (
            <button type="button" className="btn-text home-link" onClick={goHome}>
              ← 返回首页
            </button>
          )}
        </nav>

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
            <button type="button" className="btn-secondary" onClick={submitAccess}>
              确认
            </button>
          </div>
        )}

        {tab === "brand" && (brandResult.status === "idle" || brandHome) && (
          <section className="hero">
            <h1>查一查，这个品牌想不想赞助</h1>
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
              <button type="submit" className="btn-cta" disabled={!brandInput.trim()}>
                查赞助意愿
              </button>
            </form>
            <div className="try-row">
              <span>试试</span>
              {SUGGESTED_BRANDS.map((brand) => (
                <button key={brand} type="button" className="btn-text" onClick={() => checkBrand(brand)}>
                  {brand}
                </button>
              ))}
              {recentToShow.length > 0 && (
                <>
                  <span className="try-sep">·</span>
                  <span>最近查过</span>
                  {recentToShow.map((brand) => (
                    <button key={`recent-${brand}`} type="button" className="btn-text" onClick={() => checkBrand(brand)}>
                      {brand}
                    </button>
                  ))}
                </>
              )}
            </div>
          </section>
        )}

        {tab === "brand" && brandResult.status === "done" && brandHome && (
          <section className="last-result">
            <p>
              上次查询：{brandResult.brand}
              <button type="button" className="btn-text" onClick={() => setBrandHome(false)}>
                查看结果 →
              </button>
            </p>
          </section>
        )}

        {tab === "brand" && brandResult.status !== "idle" && !brandHome && (
          <>
            <form
              className="search search-compact"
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
              <button
                type="submit"
                className="btn-cta"
                disabled={!brandInput.trim() || brandResult.status === "loading"}
              >
                {brandResult.status === "loading" ? "查询中…" : "查赞助意愿"}
              </button>
            </form>

            {brandResult.status === "loading" && (
              <section className="status">
                <div className="progress" aria-hidden="true">
                  <span />
                </div>
                <p>正在查「{brandResult.brand}」：检索媒体条目，联网搜索近 90 天动作，再判断赞助意愿。约 10–25 秒。</p>
                <button type="button" className="btn-text" onClick={cancelBrand}>
                  取消
                </button>
              </section>
            )}

            {brandResult.status === "error" && (
              <section className="status">
                <p className="error-line">{brandResult.error}</p>
                <div className="status-actions">
                  <button
                    type="button"
                    className="btn-cta"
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

        {tab === "potential" && potential.status === "idle" && (
          <section className="hero">
            <h1>找一找，最近谁愿意掏钱赞助</h1>
            <div className="prompt-box">
              <p>扫描数英、广告门、SocialBeta、梅花网最近的品牌动作，自动找出值得联系的潜在赞助品牌。</p>
              <button type="button" className="btn-cta" onClick={runPotential}>
                扫描潜在品牌
              </button>
            </div>
            <p className="hint-line">约 30 秒 · 失败来源会如实标出 · 非品牌方标暂缓</p>
          </section>
        )}

        {tab === "potential" && potential.status !== "idle" && (
          <>
            <div className="prompt-box prompt-compact">
              <p>数英 · 广告门 · SocialBeta · 梅花网</p>
              <button
                type="button"
                className="btn-cta btn-sm"
                onClick={runPotential}
                disabled={potential.status === "loading"}
              >
                {potential.status === "loading" ? "扫描中…" : potential.status === "done" ? "重新扫描" : "扫描潜在品牌"}
              </button>
            </div>

            {potential.status === "loading" && (
              <section className="status">
                <div className="progress" aria-hidden="true">
                  <span />
                </div>
                <p>正在抓取四个营销媒体的最近动作、整理品牌、分析潜在赞助品牌。约 30 秒。</p>
                <button type="button" className="btn-text" onClick={cancelPotential}>
                  取消
                </button>
              </section>
            )}

            {potential.status === "error" && (
              <section className="status">
                <p className="error-line">{potential.error}</p>
                <div className="status-actions">
                  <button type="button" className="btn-cta" onClick={runPotential}>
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

                <div className="result-summary">
                  <p>
                    共扫描 {potential.data.itemCount} 条 · 识别 {potential.data.brandCount} 个品牌 · 筛出 {mainResults.length} 个潜在品牌
                    {pausedResults.length > 0 ? ` · ${pausedResults.length} 个暂缓` : ""}
                  </p>
                  <span className="asof">扫描时点：{formatUtc8(potential.data.generatedAt)}</span>
                </div>
                <div className="source-row">
                  <SourceStatusList sourceStatus={potential.data.sourceStatus} />
                </div>
                <TierBar results={potentialResults} />

                {mainResults.length === 0 && <p className="empty-line">这次没有筛出优先联系或观察的品牌。</p>}

                {mainResults.length > 0 && (
                  <div className="brand-list">
                    {mainResults.map((item) => (
                      <PotentialBrandCard key={item.brand} item={item} onCheckBrand={checkBrand} />
                    ))}
                  </div>
                )}

                {pausedResults.length > 0 && (
                  <details className="more-group">
                    <summary>另有 {pausedResults.length} 个暂缓（非品牌方或信号不足）</summary>
                    <div className="brand-list">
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
          事实来自营销媒体与公开检索；模型只做整理与判断，不补造事实。查不到不等于没有。
        </footer>
      </main>
    </div>
  );
}
