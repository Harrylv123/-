import { getStore } from "@netlify/blobs";

const RSS_SOURCES = [
  { name: "36氪", url: "https://36kr.com/feed" },
  { name: "少数派", url: "https://sspai.com/feed" },
  { name: "BBC中文", url: "https://feeds.bbci.co.uk/zhongwen/simp/rss.xml" },
  { name: "Hacker News", url: "https://hnrss.org/frontpage" }
];

const POOL_CONFIGS = [
  { key: "AI & Tech", desc: "AI 工具、大模型落地与技术前沿", needBet: true },
  { key: "Productivity", desc: "学习提效、知识管理与工作流", needBet: true },
  { key: "Business", desc: "商业观察、模式拆解与消费动向", needBet: false },
  { key: "Society", desc: "社会生活、文化趋势与结构变迁", needBet: false },
  { key: "Omni-Curiosity", desc: "跨学科冷知识、科学实验与认知隐喻", needBet: false }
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
    .replace(/\s+/g, " ")
    .trim();
}

function parseRssItems(xml, sourceName, limit = 5) {
  const items = [];
  const matches = xml.matchAll(/<item[\s\S]*?<\/item>|<entry[\s\S]*?<\/entry>/gi);
  for (const m of matches) {
    if (items.length >= limit) break;
    const block = m[0];
    const title = stripTags(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
    const desc = stripTags(block.match(/<(?:description|summary)[^>]*>([\s\S]*?)<\/(?:description|summary)>/i)?.[1]).slice(0, 120);
    if (title) items.push(`[${sourceName}] ${title}${desc ? " — " + desc : ""}`);
  }
  return items;
}

async function fetchAllHeadlines() {
  const results = await Promise.allSettled(
    RSS_SOURCES.map(async (src) => {
      const res = await fetch(src.url, {
        headers: { "User-Agent": "TheBriefBot/1.0" },
        signal: AbortSignal.timeout(4000)
      });
      if (!res.ok) return [];
      return parseRssItems(await res.text(), src.name, 5);
    })
  );
  return results.filter((r) => r.status === "fulfilled").flatMap((r) => r.value).slice(0, 20);
}

function getBeijingDateString() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function generatePoolItems(apiKey, poolCfg, materialText, issueDate) {
  const betRule = poolCfg.needBet
    ? `第1条必须填写 bet 对象 { "question": "1-3个月趋势二选一判断题", "optionA": "阵营A", "optionB": "阵营B" }，其余条目的 bet 为 null。`
    : `所有条目的 bet 字段为 null。`;

  const prompt = `你是《经纬参考 · THE BRIEF》主编。请基于今日素材，专为「${poolCfg.key}（${poolCfg.desc}）」提炼 3 条高质量情报（剔除娱乐八卦与标题党）。${betRule}
严格输出合法 JSON：
{
  "items": [
    {
      "id": "${poolCfg.key.slice(0, 3).toLowerCase()}-${issueDate}-1",
      "pool": "${poolCfg.key}",
      "title": "克制严谨的报纸风标题",
      "source": "原始信源",
      "confidence": "A级",
      "readMinutes": 1,
      "summary": "50-80字客观事实摘要",
      "fourQ": {
        "significance": "意味着什么（底层信号）",
        "takeaway": "能得到什么（可复用认知）",
        "actions": [{ "id": "唯一ID", "text": "具体微行动步骤" }],
        "leverage": "怎么利用这个信息"
      },
      "counter": { "args": "反对派论据", "risks": "潜在隐患" },
      "bet": null,
      "intel": {
        "crowdedness": "早期蓝海/中等/较高",
        "growth": "+160%",
        "questions": ["衍生疑问1", "衍生疑问2"],
        "infoGap": "差异化切入点",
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
      temperature: 0.35,
      max_tokens: 1800,
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: `今日素材：\n${materialText}` }
      ]
    })
  });

  if (!res.ok) throw new Error(`DeepSeek ${poolCfg.key} error: ${res.status}`);
  const data = await res.json();
  const parsed = JSON.parse(data?.choices?.[0]?.message?.content || "{}");
  return Array.isArray(parsed.items) ? parsed.items : [];
}

export async function runBriefPipeline() {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error("Missing DEEPSEEK_API_KEY");

  const rawItems = await fetchAllHeadlines();
  const issueDate = getBeijingDateString();
  const materialText = rawItems.length > 0
    ? rawItems.join("\n")
    : "请结合近期科技、AI、学习提效、商业观察、社会趋势与跨学科科学领域的高价值公开议题提炼情报。";

  const results = await Promise.allSettled(
    POOL_CONFIGS.map((cfg) => generatePoolItems(apiKey, cfg, materialText, issueDate))
  );

  const allItems = results
    .filter((r) => r.status === "fulfilled")
    .flatMap((r) => r.value);

  if (allItems.length === 0) {
    const firstErr = results.find((r) => r.status === "rejected")?.reason?.message || "Unknown error";
    throw new Error(`All parallel pool generations failed: ${firstErr}`);
  }

  const payload = {
    issue_date: issueDate,
    updated_at: new Date().toISOString(),
    source_count: rawItems.length,
    items: allItems
  };

  const store = getStore("brief-daily");
  await store.setJSON("latest", payload);
  await store.setJSON(`issue-${issueDate}`, payload);
  return payload;
}
