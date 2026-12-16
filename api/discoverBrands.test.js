import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTION_TYPES,
  brandReviewPrompt,
  discoverBrandActions,
  fetchSource,
  normalizeBrandReview,
  parseAdquanList,
  parseDigitalingList,
  parseMeihuaList,
  parseSocialBetaList,
  SOURCES,
} from "./discoverBrandsCore.js";

const digitaling = SOURCES.find((source) => source.key === "digitaling");
const meihua = SOURCES.find((source) => source.key === "meihua");
const NOW = new Date("2026-12-15T08:00:00");

const digitalingHtml = `
<ul id="art_list">
  <li class="clearfix page_1 con_111">
    <div class="f_l"><a href="https://www.digitaling.com/articles/111.html"><img src="x.jpg" alt="图"></a></div>
    <div class="f_l w_445">
      <h3 class="line_em"><a href="https://www.digitaling.com/articles/111.html" target="_blank">瑞幸新品广告出圈了</a></h3>
      <p>摘要</p>
      <label class="v_m">2026-12-14</label>
    </div>
  </li>
  <li class="clearfix page_1 con_222">
    <h3><a href="https://www.digitaling.com/articles/222.html" target="_blank">某品牌联名快闪活动记录</a></h3>
    <label class="v_m">2026-12-10</label>
  </li>
  <li><a href="https://www.digitaling.com/about">关于我们</a></li>
  <li class="clearfix page_1 con_111">
    <h3><a href="https://www.digitaling.com/articles/111.html">重复链接</a></h3>
    <label class="v_m">2026-12-01</label>
  </li>
</ul>`;

function meihuaHtmlFromLists(shots, latest = []) {
  const data = {
    props: {
      initialMobxState: {
        homeStore: {
          shotsData: { list: shots },
          latestCompositionList: latest,
        },
      },
    },
  };
  return `<script>__NEXT_DATA__ = ${JSON.stringify(data)};__NEXT_LOADED_PAGES__=[];</script>`;
}

test("parseDigitalingList extracts h3 titles, urls and label dates", () => {
  const items = parseDigitalingList(digitalingHtml, { now: NOW });
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "瑞幸新品广告出圈了");
  assert.equal(items[0].url, "https://www.digitaling.com/articles/111.html");
  assert.equal(items[0].publishedAt, "2026-12-14");
  assert.equal(items[1].title, "某品牌联名快闪活动记录");
  assert.equal(items[1].publishedAt, "2026-12-10");
});

test("parseSocialBetaList uses item date divs and falls back to day headers", () => {
  const html = `
    <div class="hdtitle mt40">今天&nbsp;<span>12月15日</span></div>
    <div class="list"><ul>
      <li><div class="con">
        <div class="tit"><a target="_blank" href="https://socialbeta.com/campaign/1">喜茶 × SKULLPANDA 慵懒过冬限定系列</a></div>
        <div class="date">3分钟前</div>
      </div></li>
      <li><div class="con">
        <div class="tit"><a target="_blank" href="https://socialbeta.com/campaign/2">宜家用一张拥抱海报送别旧一年</a></div>
      </div></li>
    </ul></div>
    <div class="hdtitle">昨天&nbsp;<span>12月14日</span></div>
    <div class="list"><ul>
      <li><div class="con">
        <div class="tit"><a target="_blank" href="https://socialbeta.com/campaign/3">某品牌官宣新代言人合作</a></div>
        <div class="date">昨天 17:15</div>
      </div></li>
    </ul></div>
    <div class="hdtitle">前天&nbsp;<span>12月13日</span></div>
    <div class="list"><ul>
      <li><div class="con">
        <div class="tit"><a target="_blank" href="https://socialbeta.com/campaign/4">某品牌联名快闪活动记录</a></div>
      </div></li>
    </ul></div>`;
  const items = parseSocialBetaList(html, { now: NOW });
  assert.equal(items.length, 4);
  assert.equal(items[0].url, "https://socialbeta.com/campaign/1");
  assert.equal(items[0].publishedAt, "2026-12-15");
  assert.equal(items[1].publishedAt, "2026-12-15");
  assert.equal(items[2].publishedAt, "2026-12-14");
  assert.equal(items[3].publishedAt, "2026-12-13");
});

test("parseAdquanList takes the clean article title and card date", () => {
  const html = `
    <div class="article_data">
      <div class="article_1">
        <a href="https://www.adquan.com/article/366359" target="_blank">
          <img class="article_1_img" src="x.webp" alt="">
          <div class="article_1_fu"><p>副标题</p><p>2026/12/14</p></div>
        </a>
        <a class="article_2_href" href="https://www.adquan.com/article/366359" target="_blank">
          <p class="article_2_p">不自嗨，用审美服务品牌</p>
        </a>
        <div class="article_2"></div>
      </div>
      <div class="article_1">
        <a href="https://www.adquan.com/article/366313" target="_blank">
          <div class="article_1_fu"><p></p><p>2026/12/11</p></div>
        </a>
        <a class="article_2_href" href="https://www.adquan.com/article/366313" target="_blank">
          <p class="article_2_p">会玩，瑞幸把沈阳保洁大叔拍出了霸总范儿</p>
        </a>
      </div>
    </div>`;
  const items = parseAdquanList(html, { now: NOW });
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "不自嗨，用审美服务品牌");
  assert.equal(items[0].publishedAt, "2026-12-14");
  assert.equal(items[1].title, "会玩，瑞幸把沈阳保洁大叔拍出了霸总范儿");
  assert.equal(items[1].publishedAt, "2026-12-11");
});

test("parseMeihuaList reads dated shots from NEXT_DATA and dedupes by url", () => {
  const html = meihuaHtmlFromLists(
    [
      { compositionId: 7107950607942656, title: "华为 MateBook x 杨幂：小折电脑，包好用的", gmtPublishStr: "2026-12-11" },
      { compositionId: 7126224781673472, title: "淘宝双12：这世上有多少扇窗", gmtPublish: Date.UTC(2026, 11, 10, 12) },
    ],
    [{ compositionId: 7107950607942656, title: "重复条目", gmtPublishStr: "2026-12-12" }]
  );
  const items = parseMeihuaList(html, { now: NOW });
  assert.equal(items.length, 2);
  assert.equal(items[0].url, "https://www.meihua.info/shots/7107950607942656");
  assert.equal(items[0].publishedAt, "2026-12-11");
  assert.equal(items[1].publishedAt, "2026-12-10");
});

test("parseMeihuaList returns empty when NEXT_DATA is missing or malformed", () => {
  assert.equal(parseMeihuaList("<html><body>blocked</body></html>", { now: NOW }).length, 0);
  assert.equal(parseMeihuaList("<script>__NEXT_DATA__ = {broken};__NEXT_LOADED_PAGES__=[];</script>", { now: NOW }).length, 0);
});

function fakeFetch(html, status = 200) {
  return async () => ({ ok: status >= 200 && status < 300, status, text: async () => html });
}

test("fetchSource marks HTTP 200 with zero parsed items as not ok", async () => {
  const result = await fetchSource(digitaling, {
    fetchImpl: fakeFetch("<html><body>blocked</body></html>"),
    now: NOW,
  });
  assert.equal(result.status.ok, false);
  assert.equal(result.status.itemCount, 0);
  assert.match(result.status.error, /解析到 0 条/);
});

test("fetchSource marks network error as not ok", async () => {
  const result = await fetchSource(digitaling, {
    fetchImpl: async () => {
      throw new Error("boom");
    },
    now: NOW,
  });
  assert.equal(result.status.ok, false);
  assert.match(result.status.error, /boom/);
});

test("fetchSource returns ok with item count when items parse", async () => {
  const result = await fetchSource(digitaling, { fetchImpl: fakeFetch(digitalingHtml), now: NOW });
  assert.equal(result.status.ok, true);
  assert.equal(result.status.itemCount, 2);
  assert.equal(result.items.length, 2);
});

test("discoverBrandActions flags degraded when every source fails", async () => {
  const result = await discoverBrandActions({
    sources: [digitaling, meihua],
    fetchImpl: async () => {
      throw new Error("down");
    },
    now: NOW,
  });
  assert.equal(result.degraded, true);
  assert.equal(result.items.length, 0);
  assert.equal(result.sourceStatus.every((status) => status.ok === false), true);
});

test("discoverBrandActions merges items, sorts by date and assigns string ids", async () => {
  const meihuaHtml = meihuaHtmlFromLists([
    { compositionId: 456, title: "某新品首发活动现场记录", gmtPublishStr: "2026-12-15" },
  ]);
  const fetchImpl = async (url) => {
    const html = url.includes("digitaling") ? digitalingHtml : meihuaHtml;
    return { ok: true, status: 200, text: async () => html };
  };
  const result = await discoverBrandActions({ sources: [digitaling, meihua], fetchImpl, now: NOW });
  assert.equal(result.degraded, false);
  assert.equal(result.items.length, 3);
  assert.equal(result.items[0].publishedAt, "2026-12-15");
  assert.equal(result.items[0].sourceName, "梅花网");
  assert.equal(result.items[0].id, "1");
  assert.equal(result.items[1].id, "2");
  assert.equal(result.items[0].brand, null);
  assert.equal(result.items[0].actionType, null);
});

test("normalizeBrandReview applies valid entries and ignores unknown ids", () => {
  const items = [
    { id: "1", title: "a", brand: null, actionType: null },
    { id: "2", title: "b", brand: null, actionType: null },
  ];
  const value = {
    items: [
      { id: "1", brand: "瑞幸", actionType: "代言" },
      { id: "2", brand: "某品牌", actionType: "乱写" },
      { id: "9", brand: "不存在", actionType: "其他" },
    ],
  };
  const out = normalizeBrandReview(value, items);
  assert.equal(out.length, 2);
  assert.equal(out[0].brand, "瑞幸");
  assert.equal(out[0].actionType, "代言");
  assert.equal(out[1].actionType, "其他");
  assert.equal(items[0].brand, null);
});

test("brandReviewPrompt includes at most 30 titles and the whitelist", () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i + 1), title: `标题${i + 1}` }));
  const prompt = brandReviewPrompt(items);
  assert.match(prompt, /标题30/);
  assert.doesNotMatch(prompt, /标题31/);
  for (const type of ACTION_TYPES) assert.match(prompt, new RegExp(type));
});
