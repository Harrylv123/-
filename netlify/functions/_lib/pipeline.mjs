import { getStore } from "@netlify/blobs";

const RSS_SOURCES = [
  { name: "Google News 科技", poolHint: "AI & Tech", url: "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=zh-CN&gl=CN&ceid=CN:zh-Hans" },
  { name: "TechCrunch", poolHint: "AI & Tech", url: "https://techcrunch.com/feed/" },
  { name: "Hacker News", poolHint: "Productivity", url: "https://hnrss.org/frontpage" },
  { name: "Google News 商业", poolHint: "Business", url: "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=zh-CN&gl=CN&ceid=CN:zh-Hans" },
  { name: "Google News 综合", poolHint: "Society", url: "https://news.google.com/rss?hl=zh-CN&gl=CN&ceid=CN:zh-Hans" },
  { name: "BBC中文", poolHint: "Society", url: "https://feeds.bbci.co.uk/zhongwen/simp/rss.xml" },
  { name: "Google News 科学", poolHint: "Omni-Curiosity", url: "https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=zh-CN&gl=CN&ceid=CN:zh-Hans" },
  { name: "Google News 国际", poolHint: "Global", url: "https://news.google.com/rss/headlines/section/topic/WORLD?hl=zh-CN&gl=CN&ceid=CN:zh-Hans" },
  { name: "Google News 港台", poolHint: "Global", url: "https://news.google.com/rss?hl=zh-TW&gl=TW&ceid=TW:zh-Hant" }
];

const POOL_CONFIGS = [
  { key: "AI & Tech", desc: "AI 工具、大模型、芯片与前沿科技动态", needBet: true },
  { key: "Productivity", desc: "学习方法、科研规范、开发者工具与效率趋势", needBet: true },
  { key: "Business", desc: "商业观察、财报动向、产业竞争与消费趋势", needBet: true },
  { key: "Society", desc: "社会生活、公共政策、城市文化与全球热点", needBet: false },
  { key: "Omni-Curiosity", desc: "科学发现、自然医学、认知实验与跨学科观察", needBet: false }
];

function stripTags(str) {
  return String(str || "")
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parseRssItems(xml, sourceName, poolHint, limit = 6) {
  const items = [];
  const matches = xml.matchAll(/<item[\s\S]*?<\/item>|<entry[\s\S]*?<\/entry>/gi);
  for (const m of matches) {
    if (items.length >= limit) break;
    const block = m[0];
    const title = stripTags(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
    const desc = stripTags(block.match(/<(?:description|summary)[^>]*>([\s\S]*?)<\/(?:description|summary)>/i)?.[1]).slice(0, 140);
    const linkHref = block.match(/<link[^>]*href=["']([^"']+)["']/i)?.[1];
    const linkText = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1];
    const url = stripTags(linkHref || linkText || "");
    const pubDate = stripTags(block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i)?.[1]);
    if (title && url.startsWith("http")) {
      items.push({ source: sourceName, poolHint, title, desc, url, pubDate });
    }
  }
  return items;
}

async function fetchAllHeadlines() {
  const results = await Promise.allSettled(
    RSS_SOURCES.map(async (src) => {
      const res = await fetch(src.url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; TheBriefBot/2.0)",
          "Accept": "application/rss+xml, application/xml, text/xml"
        },
        signal: AbortSignal.timeout(4500)
      });
      if (!res.ok) return [];
      return parseRssItems(await res.text(), src.name, src.poolHint, 6);
    })
  );

  // Deduplicate by title prefix
  const seen = new Set();
  const collected = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const item of r.value) {
      const key = item.title.slice(0, 24).toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        collected.push(item);
      }
    }
  }
  return collected;
}

function getBeijingDateString() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function generatePoolItems(apiKey, poolCfg, allRawItems, issueDate) {
  // Give each pool its own dedicated non-overlapping candidates first to prevent cross-pool duplicates
  const poolIndex = POOL_CONFIGS.findIndex((c) => c.key === poolCfg.key);
  const matched = allRawItems.filter((x) => x.poolHint === poolCfg.key);
  const others = allRawItems.filter((x) => x.poolHint !== poolCfg.key && x.poolHint !== "Global");
  const sliceStart = (poolIndex * 3) % Math.max(1, others.length);
  const rotatedOthers = [...others.slice(sliceStart), ...others.slice(0, sliceStart)];
  const candidates = [...matched, ...rotatedOthers].slice(0, 10);

  const numberedMaterial = candidates
    .map((c, idx) => `[${idx + 1}] (${c.source}) 标题：${c.title} | 摘要：${c.desc || "无"} | URL：${c.url}`)
    .join("\n");

  const betRule = poolCfg.needBet
    ? `第1条必须填写 bet 对象 { "question": "针对该真实新闻未来1-3个月走势的二选一判断题", "optionA": "阵营A", "optionB": "阵营B" }，其余条目的 bet 为 null。`
    : `所有条目的 bet 字段必须为 null。`;

  const prompt = `你是《经纬参考 · THE BRIEF》主编。请严格从下方提供的【今日真实新闻素材】中挑选 3 条最具信息量与时效性的报道，归入「${poolCfg.key}（${poolCfg.desc}）」。
硬性规则：
1. 严禁编造或脱离素材自由发挥，每条必须对应下方某一条真实素材，并准确填写其编号 source_index（1-${candidates.length}）与原始 URL。
2. 剔除娱乐八卦、软文与情绪化标题党；如原素材为英文，请翻译并提炼为克制严谨的中文报纸风表达。
3. ${betRule}

严格输出合法 JSON：
{
  "items": [
    {
      "source_index": 1,
      "id": "${poolCfg.key.slice(0, 3).toLowerCase()}-${issueDate}-1",
      "pool": "${poolCfg.key}",
      "title": "忠实于原报道的克制中文标题",
      "source": "原始媒体/信源名",
      "url": "原素材的完整 https 链接",
      "confidence": "A级",
      "readMinutes": 1,
      "summary": "45-65字客观事实摘要（保留关键数字与机构名）",
      "fourQ": {
        "significance": "意味着什么（揭示该真实事件背后的产业/社会信号）",
        "takeaway": "能得到什么（1-2条可复用认知或信息差）",
        "actions": [{ "id": "唯一行动ID", "text": "具体可落地的微行动步骤" }],
        "leverage": "怎么利用这个信息（选题/学习/决策切入点）"
      },
      "counter": { "args": "反对派核心质疑或另一面视角", "risks": "潜在风险与代价" },
      "bet": null,
      "intel": {
        "crowdedness": "早期蓝海/中等/较高",
        "growth": "+180%",
        "questions": ["公众最关心的衍生疑问1", "衍生疑问2"],
        "infoGap": "主流媒体尚未深入的差异化角度",
        "hooks": ["3秒开场白钩子"]
      }
    }
  ]
}`;

  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      response_format: { type: "json_object" },
      temperature: 0.25,
      max_tokens: 4096,
      signal: AbortSignal.timeout(22000),
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: `【今日真实新闻素材】\n${numberedMaterial}` }
      ]
    })
  });

  if (!res.ok) throw new Error(`DeepSeek ${poolCfg.key} error: ${res.status}`);
  const data = await res.json();
  const parsed = JSON.parse(data?.choices?.[0]?.message?.content || "{}");
  const items = Array.isArray(parsed.items) ? parsed.items : [];

  // Enforce verified source URL from original RSS item
  return items.map((item, i) => {
    const srcIdx = Number(item.source_index) - 1;
    const matchedRaw = candidates[srcIdx] || candidates[i];
    return {
      ...item,
      id: item.id || `${poolCfg.key.slice(0, 3).toLowerCase()}-${issueDate}-${i + 1}`,
      pool: poolCfg.key,
      url: matchedRaw?.url || (typeof item.url === "string" && item.url.startsWith("http") ? item.url : "")
    };
  });
}


async function generateGlobalAtlasItems(apiKey, allRawItems, issueDate) {
  const candidates = allRawItems.slice(0, 22);
  const numbered = candidates
    .map((c, idx) => `[${idx + 1}] (${c.source}) ${c.title} | ${c.url}`)
    .join("\n");

  const prompt = `你是《经纬参考 · 全球情报地图》主编。请从下方真实新闻素材中筛选并提炼 6 个热门地区（"US"美国、"CN"中国大陆、"HKTW"港澳台地区、"JP"日本、"EU"欧洲、"ME"中东）各 1–2 条代表性热点。
严格输出合法 JSON：
{
  "global_items": [
    {
      "source_index": 1,
      "id": "gl-us-${issueDate}-1",
      "region": "US | CN | HKTW | JP | EU | ME 之一",
      "pool": "AI & Tech | Productivity | Business | Society | Omni-Curiosity 之一",
      "title": "克制严谨的中文标题",
      "source": "原始信源",
      "url": "原素材 https 链接",
      "confidence": "A级",
      "readMinutes": 1,
      "summary": "60字客观事实摘要",
      "fourQ": {
        "significance": "意味着什么",
        "takeaway": "能得到什么",
        "actions": [{ "id": "唯一ID", "text": "微行动建议" }],
        "leverage": "怎么利用"
      },
      "counter": { "args": "反方质疑", "risks": "潜在风险" },
      "bet": null,
      "intel": {
        "crowdedness": "早期蓝海/中等/较高",
        "growth": "+175%",
        "questions": ["衍生疑问1"],
        "infoGap": "差异化信息差",
        "hooks": ["3秒开场钩子"]
      }
    }
  ]
}`;

  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(22000),
    body: JSON.stringify({
      model: "deepseek-chat",
      response_format: { type: "json_object" },
      temperature: 0.25,
      max_tokens: 4096,
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: `【今日新闻素材】\n${numbered}` }
      ]
    })
  });
  if (!res.ok) return [];
  const data = await res.json();
  const parsed = JSON.parse(data?.choices?.[0]?.message?.content || "{}");
  const list = Array.isArray(parsed.global_items) ? parsed.global_items : [];
  return list.map((it, i) => {
    const matched = candidates[Number(it.source_index) - 1] || candidates[i];
    return {
      ...it,
      id: it.id || `gl-${(it.region || "us").toLowerCase()}-${issueDate}-${i + 1}`,
      url: matched?.url || it.url || ""
    };
  });
}

export async function runBriefPipeline() {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error("Missing DEEPSEEK_API_KEY");

  const rawItems = await fetchAllHeadlines();
  if (rawItems.length === 0) {
    throw new Error("All live news RSS sources failed to respond");
  }

  const issueDate = getBeijingDateString();
  const [results, globalItems] = await Promise.all([
    Promise.allSettled(POOL_CONFIGS.map((cfg) => generatePoolItems(apiKey, cfg, rawItems, issueDate))),
    generateGlobalAtlasItems(apiKey, rawItems, issueDate).catch(() => [])
  ]);

  const rawAllItems = results
    .filter((r) => r.status === "fulfilled")
    .flatMap((r) => r.value);

  // Strict cross-pool deduplication by URL and normalized title prefix
  const seenUrls = new Set();
  const seenTitles = new Set();
  const allItems = [];
  for (const it of rawAllItems) {
    const normTitle = String(it.title || "").replace(/[\s\p{P}]/gu, "").toLowerCase().slice(0, 12);
    const normUrl = String(it.url || "").split("?")[0].trim();
    if (normTitle && seenTitles.has(normTitle)) continue;
    if (normUrl && seenUrls.has(normUrl)) continue;
    if (normTitle) seenTitles.add(normTitle);
    if (normUrl) seenUrls.add(normUrl);
    allItems.push(it);
  }

  if (allItems.length === 0) {
    const firstErr = results.find((r) => r.status === "rejected")?.reason?.message || "Unknown error";
    throw new Error(`All parallel pool generations failed: ${firstErr}`);
  }

  const payload = {
    issue_date: issueDate,
    updated_at: new Date().toISOString(),
    source_count: rawItems.length,
    items: allItems,
    global_items: globalItems
  };

  const store = getStore("brief-daily");
  await store.setJSON("latest", payload);
  await store.setJSON(`issue-${issueDate}`, payload);
  return payload;
}


export async function runWeeklyPipeline() {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error("Missing DEEPSEEK_API_KEY");

  const store = getStore("brief-daily");
  const collected = [];
  const nowMs = Date.now() + 8 * 60 * 60 * 1000;

  // Gather up to past 7 days of stored daily issues
  for (let d = 0; d < 7; d++) {
    const dateStr = new Date(nowMs - d * 86400000).toISOString().slice(0, 10);
    try {
      const issue = await store.get(`issue-${dateStr}`, { type: "json" });
      if (issue && Array.isArray(issue.items)) {
        issue.items.forEach((it) => collected.push(`[${dateStr}][${it.pool}] ${it.title} (${it.source || ""}) ${it.url || ""} — ${it.summary || ""}`));
      }
    } catch (e) {}
  }

  // Fallback/supplement with fresh RSS if fewer than 15 stored items
  if (collected.length < 15) {
    const rss = await fetchAllHeadlines().catch(() => []);
    rss.forEach((r) => collected.push(`[实时][${r.source}] ${r.title} ${r.url || ""} — ${r.desc || ""}`));
  }

  const weekDate = getBeijingDateString();
  const material = collected.slice(0, 45).join("\n");

  const prompt = `你是《经纬参考 · 每周周报》总编。请基于过去一周沉淀的简报素材，提炼一份高密度周报：
1. "highlights": 严格输出 **15 条一周精简**（跨 AI、学习、商业、社会、跨学科 5 大领域），每条保留真实标题、信源、原文链接（如有）、25字以内精炼摘要与15字以内核心判断。
2. "video_topics": 严格输出 **5 条最适合拍成短视频的一周爆款选题**，包含标题、热度增量、切入角度与3秒开场钩子。

严格输出合法 JSON：
{
  "week_date": "${weekDate}",
  "highlights": [
    {
      "id": "wk-${weekDate}-1",
      "pool": "AI & Tech | Productivity | Business | Society | Omni-Curiosity 之一",
      "title": "一周精简标题",
      "source": "信源",
      "url": "原文链接或空字符串",
      "summary": "35字以内精简核心事实",
      "takeaway": "一句话本周底层结论"
    }
  ],
  "video_topics": [
    {
      "id": "wk-vid-1",
      "title": "视频选题标题",
      "growth": "+260%",
      "angle": "差异化切入角度",
      "hook": "黄金3秒开场白",
      "outline": "30字以内三段式脚本主线"
    }
  ]
}`;

  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      model: "deepseek-chat",
      response_format: { type: "json_object" },
      temperature: 0.3,
      max_tokens: 4096,
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: `本周素材池（共 ${collected.length} 条）：\n${material}` }
      ]
    })
  });

  if (!res.ok) throw new Error(`DeepSeek weekly error: ${res.status}`);
  const data = await res.json();
  const parsed = JSON.parse(data?.choices?.[0]?.message?.content || "{}");
  const payload = {
    week_date: parsed.week_date || weekDate,
    updated_at: new Date().toISOString(),
    highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 15) : [],
    video_topics: Array.isArray(parsed.video_topics) ? parsed.video_topics.slice(0, 5) : []
  };

  await store.setJSON("weekly-latest", payload);
  await store.setJSON(`weekly-${payload.week_date}`, payload);
  return payload;
}
