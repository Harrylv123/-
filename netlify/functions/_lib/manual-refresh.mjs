import { runBriefPipeline } from "./_lib/pipeline.mjs";

export default async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("token");

  if (process.env.TRIGGER_SECRET && token !== process.env.TRIGGER_SECRET) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized: invalid token" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }

  try {
    const result = await runBriefPipeline();
    return new Response(
      JSON.stringify({
        ok: true,
        issue_date: result.issue_date,
        updated_at: result.updated_at,
        count: result.items.length
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err.message || "Pipeline execution failed" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      }
    );
  }
};
