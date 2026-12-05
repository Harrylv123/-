import { getStore } from "@netlify/blobs";

export default async (req) => {
  const url = new URL(req.url);
  const dateParam = url.searchParams.get("date");
  const key = dateParam ? `issue-${dateParam}` : "latest";

  try {
    const store = getStore("brief-daily");
    const data = await store.get(key, { type: "json" });

    if (!data) {
      return new Response(
        JSON.stringify({
          error: "尚未生成简报数据，请先访问 /api/brief/refresh?token=你的口令 触发首次更新"
        }),
        {
          status: 404,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        }
      );
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=300"
      }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "Failed to read brief store" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      }
    );
  }
};
