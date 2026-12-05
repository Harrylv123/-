import { runBriefPipeline } from "./_lib/pipeline.mjs";

export default async () => {
  try {
    const result = await runBriefPipeline();
    console.log(`[THE BRIEF] Scheduled refresh succeeded: ${result.issue_date}, items=${result.items.length}`);
  } catch (err) {
    console.error("[THE BRIEF] Scheduled refresh failed:", err);
  }
};

// 正式定时（UTC）：
// 北京时间 07:30 => "30 23 * * *"
// 美中时间 (CST, UTC-6) 07:30 => "30 13 * * *"
export const config = {
  schedule: "30 23 * * *"
};
