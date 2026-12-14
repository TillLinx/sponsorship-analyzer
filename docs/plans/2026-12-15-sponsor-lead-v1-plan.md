# Sponsor Lead v1 实施计划

> 对应 spec：`docs/specs/2026-12-15-sponsor-lead-v1-design.md`
> 执行方式：inline（主会话直接实现）。步骤用 `- [ ]` 跟踪。

**Goal:** IP 方填一次项目档案，扫营销媒体品牌动作，拿到带证据、可转发的品牌接触名单。

**Architecture:** 两个 Vercel serverless 端点（`/api/discover-brands`、`/api/assess`）加纯函数核心模块（可单测）；前端重写为「档案 → 扫描 → 评估 → 导出」四段；旧融资线索与单品牌分析代码删除。

**Tech Stack:** Node 24 ESM、React 19 + Vite 7、MiniMax OpenAI-compatible chat completions、`node:test`。

---

## Task 1: 仓库卫生（package.json）

**Files:** Modify `package.json`

- [ ] 加 `"type": "module"`，加 `"test": "node --test"`（实测 `node --test api/` 在 Windows 上失败，`node --test` 无参数可用）。
- [ ] 验证：`npm test` 跑现有 2 个测试通过（旧 analyze.test.js 此时还在，Task 7 会删）。

## Task 2: `api/model.js`（共享模型调用 + 超时 + 错误码）

**Files:** Create `api/model.js`、`api/model.test.js`

- [ ] 导出：`ModelError(code, message)`；`modelConfig()` 读 `MINIMAX_API_KEY` / `MINIMAX_BASE_URL` / `MINIMAX_MODEL`（默认 `https://api.minimaxi.com/v1`、`MiniMax-M3`）；`extractJson(text)` 去 think 标签与 code fence 后 JSON.parse，失败取首个 `{` 到末个 `}`，再失败抛 `ModelError("model_failed")`；`callModel({ messages, maxTokens, temperature, timeoutMs=25000, fetchImpl=fetch })`：
  - 无 key → 抛 `ModelError("missing_key")`
  - AbortController 超时 → `ModelError("model_timeout")`
  - `!response.ok` 或空 content → `ModelError("model_failed")`
  - 返回 `content` 字符串
- [ ] 测试（注入 fake fetchImpl，不真调网）：
  - 正常返回 content
  - HTTP 500 → code `model_failed`
  - AbortError → code `model_timeout`
  - 非 JSON 文本 → `extractJson` 抛 `model_failed`
  - `extractJson` 能剥 `<think>` 和 ```json 围栏
- [ ] 跑 `node --test api/model.test.js` 通过。

## Task 3: `api/guard.js`（访问码 + 限流 + 错误体）

**Files:** Create `api/guard.js`、`api/guard.test.js`

- [ ] 导出：
  - `errorBody(code, message)` → `{ error: { code, message } }`
  - `isAuthorized(req)`：`process.env.ACCESS_CODE` 为空 → true；否则比较 `req.headers["x-access-code"]`（数组取 [0]）=== ACCESS_CODE
  - `getClientIp(req)`：`x-forwarded-for` 第一段 → `x-real-ip` → `req.socket?.remoteAddress` → `"unknown"`
  - `takeRateLimit(ip, now)`：模块级 Map，60s 窗口内 20 次上限，返回 boolean
  - `resetRateLimits()`：清空 Map（测试用）
  - `applyGuards(req, res)`：未授权 → `res.status(401).json(errorBody("unauthorized","访问码无效"))` 返回 false；超限 → 429 `rate_limited` 返回 false；否则 true
- [ ] 测试：设/删 `process.env.ACCESS_CODE`（测试后恢复）；401 路径；21 次调用第 21 次 false（用 now 参数避免等时间）；不同 ip 互不影响。

## Task 4: `api/discoverBrandsCore.js`（抓取 + 解析 + 源健康）

**Files:** Create `api/discoverBrandsCore.js`、`api/discoverBrands.test.js`

- [ ] `SOURCES` 四源（见 spec §5.1），每源 `{ key, name, url, baseUrl, pattern }`：
  - digitaling: `https://www.digitaling.com/articles`，`/digitaling\.com\/articles\/\d+\.html/i`
  - adquan: `https://www.adquan.com/`，`/adquan\.com\/article\/\d+/i`
  - socialbeta: `https://socialbeta.com/`，`/socialbeta\.com\/campaign\/\d+/i`
  - meihua: `https://www.meihua.info/`，`/meihua\.info\/(?:shots|article)\/\d+/i`
- [ ] `parseListPage(html, source, { now })`：
  - 正则 `/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi`
  - 相对 URL → 补 `source.baseUrl`；只留 pattern 命中的
  - 标题去标签、解实体（`&amp; &lt; &gt; &quot; &#39; &#NN;`）、压空白；长度 < 4 丢弃
  - 按 URL 去重；上限 40
  - 日期：`match.index` 前后 ±400 字符窗口找 `20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}` → `YYYY-MM-DD`；找不到找 `\d{1,2}月\d{1,2}日`（补 `now.getFullYear()`）；都没有 → null
  - 返回 `[{ title, url, publishedAt }]`
- [ ] `fetchSource(source, { fetchImpl, now, timeoutMs })`：AbortController 8s；`ok = response.ok && items.length > 0`；200 但 0 条 → `ok:false, error:"解析到 0 条（页面结构变更或反爬）"`；异常 → `ok:false` + error（AbortError → "抓取超时"）；status 含 `key,name,url,ok,itemCount,elapsedMs,error?`
- [ ] `discoverBrandActions({ sources, fetchImpl, now, timeoutMs })`：并发 fetch 全部源 → 合并 items（附 `sourceKey, sourceName`）→ 统一编号 `id: "1".."n"`、`brand: null`、`actionType: null` → 返回 `{ generatedAt, sourceStatus, degraded: sourceStatus.every(s=>!s.ok), items }`
- [ ] `brandReviewPrompt(items)`：前 30 条 `{id,title}`；要求只做整理，不补事实；actionType 白名单 `代言|新品|联名|campaign|出海|门店|其他`；输出 `{"items":[{"id":"1","brand":"","actionType":""}]}`
- [ ] `normalizeBrandReview(value, items)`：id 不存在跳过；brand trim ≤40 空跳过；actionType 不在白名单 → "其他"；返回新数组（不就地改）
- [ ] 测试（fixture HTML 字符串，不真抓网）：
  - 数英样例 HTML：图片 `<a>` 无文字被跳过，标题 `<a>` 命中，URL 去重
  - 梅花网相对 URL 解析成绝对 URL
  - 日期窗口：附近有 `2026-12-14` → publishedAt=该值；无日期 → null
  - 200 + 空 HTML（0 条）→ status.ok=false 且 error 含「解析到 0 条」
  - fetch 抛错 → ok=false
  - 全源 fail → degraded=true
  - normalizeBrandReview：非法 actionType → 其他；不存在 id 跳过

## Task 5: `api/discover-brands.js`（端点）

**Files:** Create `api/discover-brands.js`

- [ ] 只允许 POST（否则 405 + `errorBody("invalid_input")` 或简单 405 json）
- [ ] `applyGuards(req, res)` 不过直接 return
- [ ] `discoverBrandActions()` → 若有 items 且有 key：`callModel`（maxTokens 2200, temperature 0.1, system「你只返回可解析 JSON，不返回 markdown。只做整理，不补充标题之外的事实。」）→ `normalizeBrandReview(extractJson(content), items)`；`reviewSource="model"`；失败 → `reviewSource` 为 `"timeout"`/`"error"`，items 原样
- [ ] 返回 200 `{ generatedAt, sourceStatus, degraded, reviewSource, items }`

## Task 6: `api/assessCore.js`（判据 + 归一化 + 强制规则）

**Files:** Create `api/assessCore.js`、`api/assess.test.js`

- [ ] 常量上限：name 60 / short 40 / long 300 / exclusiveItem 20 / maxExclusives 10 / brand 40 / maxCandidates 8 / maxEvidence 6
- [ ] `normalizeProfile(input)`：trim + 截断；`exclusives` 接受数组或逗号/顿号分隔字符串 → 数组（每项 ≤20，≤10 项）
- [ ] `validateAssessRequest(body)`：返回 `{ profile, candidates, cooperated }` 或 `{ error }`：
  - profile.name 空 → error
  - candidates 非数组或空 → error；>8 → error
  - 每个 candidate brand trim ≤40 非空；evidence 数组截到 6，逐条保留有 title 与 url 的，编号 `idx: "1".."n"`（过滤后编号）
  - cooperated：字符串数组 trim 去空 ≤200
- [ ] `timingLevel(evidence, now)`：取 evidence 里可解析的最晚 publishedAt；0–7 天=近期，8–14 天=偏旧，>14 天=偏旧，无日期=未知
- [ ] `matchesExclusive(category, exclusives)`：忽略大小写双向包含，返回命中的词或 null
- [ ] `isCooperated(brand, cooperated)`：trim 忽略大小写完全相等
- [ ] `assessPrompt({ profile, candidates })`：带 profile、候选 brand + evidence（id/title/sourceName/publishedAt/url）；硬规则 5 条（事实只引用 evidence、理由对应 evidence id、档位三选一、证据不足给观察、只输出 JSON）+ 输出 JSON 形状（results[]：brand, tier, brandCategory, criteria{audience,scenario,timing}, reasons, evidenceIds, outreach{wechat,emailSubject,emailBody,referral}）
- [ ] `normalizeAssessResults(value, { profile, candidates, cooperated, now })`：
  - 模型结果按 brand 小写索引
  - **无 evidence 的候选**：tier `证据不足`，reasons `["未抓到该品牌的近期公开动作证据，不做匹配判断。"]`，outreach null，不依赖模型
  - 有 evidence：取模型条目（缺省观察）；criteria.audience/scenario `{level∈高|中|低, reason≤200}`；criteria.timing `{level: timingLevel(...), reason≤200}`；brandCategory ≤40；reasons ≤3 条 ≤200；evidenceIds 过滤到合法编号；outreach 归一（wechat 220 / emailSubject 40 / emailBody 360 / referral 220，全空 → null）
  - 强制：`matchesExclusive(brandCategory, profile.exclusives)` 命中 → `criteria.exclusivity={hit:true,reason:...}`，tier=`排除`；否则 `{hit:false,reason:""}`
  - 强制：`isCooperated` 命中 → `criteria.cooperation={hit:true,reason:"已标记为已合作"}`，tier=`排除`；否则 `{hit:false,reason:""}`
  - 强制：tier=`值得接触` 且 evidenceIds 为空 → tier=`观察`，reasons 追加「判断未引用证据，已降级」
  - evidence 字段回显输入 evidence（title/url/sourceName/publishedAt）
  - 按档排序：值得接触 → 观察 → 排除 → 证据不足
- [ ] 测试：
  1. `validateAssessRequest` 缺 name / 空候选 / 9 个候选 → error
  2. 9 字超长 brand 被截到 40；evidence 编号过滤后连续
  3. `timingLevel`：今天→近期；10 天前→偏旧；null→未知
  4. `matchesExclusive("啤酒饮料", ["啤酒"])` 命中；`"美妆"` 不命中
  5. 正常模型输出 → tier 值得接触，criteria 五条齐全，evidence 回显
  6. 值得接触但 evidenceIds 空 → 降级观察 且 reasons 含「已降级」
  7. brandCategory 命中排他 → 强制排除
  8. cooperated 命中 → 强制排除
  9. 无 evidence 候选 → 证据不足，不接受模型结果

## Task 7: `api/assess.js`（端点）

**Files:** Create `api/assess.js`

- [ ] POST only；`applyGuards`
- [ ] body JSON parse 失败 → 400 `invalid_input`
- [ ] `validateAssessRequest` error → 400 `invalid_input`
- [ ] `withEvidence` 为空 → 跳过模型（不要求 key），直接 `normalizeAssessResults(null, ...)`
- [ ] 有 evidence 但无 key → 500 `missing_key`
- [ ] `callModel`（maxTokens 3000, temperature 0.2）→ `extractJson`；`ModelError` → 504 (`model_timeout`) 或 502 (`model_failed`)
- [ ] 返回 200 `{ assessedAt, results }`

## Task 8: 删除旧实现 + 文档

**Files:** Delete `api/analyze.js`、`api/analyze.test.js`、`api/discover-leads.js`、`api/leadDiscoveryCore.js`、`LEAD_DISCOVERY.md`；Modify `README.md`、`AGENTS.md`

- [ ] `git rm` 上述 5 个文件
- [ ] README：项目地图（新 api 文件）、环境变量（`ACCESS_CODE` 可选；未设置则本地放行）、两个端点请求/响应说明、验证清单（`npm test`、`npm run build`）
- [ ] AGENTS.md：写本项目实情：分工与流程、硬不变量（事实只来自抓取、模型只做判断与话术、源健康=解析条数>0、错误分类、访问码）、验收命令、不做清单（轴 B 待 v2、域名不处理、品牌方侧另一条线）

## Task 9: 图标瘦身

**Files:** Modify `src/main.jsx`；Create `src/icons.jsx`

- [ ] `src/main.jsx` 删 `import "@tabler/icons-webfont/dist/tabler-icons.min.css";`
- [ ] 用一次性脚本从 `node_modules/@tabler/icons/icons/outline/<name>.svg` 抽 path 数据，生成 `src/icons.jsx`：`const ICONS = { name: <path .../> }`；导出 `Icon({ name, size=16, className, style })` 渲染 `<svg viewBox="0 0 24 24" width height fill="none" stroke="currentColor" strokeWidth="2" ...>{ICONS[name]}</svg>`
- [ ] 图标名清单 = 新 UI 实际用到的（约 15–20 个：search, sparkles, antenna, gauge, message-2, building-store, alert-triangle, bookmark, copy, check, download, refresh, trash, external-link, link, clock, mail, brand-wechat, user, clipboard-data, list-check 等，按实际用写）
- [ ] `npm run build` 验证产物不再包含 tabler 字体大文件（对比 dist/assets 里 woff/ttf 体积）

## Task 10: 重写 `sponsorship_analyzer.jsx`（新流程 UI）

**Files:** Modify `sponsorship_analyzer.jsx`

- [ ] localStorage keys：`sponsorship-analyzer:profile` / `:cooperated` / `:access-code`
- [ ] `apiPost(path, body)`：带 `x-access-code` 头；AbortController 45s 超时；解析错误体 `{error:{code,message}}`；code→中文提示与下一步映射；401 时置 needAccess
- [ ] 访问码门：401 时出现输入框，保存后重试
- [ ] 项目档案表单（8 字段，见 spec §4）：onChange 存 state + useEffect 写 localStorage，显示「已保存」
- [ ] 扫描：POST /api/discover-brands → items 列表（checkbox；brand 为 null 的条目不可选，显示原始标题链接）+ sourceStatus（异常源显示原因）+ degraded 时显示「来源异常」而非「暂无机会」
- [ ] 手动品牌输入（逗号分隔）→ 加入候选（evidence=[]）
- [ ] 评估：POST /api/assess {profile, candidates, cooperated}；候选 = 选中 items 按 brand 聚合（evidence 取该 brand 的 items，≤6）+ 手动品牌（evidence=[]）；loading 可取消
- [ ] 结果：按档分组卡片；每条：品牌、档位、品类、criteria 五项展示（含 exclusivity/cooperation）、理由、证据（来源+日期+可点链接）、话术（仅 outreach 非 null 时，带复制按钮）；「标记已合作」写入 cooperated
- [ ] 输出：「复制文本」「导出 HTML」；HTML 自包含，来源可点，页脚数据时点（UTC+8）+「本报告由 AI 辅助整理，经人工校验后交付。未获取 ≠ 不存在。」
- [ ] 删除旧组件（品牌检索结果卡、lead popover、favorites）
- [ ] 样式：沿用 `src/styles.css` token；组件级 `<style>` 重写

## Task 11: 最终验收

- [ ] `npm test` 全绿（model / guard / discoverBrands / assess）
- [ ] `npm run build` 通过；dist 无大字体
- [ ] `node --check` 全部 api 文件
- [ ] dev 冒烟：启动 `npm run dev`，看首页渲染按访问码/无访问码两种路径（若无法自动化浏览器，明说边界）
- [ ] 提交：按任务小步 commit（身份用历史作者 `TillLinx <TillLinx@users.noreply.github.com>`）；不 push（未获授权）
