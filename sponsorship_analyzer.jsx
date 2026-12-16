import { useEffect, useRef, useState } from "react";

const ACCESS_KEY = "sponsorship-analyzer:access-code";
const RECENT_KEY = "sponsorship-analyzer:recent-brands";
const OUTCOME_KEY = "sponsorship-analyzer:outcomes";
const PWA_HINT_KEY = "sponsorship-analyzer:pwa-hint";
const SUGGESTED_BRANDS = ["瑞幸", "霸王茶姬", "喜茶", "蕉下"];
const DATA_SOURCES = ["数英", "广告门", "SocialBeta", "梅花网"];

const OUTCOME_OPTIONS = [
  ["contacted", "已联系"],
  ["replied", "已回复"],
  ["sponsored", "已合作"],
  ["passed", "暂不联系"],
];
const OUTCOME_LABELS = Object.fromEntries(OUTCOME_OPTIONS);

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
  model_timeout: "查询超时，请稍后重试。",
  model_failed: "查询失败，请稍后重试。",
  missing_key: "服务配置不完整，请联系提供者。",
  network: "网络异常，请检查网络后重试。",
  timeout: "请求超时，请重试。",
};

const LEVEL_TONE = { 高: "tone-ok", 中: "tone-warn", 低: "tone-mut" };
const POTENTIAL_TONE = { 优先联系: "tone-ok", 观察: "tone-warn", 暂缓: "tone-mut" };
const REVIEW_SOURCE_HINT = {
  partial: "部分内容未能整理，候选名单可能不完整。",
  error: "分析服务暂不可用，候选名单可能不完整。",
  timeout: "分析超时，候选名单可能不完整。",
  none: "分析未执行，候选名单可能不完整。",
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

function loadOutcomes() {
  const raw = readStorage(OUTCOME_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

function isStandaloneMode() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    window.navigator.standalone === true
  );
}

function pwaAddHintText() {
  const ua = window.navigator.userAgent || "";
  const isIOS =
    /iphone|ipad|ipod/i.test(ua) ||
    (/macintosh/i.test(ua) && (window.navigator.maxTouchPoints || 0) > 1);
  if (isIOS) return "添加到主屏幕：点底部「分享」，选「添加到主屏幕」";
  return "添加到主屏幕：点浏览器菜单，选「添加到主屏幕」";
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
    <svg className="search-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M20 20l-4.2-4.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function ArrowRightIcon({ size = 14 }) {
  return (
    <svg className="ui-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function ArrowLeftIcon({ size = 14 }) {
  return (
    <svg className="ui-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}

function ArrowUpRightIcon({ size = 12 }) {
  return (
    <svg className="ui-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17 17 7M9 7h8v8" />
    </svg>
  );
}

function ChevronRightIcon({ size = 12 }) {
  return (
    <svg className="ui-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function CloseIcon({ size = 14 }) {
  return (
    <svg className="ui-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function ScoreScale({ value, tone }) {
  return (
    <div className="scale">
      <div className="scale-track" aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => (
          <span
            key={index}
            className={index < value ? `scale-seg is-on ${tone}` : "scale-seg"}
            style={{ animationDelay: `${index * 30}ms` }}
          />
        ))}
      </div>
      <div className="scale-bands" aria-hidden="true">
        <span className="band-low">低 1–3</span>
        <span className="band-mid">中 4–6</span>
        <span className="band-high">高 7–10</span>
      </div>
    </div>
  );
}

function Verdict({ result, checkedAt, tone }) {
  const insufficient = result.desireLevel === "不足";
  const numeric = Number(result.desireScore);
  const hasScore = !insufficient && Number.isFinite(numeric);
  const value = hasScore ? Math.max(1, Math.min(10, Math.round(numeric))) : 0;
  return (
    <section className="verdict">
      <div className="verdict-top">
        <span className="eyebrow">赞助意向</span>
        <span className="meta-time">查询时间：{formatUtc8(checkedAt)}</span>
      </div>
      <div className="verdict-main">
        <div className="verdict-text">
          <h2>{result.brand}</h2>
          <p>{result.scoreLabel}</p>
        </div>
        <div className="verdict-score">
          <p className="score" role="img" aria-label={hasScore ? `赞助意向 ${value} / 10` : "证据不足，未评分"}>
            <span className={hasScore ? `score-value ${tone}` : "score-value"}>{hasScore ? value : "—"}</span>
            <span className="score-unit">{hasScore ? "/ 10" : "未出分"}</span>
          </p>
          <div className="verdict-tags">
            <span className={`tier-pill ${tone}`}>{insufficient ? "证据不足" : `${result.desireLevel}意向`}</span>
            <span className="evidence-chip">证据{result.evidenceLevel || "未评估"}</span>
          </div>
          {hasScore && <ScoreScale value={value} tone={tone} />}
        </div>
      </div>
      <p className="verdict-note">按近 90 天公开营销动作打分；证据不足时不出分。</p>
    </section>
  );
}

function SourceStatusList({ sourceStatus, webSearch = null }) {
  const list = Array.isArray(sourceStatus) ? sourceStatus : [];
  const search = webSearch && typeof webSearch === "object" ? webSearch : null;
  return (
    <ul className="source-status">
      {list.map((source) => (
        <li key={source.key}>
          <span className={`dot ${source.ok ? "dot-ok" : "dot-bad"}`} aria-hidden="true" />
          <span>{source.name}</span>
          <span className="meta">{source.ok ? `${source.itemCount} 条` : source.error || "不可用"}</span>
        </li>
      ))}
      {search?.requested && (
        <li>
          <span className="dot dot-neutral" aria-hidden="true" />
          <span>联网搜索</span>
          <span className="meta">已请求 · 近 {search.evaluateDays || 90} 天</span>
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
        <li className="signal-row" key={index}>
          <div className="signal-head">
            <span className="signal-date">{signal.date || "日期未知"}</span>
            <span className="signal-type">{signal.type}</span>
          </div>
          <div className="signal-body">
            <p className="signal-content">{signal.content}</p>
            <p className="signal-meta">
              {signal.source && <span>{signal.source}</span>}
              <span className={signal.verified ? "verify is-ok" : "verify"}>{signal.verified ? "已核验" : "未核验"}</span>
              {signal.url && (
                <a href={safeHref(signal.url)} target="_blank" rel="noreferrer">
                  来源
                  <ArrowUpRightIcon />
                </a>
              )}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function FactsList({ result }) {
  const rows = [
    ["当前营销重点", result.brandStrategy],
    ["目标人群", result.targetAudience],
    ["接触时机", result.timing],
    ["风险提示", result.redFlags],
  ];
  return (
    <dl className="facts">
      {rows.map(([label, text]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function CopyableText({ text, onCopy }) {
  const handleKeyDown = (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onCopy(text);
  };
  return (
    <p
      className="copyable"
      role="button"
      tabIndex={0}
      title="点击复制"
      onClick={() => onCopy(text)}
      onKeyDown={handleKeyDown}
    >
      {text}
    </p>
  );
}

function EvidenceList({ items }) {
  if (!items || items.length === 0) {
    return <p className="rail-note">没有检索到相关条目。</p>;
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

function BrandResult({ data, outcome, onOutcome, onCopy }) {
  const result = data.result;
  const tone = LEVEL_TONE[result.desireLevel] || "tone-mut";
  return (
    <>
      {data.degraded && (
        <div className="banner banner-danger">
          检索来源全部不可用：本次判断只依赖联网搜索。
        </div>
      )}
      <div className="brand-layout">
        <div className="main-col">
          <Verdict result={result} checkedAt={data.checkedAt} tone={tone} />

          <section className="block">
            <h3 className="block-title">近期营销动作</h3>
            <SignalList signals={result.signals} />
          </section>

          <section className="block">
            <h3 className="block-title">判断依据</h3>
            <FactsList result={result} />
          </section>

          {result.approach && (
            <section className="block">
              <div className="approach">
                <div className="approach-head">
                  <h3 className="block-title">切入角度</h3>
                </div>
                <CopyableText text={result.approach} onCopy={onCopy} />
              </div>
            </section>
          )}

          {result.outreach && (
            <section className="block">
              <div className="block-head">
                <h3 className="block-title">开场话术</h3>
              </div>
              <div className="outreach-list">
                {OUTREACH_ITEMS.filter(([key]) => result.outreach[key]).map(([key, label]) => (
                  <div className="outreach-row" key={key}>
                    <div className="outreach-head">
                      <h4>{label}</h4>
                    </div>
                    <CopyableText text={result.outreach[key]} onCopy={onCopy} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="rail">
          <section className="rail-block">
            <h3 className="rail-title">信息来源</h3>
            <SourceStatusList sourceStatus={data.sourceStatus} webSearch={data.webSearch} />
            <h4 className="rail-subtitle">
              媒体条目
              <span>{Array.isArray(data.evidence) ? data.evidence.length : 0}</span>
            </h4>
            <EvidenceList items={data.evidence} />
          </section>

          <section className="rail-block">
            <h3 className="rail-title">跟进记录</h3>
            <p className="rail-note rail-note-top">保存在本机浏览器。</p>
            <div className="outcome-grid">
              {OUTCOME_OPTIONS.map(([key, label]) => {
                const active = outcome?.status === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    className={`outcome-btn ${active ? "is-active" : ""}`}
                    onClick={() => onOutcome(active ? "" : key)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {outcome?.status && (
              <p className="rail-note">
                已记录：{OUTCOME_LABELS[outcome.status] || outcome.status} · {formatUtc8(outcome.at)}
                {outcome.score ? ` · 当时评分 ${outcome.score}` : ""}
              </p>
            )}
          </section>
        </aside>
      </div>
    </>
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

function PotentialBrandRow({ item, onCheckBrand, outcome = null, index = 0 }) {
  const tone = POTENTIAL_TONE[item.tier] || "tone-mut";
  const why = item.whyFit || item.whyNow;
  return (
    <article className={`lead-row ${tone}`} style={{ animationDelay: `${Math.min(index, 6) * 30}ms` }}>
      <div className="lead-head">
        <div className="lead-id">
          <h3>{item.brand}</h3>
          {item.category && <span className="lead-cat">{item.category}</span>}
        </div>
        <div className="lead-tags">
          {outcome?.status && (
            <span className="outcome-chip">已记录 · {OUTCOME_LABELS[outcome.status] || outcome.status}</span>
          )}
          <span className={`tier-pill ${tone}`}>{item.tier}</span>
          <button type="button" className="btn-text lead-cta" onClick={() => onCheckBrand(item.brand)}>
            查看赞助意向
            <ArrowRightIcon size={13} />
          </button>
        </div>
      </div>
      {why && <p className="lead-why">{why}</p>}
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
    </article>
  );
}

function PotentialResult({ data, onCheckBrand, outcomes = {}, mode = "potential" }) {
  const isIp = mode === "ip";
  const results = data.results || [];
  const main = results.filter((item) => item.tier !== "暂缓");
  const paused = results.filter((item) => item.tier === "暂缓");
  const outcomeFor = (brand) => outcomes[String(brand || "").trim().toLowerCase()] || null;
  return (
    <div className="potential">
      {data.degraded && (
        <div className="banner banner-danger">来源异常：四个来源都没有解析到条目，请稍后重试。</div>
      )}
      {data.reviewSource !== "model" && (
        <div className="banner banner-info">{REVIEW_SOURCE_HINT[data.reviewSource] || "品牌整理没有完整执行。"}</div>
      )}
      {data.analysisSource !== "model" && (
        <div className="banner banner-info">分析暂时不可用，下面先列出候选品牌的近期动作。</div>
      )}

      <section className="summary">
        <div className="summary-stats">
          <div>
            <span className="stat-num">{data.itemCount}</span>
            <span className="stat-label">收录动态</span>
          </div>
          <div>
            <span className="stat-num">{data.brandCount}</span>
            <span className="stat-label">涉及品牌</span>
          </div>
          <div>
            <span className="stat-num">{main.length}</span>
            <span className="stat-label">{isIp ? "匹配品牌" : "候选品牌"}</span>
          </div>
        </div>
        <div className="summary-side">
          <TierBar results={results} />
          <span className="meta-time">{isIp ? "匹配时间" : "扫描时间"}：{formatUtc8(data.generatedAt)}</span>
        </div>
      </section>

      <div className="source-line">
        <span className="source-line-label">来源</span>
        <SourceStatusList sourceStatus={data.sourceStatus} />
      </div>

      {main.length === 0 && (
        <p className="empty-line empty-block">
          {isIp ? "这次没有匹配到值得联系的品牌。" : "这次没有筛出优先联系或观察的品牌。"}
        </p>
      )}

      {main.length > 0 && (
        <div className="lead-list">
          {main.map((item, index) => (
            <PotentialBrandRow
              key={item.brand}
              item={item}
              onCheckBrand={onCheckBrand}
              outcome={outcomeFor(item.brand)}
              index={index}
            />
          ))}
        </div>
      )}

      {paused.length > 0 && (
        <details className="paused-group">
          <summary>
            <ChevronRightIcon />
            {isIp ? `另有 ${paused.length} 个暂缓（不匹配或证据不足）` : `另有 ${paused.length} 个暂缓（非品牌方或无近期动作）`}
          </summary>
          <div className="lead-list">
            {paused.map((item, index) => (
              <PotentialBrandRow
                key={item.brand}
                item={item}
                onCheckBrand={onCheckBrand}
                outcome={outcomeFor(item.brand)}
                index={index}
              />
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
      <div className="main-col">
        <div className="sk-verdict">
          <div className="sk-lines">
            <div className="sk sk-line w30" />
            <div className="sk sk-line w50 sk-tall" />
            <div className="sk sk-line w70" />
          </div>
          <div className="sk-lines sk-right">
            <div className="sk sk-score" />
            <div className="sk sk-line w100" />
          </div>
        </div>
        <div className="block">
          <div className="sk-lines">
            <div className="sk sk-line w30" />
            <div className="sk sk-line w100" />
            <div className="sk sk-line w90" />
            <div className="sk sk-line w70" />
          </div>
        </div>
        <div className="block">
          <div className="sk-lines">
            <div className="sk sk-line w30" />
            <div className="sk sk-line w100" />
            <div className="sk sk-line w80" />
          </div>
        </div>
      </div>
      <div className="rail">
        <div className="sk-lines">
          <div className="sk sk-line w50" />
          <div className="sk sk-line w100" />
          <div className="sk sk-line w90" />
        </div>
        <div className="sk-lines">
          <div className="sk sk-line w50" />
          <div className="sk sk-line w100" />
          <div className="sk sk-line w80" />
        </div>
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry, retryLabel = "重新查询" }) {
  return (
    <section className="state-block">
      <h2>查询未完成</h2>
      <p>{message}</p>
      <button type="button" className="btn-primary" onClick={onRetry}>
        {retryLabel}
      </button>
    </section>
  );
}

function PwaHint({ onDismiss }) {
  return (
    <div className="pwa-hint" role="note">
      <span>{pwaAddHintText()}</span>
      <button type="button" className="pwa-hint-close" onClick={onDismiss} aria-label="关闭">
        <CloseIcon />
      </button>
    </div>
  );
}

function AccessModal({ value, onChange, onSubmit, error }) {
  return (
    <div className="gate-overlay">
      <div className="gate-modal" role="dialog" aria-modal="true" aria-labelledby="gate-title">
        <h2 id="gate-title">需要访问码</h2>
        <p>这是内部邀请试用，请输入邀请人提供的访问码。确认后自动继续刚才的操作。</p>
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
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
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

function PotentialScanning({
  onCancel,
  eyebrow = "品牌雷达",
  title = "正在扫描最新品牌动态",
  steps = ["抓取最新动态", "筛选候选品牌", "评估赞助意向"],
}) {
  return (
    <section className="scan-view">
      <div className="scan-progress" aria-hidden="true">
        <span />
      </div>
      <span className="eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      <ol className="scan-steps">
        {steps.map((step, index) => (
          <li key={step}>
            {step}
            {index < steps.length - 1 && <ArrowRightIcon size={12} />}
          </li>
        ))}
      </ol>
      <p className="scan-note">预计约 30 秒完成，可随时取消。</p>
      <div className="scan-sources">
        {DATA_SOURCES.map((source) => (
          <span key={source}>{source}</span>
        ))}
      </div>
      <button type="button" className="btn-secondary btn-sm" onClick={onCancel}>
        取消扫描
      </button>
    </section>
  );
}

export default function App() {
  const [view, setView] = useState("home");
  const [needAccess, setNeedAccess] = useState(false);
  const [gateError, setGateError] = useState("");
  const [accessInput, setAccessInput] = useState("");
  const [recentBrands, setRecentBrands] = useState(loadRecentBrands);
  const [outcomes, setOutcomes] = useState(loadOutcomes);
  const [brandInput, setBrandInput] = useState("");
  const [brandResult, setBrandResult] = useState({ status: "idle" });
  const [potential, setPotential] = useState({ status: "idle" });
  const [ipInput, setIpInput] = useState("");
  const [ipResult, setIpResult] = useState({ status: "idle" });
  const [copyNotice, setCopyNotice] = useState("");
  const [pwaHint, setPwaHint] = useState(
    () => !isStandaloneMode() && readStorage(PWA_HINT_KEY, false) !== true
  );
  const pendingRetry = useRef(null);
  const noticeTimer = useRef(null);
  const authAttempted = useRef(false);
  const brandReq = useRef(null);
  const potentialReq = useRef(null);
  const ipReq = useRef(null);
  const homeSearchRef = useRef(null);
  const brandSearchRef = useRef(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  useEffect(() => {
    if (pwaHint) writeStorage(PWA_HINT_KEY, true);
  }, [pwaHint]);

  const dismissPwaHint = () => setPwaHint(false);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || target?.isContentEditable) return;
      const input = view === "brand" ? brandSearchRef.current : view === "home" ? homeSearchRef.current : null;
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view]);

  const checkBrand = async (rawBrand) => {
    const brand = String(rawBrand ?? brandInput).trim().slice(0, 40);
    if (!brand || brandResult.status === "loading") return;
    setView("brand");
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
        if (request.timedOut()) setBrandResult({ status: "error", brand, error: ERROR_HINTS.timeout });
        else {
          setBrandResult({ status: "idle" });
          setView("home");
        }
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
    setView("potential");
    const request = createRequest(58000);
    potentialReq.current = request;
    setPotential({ status: "loading" });
    try {
      const data = await apiPost("/api/potential-brands", {}, request.signal);
      setPotential({ status: "done", data });
    } catch (error) {
      if (error.code === "cancelled") {
        if (request.timedOut()) setPotential({ status: "error", error: ERROR_HINTS.timeout });
        else {
          setPotential({ status: "idle" });
          setView("home");
        }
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

  const runIp = async () => {
    const ip = String(ipInput).trim().slice(0, 600);
    if (ip.length < 2 || ipResult.status === "loading") return;
    setView("ip");
    const request = createRequest(58000);
    ipReq.current = request;
    setIpResult({ status: "loading", ip });
    try {
      const data = await apiPost("/api/ip-brands", { ip }, request.signal);
      setIpResult({ status: "done", ip, data });
    } catch (error) {
      if (error.code === "cancelled") {
        if (request.timedOut()) setIpResult({ status: "error", ip, error: ERROR_HINTS.timeout });
        else {
          setIpResult({ status: "idle" });
          setView("home");
        }
      } else if (error.status === 401) {
        pendingRetry.current = "ip";
        setGateError(authAttempted.current ? "访问码不正确，请再试一次。" : "");
        setNeedAccess(true);
        setIpResult({ status: "error", ip, error: ERROR_HINTS.unauthorized });
      } else {
        setIpResult({ status: "error", ip, error: describeError(error) });
      }
    } finally {
      request.dispose();
      ipReq.current = null;
    }
  };

  const cancelIp = () => {
    if (ipReq.current) ipReq.current.abort();
  };

  const openIp = () => {
    const ip = String(ipInput).trim().slice(0, 600);
    if (ip.length < 2 || ipResult.status === "loading") return;
    if (ipResult.status === "done" && ipResult.ip === ip) {
      setView("ip");
      return;
    }
    runIp();
  };

  const copyInline = async (text) => {
    if (!text) return;
    if (window.getSelection?.().toString()) return;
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
      setCopyNotice("已复制");
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setCopyNotice(""), 1400);
    } catch {
      setCopyNotice("");
    }
  };

  const recordOutcome = (brand, status, result) => {    const name = String(brand || "").trim();
    const key = name.toLowerCase();
    if (!key) return;
    setOutcomes((current) => {
      const next = { ...current };
      if (!status) delete next[key];
      else {
        next[key] = {
          brand: name,
          status,
          at: new Date().toISOString(),
          score: result?.desireScore ?? null,
          level: result?.desireLevel || "",
        };
      }
      writeStorage(OUTCOME_KEY, next);
      return next;
    });
  };

  const submitAccess = () => {
    const code = accessInput.normalize("NFKC").replace(/\s+/g, "");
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
    else if (retry === "ip") runIp();
  };

  const goHome = () => setView("home");

  const openPotential = () => {
    if (potential.status === "done" || potential.status === "loading") {
      setView("potential");
      return;
    }
    runPotential();
  };

  const recentToShow = recentBrands.filter((brand) => !SUGGESTED_BRANDS.includes(brand));
  const outcomeList = Object.values(outcomes || {});

  const modal = needAccess ? (
    <AccessModal
      value={accessInput}
      onChange={setAccessInput}
      onSubmit={submitAccess}
      error={gateError}
    />
  ) : null;

  if (view === "home") {
    return (
      <>
        <div className="shell">
          <header className="topbar">
            <div className="container topbar-inner">
              <button type="button" className="brand-button" onClick={goHome}>
                <img src="/logo-light.svg" alt="" />
                <span>赞助情报分析</span>
              </button>
              <span className="topbar-note">内部邀请试用</span>
            </div>
          </header>

          {pwaHint && <PwaHint onDismiss={dismissPwaHint} />}

          <main className="container home-main">
            <section className="home-query">
              <span className="eyebrow">品牌赞助意向查询</span>
              <h1>
                输入品牌名，
                <br />
                <span className="h1-line">查它的赞助意向。</span>
              </h1>
              <p className="home-sub">基于近 90 天公开营销动作，给出赞助意向评分、切入角度和开场话术。</p>
              <form
                className="hero-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  checkBrand();
                }}
              >
                <SearchIcon />
                <input
                  ref={homeSearchRef}
                  value={brandInput}
                  onChange={(event) => setBrandInput(event.target.value)}
                  placeholder="输入品牌名，如：瑞幸"
                  maxLength={40}
                  aria-label="品牌名"
                />
                <kbd className="search-kbd" aria-hidden="true">/</kbd>
                <button type="submit" className="btn-primary hero-cta" disabled={!brandInput.trim()}>
                  查询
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
                    <span className="tries-label tries-gap">最近</span>
                    {recentToShow.map((brand) => (
                      <button key={`recent-${brand}`} type="button" className="try-chip" onClick={() => checkBrand(brand)}>
                        {brand}
                      </button>
                    ))}
                  </>
                )}
              </div>
              {brandResult.status === "done" && (
                <button type="button" className="hero-recall" onClick={() => setView("brand")}>
                  上次查询：{brandResult.brand} · 查看结果
                  <ArrowRightIcon size={13} />
                </button>
              )}

              {outcomeList.length > 0 && (
                <div className="hero-outcomes">
                  <span className="outcome-label">跟进记录</span>
                  {OUTCOME_OPTIONS.map(([key, label]) => {
                    const count = outcomeList.filter((item) => item.status === key).length;
                    if (!count) return null;
                    return (
                      <span key={key} className="hero-outcome">
                        {label} <b>{count}</b>
                      </span>
                    );
                  })}
                  <span className="outcome-total">共 {outcomeList.length} 家</span>
                </div>
              )}

              <div className="home-secondary">
                <div className="secondary-copy">
                  <span className="secondary-label">品牌雷达</span>
                  <p>扫描数英、广告门、SocialBeta、梅花网的最新品牌动态，筛出值得联系的品牌并分档。</p>
                </div>
                <button type="button" className="btn-secondary" onClick={openPotential}>
                  {potential.status === "done" ? "查看上次扫描" : "开始扫描"}
                  <ArrowRightIcon />
                </button>
              </div>

              <form
                className="home-ip"
                onSubmit={(event) => {
                  event.preventDefault();
                  openIp();
                }}
              >
                <div className="secondary-copy">
                  <span className="secondary-label">IP 找品牌</span>
                  <p>写下你的 IP（类型、受众、时间、想找的合作形式），从近期有营销动作的品牌里挑出可能有意向的。</p>
                  <textarea
                    className="ip-input"
                    value={ipInput}
                    onChange={(event) => setIpInput(event.target.value)}
                    placeholder="例：9 月杭州城市青年骑行节，约 3000 人，18–30 岁，想找冠名和现场展位"
                    rows={2}
                    maxLength={600}
                    aria-label="IP 描述"
                  />
                </div>
                <button
                  type="submit"
                  className="btn-secondary ip-submit"
                  disabled={ipInput.trim().length < 2}
                >
                  {ipResult.status === "done" && ipResult.ip === ipInput.trim().slice(0, 600)
                    ? "查看上次匹配"
                    : "匹配品牌"}
                  <ArrowRightIcon />
                </button>
              </form>
            </section>

            <aside className="home-aside">
              <h2 className="aside-title">结果包含</h2>
              <dl className="aside-list">
                <div>
                  <dt>赞助意向</dt>
                  <dd>1–10 分，按近 90 天公开营销动作打分；证据不足时不出分</dd>
                </div>
                <div>
                  <dt>近期动作</dt>
                  <dd>具体动作、日期、来源与链接；站内与新闻条目已核验</dd>
                </div>
                <div>
                  <dt>判断依据</dt>
                  <dd>营销重点、目标人群、接触时机与风险</dd>
                </div>
                <div>
                  <dt>开场话术</dt>
                  <dd>切入角度，以及微信、邮件、转介绍话术</dd>
                </div>
              </dl>
              <h2 className="aside-title aside-title-gap">数据来源</h2>
              <ul className="aside-sources">
                <li>
                  <span>查品牌</span>
                  <b>SocialBeta · 数英 · Google 新闻 · 联网搜索</b>
                </li>
                <li>
                  <span>品牌雷达</span>
                  <b>数英 · 广告门 · SocialBeta · 梅花网</b>
                </li>
                <li>
                  <span>IP 找品牌</span>
                  <b>数英 · 广告门 · SocialBeta · 梅花网</b>
                </li>
              </ul>
            </aside>
          </main>
        </div>
        {modal}
      </>
    );
  }

  const isBrandLoading = view === "brand" && brandResult.status === "loading";
  const isBrandError = view === "brand" && brandResult.status === "error";
  const isPotentialLoading = view === "potential" && potential.status === "loading";
  const isPotentialError = view === "potential" && potential.status === "error";
  const isIpLoading = view === "ip" && ipResult.status === "loading";
  const isIpError = view === "ip" && ipResult.status === "error";

  return (
    <>
      <div className="shell">
        <header className="topbar">
          <div className="container topbar-inner">
            <button type="button" className="brand-button" onClick={goHome} title="返回首页">
              <img src="/logo-light.svg" alt="" />
              <span>赞助情报分析</span>
            </button>
            <span className="topbar-context">
              {view === "potential" ? "品牌雷达" : view === "ip" ? "IP 找品牌" : "查品牌"}
            </span>
            {view === "brand" ? (
              <form
                className="topbar-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  checkBrand();
                }}
              >
                <SearchIcon />
                <input
                  ref={brandSearchRef}
                  value={brandInput}
                  onChange={(event) => setBrandInput(event.target.value)}
                  placeholder="输入品牌名，如：瑞幸"
                  maxLength={40}
                  aria-label="品牌名"
                />
                <button type="submit" className="btn-primary btn-sm" disabled={!brandInput.trim() || isBrandLoading}>
                  {isBrandLoading ? "查询中…" : "查询"}
                </button>
              </form>
            ) : view === "potential" ? (
              <button
                type="button"
                className="btn-secondary btn-sm topbar-rescan"
                onClick={runPotential}
                disabled={isPotentialLoading}
              >
                {isPotentialLoading ? "扫描中…" : "重新扫描"}
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary btn-sm topbar-rescan"
                onClick={runIp}
                disabled={isIpLoading}
              >
                {isIpLoading ? "匹配中…" : "重新匹配"}
              </button>
            )}
            <button type="button" className="topbar-home" onClick={goHome}>
              <ArrowLeftIcon size={13} />
              返回首页
            </button>
          </div>
        </header>

        {pwaHint && <PwaHint onDismiss={dismissPwaHint} />}

        <main className="container wb-main">
          {view === "brand" && (
            <>
              {isBrandLoading && (
                <>
                  <div className="loading-note">
                    <span className="spinner" aria-hidden="true" />
                    正在查询「{brandResult.brand}」，约 10–25 秒。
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
              {brandResult.status === "done" && (
                <BrandResult
                  data={brandResult.data}
                  outcome={outcomes[String(brandResult.brand || "").trim().toLowerCase()]}
                  onOutcome={(status) => recordOutcome(brandResult.brand, status, brandResult.data.result)}
                  onCopy={copyInline}
                />
              )}
            </>
          )}

          {view === "potential" && (
            <>
              {isPotentialLoading && <PotentialScanning onCancel={cancelPotential} />}
              {isPotentialError && (
                <ErrorState message={potential.error} onRetry={runPotential} retryLabel="重新扫描" />
              )}
              {potential.status === "done" && (
                <PotentialResult
                  data={potential.data}
                  onCheckBrand={checkBrand}
                  outcomes={outcomes}
                />
              )}
            </>
          )}

          {view === "ip" && (
            <>
              {isIpLoading && (
                <PotentialScanning
                  onCancel={cancelIp}
                  eyebrow="IP 找品牌"
                  title="正在为这个 IP 匹配品牌"
                  steps={["抓取最新动态", "整理候选品牌", "评估匹配与意向"]}
                />
              )}
              {isIpError && (
                <ErrorState message={ipResult.error} onRetry={runIp} retryLabel="重新匹配" />
              )}
              {ipResult.status === "done" && (
                <PotentialResult data={ipResult.data} onCheckBrand={checkBrand} outcomes={outcomes} mode="ip" />
              )}
            </>
          )}
        </main>
      </div>
      {modal}
      {copyNotice && (
        <div className="copy-toast" role="status">
          {copyNotice}
        </div>
      )}
    </>
  );
}
