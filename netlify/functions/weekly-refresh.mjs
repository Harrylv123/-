import { runWeeklyPipeline } from "./_lib/pipeline.mjs";

export default async () => {
  try {
    const res = await runWeeklyPipeline();
    console.log(`[THE BRIEF] Weekly report generated: ${res.week_date}, highlights=${res.highlights.length}, videos=${res.video_topics.length}`);
  } catch (err) {
    console.error("[THE BRIEF] Weekly refresh failed:", err);
  }
};

// 每周六中午 12:00（北京时间 UTC+8 => UTC 04:00）
// 若需美中时间 (CST, UTC-6) 每周六中午 12:00，改为 "0 18 * * 6"
export const config = {
  schedule: "0 4 * * 6"
};
