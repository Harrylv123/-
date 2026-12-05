import { runWeeklyPipeline } from "./_lib/pipeline.mjs";

export default async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("token");
  if (process.env.TRIGGER_SECRET && token !== process.env.TRIGGER_SECRET) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), { status: 401 });
  }
  try {
    const res = await runWeeklyPipeline();
    return new Response(JSON.stringify({
      ok: true,
      week_date: res.week_date,
      highlights: res.highlights.length,
      video_topics: res.video_topics.length
    }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }
};
