import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("C:/Users/Admin/AppData/Roaming/npm/node_modules/");
const { chromium } = require("playwright");

const DIST = "C:/Users/Admin/Documents/Sponsorship Analyzer/dist";
const OUT = process.env.SA_SHOT_OUT || "C:/Users/Admin/AppData/Local/Temp/sa-shots";
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split("?")[0]);
  if (urlPath === "/") urlPath = "/index.html";
  const filePath = path.resolve(path.join(DIST, urlPath));
  const distResolved = path.resolve(DIST);
  if (filePath !== distResolved + "/index.html" && !filePath.startsWith(distResolved + path.sep)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end("not found: " + urlPath);
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = "http://127.0.0.1:" + server.address().port;

const brandPayload = {
  checkedAt: new Date().toISOString(),
  brand: "瑞幸",
  result: {
    brand: "瑞幸",
    desireScore: 8,
    desireLevel: "高",
    evidenceLevel: "充足",
    scoreLabel: "联名与门店扩张同时在跑，营销预算处在释放期",
    signals: [
      { type: "联名", content: "与热门动画 IP 推出限定杯套与周边，上线三天门店断货", date: "2026-12-09", source: "SocialBeta", url: "https://socialbeta.com/campaign/1", verified: true },
      { type: "代言", content: "官宣新一位品牌代言人，同步投放地铁与写字楼广告", date: "2026-12-05", source: "数英", url: "https://www.digitaling.com/projects/2", verified: true },
      { type: "门店", content: "第 20000 家门店在杭州开业，主打快取与主题店", date: "2026-11-28", source: "联网搜索", url: "", verified: false },
      { type: "出海", content: "新加坡门店数量翻倍，海外市场继续加码", date: "2026-11-20", source: "联网搜索", url: "", verified: false },
      { type: "campaign", content: "冬季限定系列上线，配套社交媒体抽奖活动", date: "2026-11-12", source: "SocialBeta", url: "https://socialbeta.com/campaign/5", verified: true },
    ],
    brandStrategy: "用高频联名维持年轻化声量，同时靠快取门店密度压低履约成本；冬季主推限定饮品与周边。",
    targetAudience: "一二线城市 20–35 岁白领与学生，价格敏感但对联名周边敏感。",
    timing: "联名热度还在上升期，冬季限定刚铺开，未来 4–6 周是接触窗口。",
    approach: "以联名 IP 的延续内容切入，提议把线下快闪和门店主题店结合；先给一份内容排期方案，不直接谈赞助位。",
    redFlags: "联名节奏密集，预算可能已被 IP 方占满；需要确认是否还有独立预算。",
    outreach: {
      wechat: "你好，我们最近在做一个城市青年主题的线下活动，咖啡是天然的场景，想问下瑞幸这边有没有兴趣聊一下联名之外的线下合作形式。",
      emailSubject: "关于瑞幸冬季限定与线下场景合作的一个想法",
      emailBody: "瑞幸品牌部你好：\n\n我们正在筹备一场面向城市青年的线下活动，周期覆盖明年 1 月。想提一个不占用联名预算的合作形式：门店主题陈列 + 活动现场取餐券。\n\n如果方向可行，我可以先发一页方案。",
      referral: "我认识瑞幸品牌部的一位朋友，可以帮你把方案直接递过去。",
    },
  },
  evidence: [
    { title: "瑞幸 × 动画 IP 联名上线三天断货，杯套成社交货币", url: "https://socialbeta.com/campaign/1", sourceName: "SocialBeta", publishedAt: "2026-12-09" },
    { title: "瑞幸官宣新代言人，地铁广告同步铺开", url: "https://www.digitaling.com/projects/2", sourceName: "数英", publishedAt: "2026-12-05" },
    { title: "瑞幸冬季限定系列上市，社交媒体抽奖同步开启", url: "https://socialbeta.com/campaign/5", sourceName: "SocialBeta", publishedAt: "2026-11-12" },
    { title: "从 1 到 20000：瑞幸门店模型拆解", url: "https://www.digitaling.com/projects/4", sourceName: "数英", publishedAt: "2026-11-02" },
  ],
  sourceStatus: [
    { key: "socialbeta", name: "SocialBeta", ok: true, itemCount: 6 },
    { key: "digitaling", name: "数英", ok: true, itemCount: 4 },
  ],
  degraded: false,
  webSearch: { requested: true, evaluateDays: 90, freshnessDays: 180 },
};

const potentialPayload = {
  generatedAt: new Date().toISOString(),
  sourceStatus: [
    { key: "digitaling", name: "数英", ok: true, itemCount: 34 },
    { key: "adquan", name: "广告门", ok: true, itemCount: 28 },
    { key: "socialbeta", name: "SocialBeta", ok: true, itemCount: 19 },
    { key: "meihua", name: "梅花网", ok: false, itemCount: 0, error: "抓取超时" },
  ],
  degraded: false,
  reviewSource: "model",
  analysisSource: "model",
  itemCount: 81,
  brandCount: 26,
  results: [
    {
      brand: "蕉下",
      category: "户外防晒",
      tier: "优先联系",
      whyNow: "城市户外营销加码，刚做完一轮地铁广告，线下场景合作意愿强。",
      angle: "以城市户外活动为载体，把防晒产品做成入场标配。",
      evidence: [
        { idx: 1, url: "https://www.digitaling.com/projects/11", title: "蕉下城市户外季启动，地铁广告覆盖 12 城", sourceName: "数英", publishedAt: "2026-12-13" },
        { idx: 2, url: "https://www.adquan.com/article/12", title: "蕉下联名露营品牌推出冬季防晒新品", sourceName: "广告门", publishedAt: "2026-12-11" },
      ],
      evidenceIds: [1, 2],
    },
    {
      brand: "霸王茶姬",
      category: "新茶饮",
      tier: "优先联系",
      whyNow: "海外门店扩张提速，体育与音乐场景赞助记录活跃。",
      angle: "绑定音乐节人流，用取餐券做现场转化。",
      evidence: [
        { idx: 3, url: "https://socialbeta.com/campaign/13", title: "霸王茶姬海外门店破 200 家，东南亚扩张提速", sourceName: "SocialBeta", publishedAt: "2026-12-14" },
      ],
      evidenceIds: [3],
    },
    {
      brand: "追觅",
      category: "智能家电",
      tier: "观察",
      whyNow: "新品发布密集，但近期未见线下场景类合作。",
      angle: "先从产品试用装入手，测试线下转化。",
      evidence: [
        { idx: 4, url: "https://www.digitaling.com/projects/14", title: "追觅发布新一代洗地机，主打家庭清洁场景", sourceName: "数英", publishedAt: "2026-12-10" },
      ],
      evidenceIds: [4],
    },
    {
      brand: "蕉内",
      category: "内衣家居",
      tier: "观察",
      whyNow: "冬季新品上市，营销动作偏线上。",
      angle: "以内容共创切入，不提赞助位。",
      evidence: [
        { idx: 5, url: "https://www.adquan.com/article/15", title: "蕉内冬季发热系列上线，线上直播为主", sourceName: "广告门", publishedAt: "2026-12-08" },
      ],
      evidenceIds: [5],
    },
    {
      brand: "梅花网",
      category: "行业媒体",
      tier: "暂缓",
      whyNow: "非品牌方",
      angle: "",
      evidence: [],
      evidenceIds: [],
    },
  ],
};

const browser = await chromium.launch({ channel: "msedge" });
const errors = [];

async function openPage(ctx) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console.error: " + m.text());
  });
  await page.route("**/api/brand-intent", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(brandPayload) }),
  );
  await page.route("**/api/potential-brands", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(potentialPayload) });
  });
  return page;
}

async function shot(page, name, fullPage = true) {
  await page.screenshot({ path: path.join(OUT, name + ".png"), fullPage });
  console.log("shot:", name);
}

const WIDTHS = (process.env.SA_SHOT_WIDTHS || "1440,1024,804,390").split(",").map(Number);
const TAG = process.env.SA_SHOT_TAG || "cur";

for (const width of WIDTHS) {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 500 ? 844 : 900 },
    deviceScaleFactor: width < 500 ? 2 : 1,
    colorScheme: "dark",
  });
  const page = await openPage(ctx);
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await shot(page, `${TAG}-${width}-01-home`);

  await page.locator("input[aria-label='品牌名']").first().fill("瑞幸");
  await page.locator("button[type=submit]").first().click();
  await page.waitForSelector(".verdict", { timeout: 8000 });
  await page.waitForTimeout(900);
  await shot(page, `${TAG}-${width}-02-brand`);

  await page.locator(".topbar-home").click();
  await page.waitForTimeout(200);
  await page.locator(".home-secondary button").click();
  await page.waitForSelector(".scan-view", { timeout: 5000 });
  await page.waitForTimeout(400);
  await shot(page, `${TAG}-${width}-03-scan`, false);

  await page.waitForSelector(".lead-row", { timeout: 12000 });
  await page.waitForTimeout(900);
  await shot(page, `${TAG}-${width}-04-potential`);

  await ctx.close();
}

await browser.close();
server.close();
console.log("done; errors:", errors.length ? errors : "none");
