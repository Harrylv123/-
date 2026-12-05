import { getStore } from "@netlify/blobs";

const RSS_SOURCES = [
  { name: "36氪", url: "https://36kr.com/feed" },
  { name: "少数派", url: "https://sspai.com/feed" },
  { name: "InfoQ", url: "https://www.infoq.cn/feed" },
  { name: "BBC中文", url: "https://feeds.bbci.co.uk/zhongwen/simp/rss.xml" },
  { name: "Hacker News", url: "https://hnrss.org/frontpage" }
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
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch = block.match(/<(?:description|summary)[^>]*>([\s\S]*?)<\/(?:description|summary)>/i);
    const linkMatch = block.match(/<link[^>]*href=["']([^"']+)["']/i) || block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const title = stripTags(titleMatch?.[1]);
    const desc = stripTags(descMatch?.[1]).slice(0, 160);
    const link = stripTags(linkMatch?.[1]);
    if (title) {
      items.push({ source: sourceName, title, desc, link });
    }
  }
  return items;
}

async function fetchAllHeadlines() {
  const results = await Promise.allSettled(
    RSS_SOURCES.map(async (src) => {
      const res = await fetch(src.url, {
        headers: { "User-Agent": "TheBriefBot/1.0 (+https://netlify.app)" },
        signal: AbortSignal.timeout(5500)
      });
      if (!res.ok) return [];
      const xml = await res.text();
      return parseRssItems(xml, src.name, 5);
    })
  );

  const collected = results
    .filter((r) => r.status === "fulfilled")
    .flatMap((r) => r.value);

  return collected.slice(0, 25);
}

function getBeijingDateString() {
  const now = new Date();
  const utc8 = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return utc8.toISOString().slice(0, 10);
}

export async function runBriefPipeline() {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new Error("Missing DEEPSEEK_API_KEY environment variable");
  }

  const rawItems = await fetchAllHeadlines();
  if (rawItems.length === 0) {
    throw new Error("All RSS sources failed or timed out");
  }

  const issueDate = getBeijingDateString();
  const materialText = rawItems
    .map((item, idx) => `${idx + 1}. [${item.source}] ${item.title}${item.desc ? " — " + item.desc : ""}`)
    .join("\n");

  const systemPrompt = `你是《经纬参考 · THE BRIEF》主编。请基于今日公开资讯原文，严格剔除娱乐八卦、软广与情绪化标题党，提炼 15 条高价值结构化情报，均匀覆盖 5 个领域（每类 3 条）：
- "AI & Tech"（AI 工具与技术前沿）
- "Productivity"（学习提效与工作流）
- "Business"（商业观察与模式拆解）
- "Society"（社会生活与结构趋势）
- "Omni-Curiosity"（跨学科冷知识与科学/认知隐喻）

严格输出合法 JSON 对象，禁止附加 Markdown 代码块以外的解释文本，格式如下：
{
  "issue_date": "${issueDate}",
  "items": [
    {
      "id": "简短唯一ID如ai-1",
      "pool": "上述5个英文键之一",
      "title": "克制严谨的数字报纸风格标题",
      "source": "原始信源名称",
      "confidence": "A级 或 B+级",
      "readMinutes": 1,
      "summary": "60-90字客观事实摘要",
      "fourQ": {
        "significance": "意味着什么（揭示底层技术/产业/社会信号）",
        "takeaway": "能得到什么（1-2条可复用底层认知）",
        "actions": [
          { "id": "唯一行动ID", "text": "具体可立刻上手的微行动步骤" }
        ],
        "leverage": "怎么利用这个信息（选题/学习/工具流转化建议）"
      },
      "counter": {
        "args": "反对派核心论据或行业质疑",
        "risks": "潜在系统性隐患或代价"
      },
      "bet": {
        "question": "未来1-3个月趋势二选一判断题（仅前2条重点新闻填写对象，其余条目的bet字段必须为null）",
        "optionA": "阵营A观点",
        "optionB": "阵营B观点"
      },
      "intel": {
        "crowdedness": "早期蓝海 / 中等 / 较高",
        "growth": "+160%",
        "questions": ["公众最想问的衍生疑问1", "衍生疑问2"],
        "infoGap": "主流媒体尚未深入的差异化切入点",
        "hooks": ["适合视频或文章开篇的黄金3秒钩子"]
      }
    }
  ]
}`;

  const llmRes = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      response_format: { type: "json_object" },
      temperature: 0.35,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `今日采集素材（共 ${rawItems.length} 条）：\n${materialText}` }
      ]
    })
  });

  if (!llmRes.ok) {
    const errText = await llmRes.text();
    throw new Error(`DeepSeek API error (${llmRes.status}): ${errText.slice(0, 300)}`);
  }

  const llmJson = await llmRes.json();
  const rawContent = llmJson?.choices?.[0]?.message?.content;
  if (!rawContent) {
    throw new Error("Empty response content from DeepSeek");
  }

  const parsed = JSON.parse(rawContent);
  if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
    throw new Error("Parsed JSON missing valid items array");
  }

  const payload = {
    issue_date: parsed.issue_date || issueDate,
    updated_at: new Date().toISOString(),
    source_count: rawItems.length,
    items: parsed.items
  };

  const store = getStore("brief-daily");
  await store.setJSON("latest", payload);
  await store.setJSON(`issue-${payload.issue_date}`, payload);

  return payload;
}
