# 赞助线索工具 v1 设计

日期：2026-12-15
状态：已批准（用户 2026-12-15「执行」）
读者：IP 方（找赞助的人）的熟人私下分发测试版

## 0. 背景（实测事实，2026-12-15）

- 融资线索轴（轴 B）：唯一融资源 `https://36kr.com/feed` 返回反爬 HTML；HTTP 200、itemCount 0 却被判 ok=true。可达 RSS 源（创业邦 30 条、钛媒体 17 条、虎嗅 4 条）51 条中融资关键词 0 命中。轴 B 当前没有可用信号源。
- 单品牌分析 `api/analyze.js`：prompt 明写「信息不完整也要给判断」，让无联网模型输出融资 / 人事等时效事实，结构性编造。
- 线索评分：关键词词频叠加（意图词 ×7 上限 30、消费词 ×6 上限 25，基础分 25），阈值 35 无区分度，无校准回写。
- 无卖方输入：「赞助适配」没有标的。

## 1. 目标与验收

v1 一句话：IP 方填一次自己的项目档案，拿到一份带来源、可转发的品牌接触名单。

| 编号 | 判据 | 验证方式 |
|---|---|---|
| A1 | 空 / 异常输入不崩：缺档案、空品牌、超长输入、非法 JSON → 4xx + 分类错误码 | 单测 |
| A2 | 源全挂 → sourceStatus 全 ok=false 且带原因，degraded=true；界面显示「来源异常」，不显示「暂无机会」 | 单测 |
| A3 | 无访问码或错访问码 → 401 | 单测 |
| A4 | 每个「值得接触」至少引用一条已抓取证据；引用不存在的证据 → 降级「观察」 | 单测 |
| A5 | 品类排他命中 → 强制「排除」 | 单测 |
| A6 | 抓不到证据的品牌 → 「证据不足」，不进推荐档 | 单测 |
| A7 | `npm run build` 通过；`node --test api/` 全绿 | 命令 |
| A8 | 30 分钟陌生人实测 | 用户侧，不自动化 |

## 2. 范围

### 做（v1）
1. 项目档案（卖方输入，localStorage）
2. 候选来路：手动输入品牌 + 轴 A 营销媒体抓取
3. 判据层：五条判据、排他硬否决、三档（+ 证据不足档）、无总分
4. 事实与判断分离
5. 源健康真判据
6. 可转发输出（复制文本 + 导出单页 HTML）
7. 发布线闸门（超时、错误分类、访问码、输入上限、限流、图标瘦身）
8. 测试

### 不做（v2+ / 另一条线）
- 轴 B 融资线索：源已死；v1 删除旧实现（git 历史 b365d53 保留），v2 重做
- 品牌方侧（投后、自测宣发）：另一条线，卡 1
- 跟进状态机 / CRM / 多项目管理 / 账户系统
- 域名国内可达性：用户 2026-12-15 定，打不开的熟人不试探，作为筛选条件，不做处理

## 3. 数据与流程

浏览器 localStorage：
- `sponsorship-analyzer:profile` — 项目档案 JSON
- `sponsorship-analyzer:cooperated` — 已合作品牌名数组
- `sponsorship-analyzer:access-code` — 访问码

```
1) 档案 → 本地保存
2) 发现：POST /api/discover-brands → 抓 4 个营销媒体列表页 → 条目 + sourceStatus + 品牌整理
3) 评估：POST /api/assess {profile, candidates[]} → 五条判据 + 模型判断 + 证据引用校验
4) 输出：复制文本 / 导出单页 HTML
```

## 4. 项目档案

```json
{
  "name": "项目名",
  "type": "音乐节",
  "city": "成都",
  "schedule": "2026-06",
  "audience": "18-28 岁，女性约 60%，一二线为主",
  "scale": "现场 2 万人，线上曝光 5000 万",
  "rights": "舞台冠名、现场展位、社媒联名、票务权益",
  "exclusives": ["啤酒", "饮料"]
}
```

- `name` 必填，其余可空。空字段评估时标「档案未填」，不猜。
- `exclusives` 逗号分隔输入 → 数组（trim、去空）。
- 上限（前后端都截断）：name 60 字；type / city / schedule 各 40；audience / scale / rights 各 300；exclusives 每项 20、最多 10 项。

## 5. 轴 A：营销媒体品牌动作扫描

### 5.1 源

| key | name | url | 文章链接匹配 |
|---|---|---|---|
| digitaling | 数英 | https://www.digitaling.com/articles | `/articles/<数字>.html` |
| adquan | 广告门 | https://www.adquan.com/ | `/article/<数字>` |
| socialbeta | SocialBeta | https://socialbeta.com/ | `/campaign/<数字>` |
| meihua | 梅花网 | https://www.meihua.info/ | `/shots/<数字>` 与 `/article/<数字>` |

### 5.2 抓取与解析（`api/discoverBrandsCore.js`）

- 每源 GET，浏览器 UA，AbortController 8s 超时；`Promise.all` 并发，单源失败不影响其他源。
- 从 HTML 正则抽 `<a ... href="...">标题</a>`；标题去内层标签、解实体、trim。
- 只保留链接匹配该源模式的条目；按 URL 去重；每源最多 40 条。
- 日期：链接出现位置前后 ±400 字符窗口找 `YYYY-MM-DD` / `YYYY/MM/DD` / `YYYY年MM月DD日` / `MM月DD日`（缺年份用抓取年）；找不到为 `null`。
- 产出 `item = { id, title, url, sourceName, publishedAt|null, brand: null, actionType: null }`。

### 5.3 源健康（硬判据）

- `ok = HTTP 200 且解析条目数 > 0`。
- HTTP 200 但 0 条 → `ok:false, error:"解析到 0 条（页面结构变更或反爬）"`。
- 4 源全 fail → HTTP 200 + sourceStatus 全 false + `items: []` + `degraded: true`；界面显示「来源异常」，不显示「暂无机会」。

### 5.4 品牌整理（模型，一次批调用）

- 输入：前 30 条标题（带 id）。
- system：「只做整理，不补充标题之外的事实。」
- 输出严格 JSON：`{ "items": [ { "id": 1, "brand": "瑞幸", "actionType": "代言|新品|联名|campaign|出海|门店|其他" } ] }`
- 服务端校验：id 必须在本次条目内；brand 非空 ≤ 40 字；actionType 不在白名单则 "其他"。
- 模型失败或缺 key：items 原样返回（brand=null），`reviewSource:"none"`，整个请求不失败。

## 6. 评估与判据层（`api/assess.js` + `api/assessCore.js`）

### 6.1 请求

```json
{
  "profile": { },
  "candidates": [
    { "brand": "瑞幸", "evidence": [ { "title": "", "url": "", "sourceName": "", "publishedAt": "" } ] }
  ],
  "cooperated": ["百威"]
}
```

校验：profile.name 非空；candidates 1..8 个；brand 1..40 字；每个 candidate 的 evidence 0..6 条，每条含 title 与 url；越界截断或 400 `invalid_input`。

### 6.2 五条判据（每个候选的 criteria）

1. **audience（人群重合）**：高 / 中 / 低 + 一句理由
2. **scenario（场景适配）**：动作类型 × 权益包 → 高 / 中 / 低 + 理由
3. **timing（时点）**：证据日期距今 0–7 天 = 近期；8–14 天 = 偏旧；无日期 = 未知
4. **exclusivity（品类排他）**：brandCategory 命中 profile.exclusives → 硬否决
5. **cooperation（已合作）**：brand 命中 cooperated → 排除

### 6.3 四档

- `值得接触`：有证据、无排他、模型判适配
- `观察`：有证据但适配一般或时点偏旧
- `排除`：排他命中 / 已合作 / 明确不匹配
- `证据不足`：无证据（不调模型、不生成事实）

### 6.4 模型调用（一次批调用）

输入：profile 全量 + 候选 brand + evidence（编号 id）。
system：「只做匹配判断与话术。事实只能引用输入 evidence 的原文，不得补充输入之外的融资、人事、销量等事实。信息不足就说不足。」

输出 JSON：

```json
{
  "results": [
    {
      "brand": "",
      "tier": "值得接触|观察|排除",
      "brandCategory": "",
      "criteria": {
        "audience": { "level": "高|中|低", "reason": "" },
        "scenario": { "level": "高|中|低", "reason": "" },
        "timing": { "level": "近期|偏旧|未知", "reason": "" }
      },
      "reasons": ["<=3 条"],
      "evidenceIds": ["引用的 evidence id"],
      "outreach": { "wechat": "", "emailSubject": "", "emailBody": "", "referral": "" }
    }
  ]
}
```

### 6.5 服务端强制规则（normalize 之后）

- 证据编号：每个候选的 evidence 按输入顺序编号 `"1".."n"`（字符串），模型 evidenceIds 引用这些编号。
- evidence 为空 → tier = 证据不足，不调模型，outreach = null
- brandCategory 命中 profile.exclusives → tier = 排除，reason 说明。命中判据：忽略大小写，exclusive 词与 brandCategory 双向包含即命中（例：排他「啤酒」命中品类「啤酒饮料」）
- cooperation 判据由服务端算：brand 在 cooperated 数组内（trim 后完全相等，忽略大小写）→ tier = 排除
- 输出 criteria 含五项：audience / scenario / timing（模型给）+ exclusivity / cooperation（服务端算，形状 `{ "hit": true|false, "reason": "" }`）
- tier = 值得接触 但 evidenceIds 为空或不落在输入证据 → 降级 `观察`，reason「判断未引用证据，已降级」
- 事实面永远只从输入 evidence 数组渲染（模型不能带来新事实）
- 模型失败 / 超时 → 分类错误；前端保留证据列表，显示「模型不可用，暂只显示证据」

### 6.6 输出

```json
{
  "assessedAt": "",
  "results": [
    {
      "brand": "",
      "tier": "",
      "brandCategory": "",
      "criteria": {},
      "reasons": [],
      "evidence": [],
      "outreach": null
    }
  ]
}
```

## 7. 可转发输出

- 「复制文本」：纯文本报告，含档案摘要、按档分组的品牌、理由、证据（标题 + 来源 + 日期 + URL）、页脚。
- 「导出 HTML」：单页自包含 HTML（`<meta charset="utf-8">`），来源 `<a>` 可点，页脚写：
  - 数据时点：YYYY-MM-DD HH:mm（UTC+8）
  - 「本报告由 AI 辅助整理，经人工校验后交付。未获取 ≠ 不存在。」
- 不生成 PDF，不自动群发。

## 8. 发布线闸门

- **超时**：爬虫 8s / 源；模型 25s（AbortController）；前端 fetch 45s（AbortController）+ 取消按钮。
- **错误分类**（响应体 `error: { code, message }`）：`invalid_input` 400、`unauthorized` 401、`rate_limited` 429、`model_timeout` 504、`model_failed` 502、`missing_key` 500。前端每类给中文提示 + 自助下一步。
- **访问码**：环境变量 `ACCESS_CODE`。设置了就要求请求头 `x-access-code`，不符 → 401 `unauthorized`；未设置（本地开发）放行。前端遇 401 → 输入访问码 → 存 localStorage 后重试。
- **限流**：模块内存 Map，按 IP 20 次 / 分钟 → 429 `rate_limited`。
- **输入上限**：见 §4、§5.2（40 条/源）、§6.1（8 候选 / 6 证据）。
- **图标瘦身**：删 `@tabler/icons-webfont/dist/tabler-icons.min.css` 引入；新建 `src/icons.jsx`，只内联用到的图标 SVG（取 `node_modules/@tabler/icons/icons/outline/*.svg` 的 path）。

## 9. 文件变更

新：
- `api/guard.js`（访问码 + 限流 + 错误响应助手）
- `api/discover-brands.js`、`api/discoverBrandsCore.js`
- `api/assess.js`、`api/assessCore.js`
- `api/assess.test.js`、`api/discoverBrands.test.js`
- `src/icons.jsx`
- `docs/specs/2026-12-15-sponsor-lead-v1-design.md`

删：
- `api/analyze.js`、`api/analyze.test.js`、`api/discover-leads.js`、`api/leadDiscoveryCore.js`
- `LEAD_DISCOVERY.md`

改：
- `sponsorship_analyzer.jsx` — 重写为新流程 UI
- `src/main.jsx` — 去掉 webfont css 引入
- `package.json` — `"type": "module"`、`"test": "node --test api/"`
- `README.md` — 新项目地图、`ACCESS_CODE` 环境变量、验证清单
- `AGENTS.md` — 写本项目实情（发布线标准、验证契约）

## 10. UI 结构（v1）

- 顶部：logo + 标题；访问码门（401 时出现）。
- 左栏工作区：
  1. **项目档案**：字段见 §4；改动自动存 localStorage，显示「已保存」。
  2. **找品牌**：按钮「扫描品牌动作」→ 调 `/api/discover-brands` → 列表（品牌、动作类型、来源、日期、链接）+ 复选框；手动输入框（逗号分隔）加入手动品牌；按钮「评估所选」→ `/api/assess`。
  3. **来源状态**：每源 ok / 条数 / 失败原因。
  4. **结果**：按档分组卡片（品牌、档位、品类、五条判据、理由、证据可点、话术复制按钮）；「标记已合作」开关写入 cooperated。
  5. **输出**：复制文本、导出 HTML。
- 右栏摘要：当前档案名、已选候选数、评估状态。
- 样式沿用 `src/styles.css` 的 token 与现有组件风格。

## 11. 验收步骤

1. `node --test api/` 全绿（含 A1–A6 单测）。
2. `npm run build` 通过。
3. 本地 `npm run dev` 冒烟：档案保存 → 扫描 → 评估 → 导出。
4. 校验输出契约：导出 HTML 含来源链接、数据时点、AI 辅助口径。
