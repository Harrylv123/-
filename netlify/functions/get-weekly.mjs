import { getStore } from "@netlify/blobs";

export default async () => {
  try {
    const store = getStore("brief-daily");
    const data = await store.get("weekly-latest", { type: "json" });
    if (!data) {
      return new Response(JSON.stringify({ error: "尚未生成周报" }), {
        status: 404,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      });
    }
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};
