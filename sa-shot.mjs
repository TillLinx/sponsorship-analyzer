import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const DIST = "C:/Users/Admin/Documents/Sponsorship Analyzer/dist";
const OUT = "C:/Users/Admin/AppData/Local/Temp/sa-shots";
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
    console.log("reject", req.url, "->", filePath);
    res.writeHead(403); return res.end("forbidden");
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end("not found: " + filePath); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const BASE = "http://127.0.0.1:" + port;
console.log("server:", BASE);

const analyzePayload = {
  result: {
    score: 8,
    scoreLabel: "国货美妆 D2C 头部，预算窗口打开",
    signals: [
      { type: "融资", content: "2024 Q3 完成 C 轮 1.5 亿美元，投后估值 25 亿美元" },
      { type: "品牌", content: "官宣品牌升级「中国美妆」，海外扩张提速" },
      { type: "产品", content: "推出「四季」香水系列，进入高端香氛赛道" },
      { type: "人事", content: "新任 CMO 来自欧莱雅，数字营销背景" },
      { type: "品牌", content: "抖音自播月 GMV 破 2 亿，内容投放持续" },
      { type: "产品", content: "线下旗舰店上海开业，对标高端美妆专柜" },
    ],
    brandStrategy: "从纯线上 D2C 转向「线上 + 高端线下 + 海外」三线扩张，重点讲品牌故事与人群升级。",
    targetAudience: "一二线 22-35 岁女性，新中产，可支配收入高，对国货高端化与文化认同感强。",
    timing: "Q3 融资到账 + 香水新品 + 旗舰店开业三条事件叠加，营销预算集中释放，6-8 周内窗口最佳。",
    approach: "以「品牌升级」为切入口，主推高端美妆 x 潮流内容合作（IP 联名 / 时尚博主 / 线下快闪）；首次接触避免直接谈赞助位，先给一份「内容矩阵方案」建立话语权。",
    redFlags: "香水新品类尚未验证 ROI，预算分配可能更偏品宣而非赞助置换。",
  },
};

const leadsPayload = {
  generatedAt: new Date().toISOString(),
  lookbackDays: 3,
  summary: "近 3 天监测到 12 条品牌融资信号，综合评分后筛出 3 个高契合度赞助机会。",
  leads: [
    { company: "Aesop 伊索", score: 9, sponsorshipFit: "高端美妆内容共建，匹配调性", fundingUse: "中国大陆旗舰店扩张（北京/上海）+ 香水实验室", recommendedApproach: "以「城市叙事」为切入口，提议共创线下气味展览" },
    { company: "蕉下", score: 8, sponsorshipFit: "户外防晒品类，IP 植入预算充足", fundingUse: "城市户外营销 + 防晒品类延伸（帽/伞/防晒衣）", recommendedApproach: "建议户外音乐节联合冠名，绑定防晒场景" },
    { company: "霸王茶姬", score: 7, sponsorshipFit: "新茶饮头部，体育/音乐赞助活跃", fundingUse: "海外门店扩张（东南亚）+ 品牌升级", recommendedApproach: "以海外华人圈层为抓手，提案城市快闪活动" },
  ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 360, height: 640 },
  deviceScaleFactor: 2,
  colorScheme: "dark",
  isMobile: true,
  hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
});

await ctx.route("**/api/analyze", (route) => {
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(analyzePayload) });
});
let leadsMode = "ok";
await ctx.route("**/api/discover-leads", (route) => {
  const body = leadsMode === "empty"
    ? { ...leadsPayload, leads: [], summary: "近 3 天未筛出高契合度的赞助机会。" }
    : leadsPayload;
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
});

const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console.error: " + m.text()); });

async function shot(name) {
  await page.screenshot({ path: path.join(OUT, name + ".png"), fullPage: false });
  console.log("shot:", name);
}

await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForSelector(".main-empty", { timeout: 5000 });
await shot("01-empty");

await page.locator("input[type=text]").fill("完美日记");
await page.locator("button[type=submit]").click();
await page.waitForSelector(".main-result", { timeout: 5000 });
await page.waitForTimeout(200);
await shot("02-result");

await page.locator(".result-topbar .icon-button").nth(1).click();
await page.waitForTimeout(150);
await shot("03-result-favorited");

leadsMode = "ok";
await page.locator(".app-header .icon-button").first().click();
await page.waitForSelector(".lead-card", { timeout: 5000 });
await page.waitForTimeout(200);
await shot("04-lead-loaded");

leadsMode = "empty";
await page.locator(".sheet-header .icon-button").first().click();
await page.waitForTimeout(200);
await page.locator(".app-header .icon-button").first().click();
await page.waitForSelector(".sheet-empty", { timeout: 5000 });
await page.waitForTimeout(150);
await shot("05-lead-empty");
await page.locator(".sheet-header .icon-button").first().click();
await page.waitForTimeout(200);

await page.locator(".app-header .icon-button").nth(1).click();
await page.waitForSelector(".favorites-list, .favorites-sheet, .sheet", { timeout: 5000 });
await page.waitForTimeout(200);
await shot("06-favorites");
await page.locator(".sheet-header .icon-button").first().click();
await page.waitForTimeout(200);

const desktopCtx = await browser.newContext({
  viewport: { width: 1024, height: 768 },
  deviceScaleFactor: 2,
  colorScheme: "dark",
});
await desktopCtx.route("**/api/**", (route) => {
  if (route.request().url().includes("/api/analyze")) {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(analyzePayload) });
  }
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(leadsPayload) });
});
const dpage = await desktopCtx.newPage();
await dpage.goto(BASE, { waitUntil: "networkidle" });
await dpage.waitForSelector(".main-empty", { timeout: 5000 });
await shot("07-desktop-empty");
await dpage.locator("input[type=text]").fill("完美日记");
await dpage.locator("button[type=submit]").click();
await dpage.waitForSelector(".main-result", { timeout: 5000 });
await dpage.waitForTimeout(200);
await shot("08-desktop-result");

await browser.close();
server.close();
console.log("done; errors:", errors.length ? errors : "none");
