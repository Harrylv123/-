export default async (req) => {
  const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!supabaseUrl || !supabaseKey) {
    return new Response(JSON.stringify({ ok: false, configured: false, error: "Supabase env not configured" }), {
      status: 501,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }

  const headers = {
    "Content-Type": "application/json",
    "apikey": supabaseKey,
    "Authorization": `Bearer ${supabaseKey}`
  };

  if (req.method === "GET") {
    const url = new URL(req.url);
    const accountId = (url.searchParams.get("account") || "").trim();
    if (!accountId || accountId === "__guest__") {
      return new Response(JSON.stringify({ ok: false, error: "Invalid account" }), { status: 400 });
    }
    const endpoint = `${supabaseUrl}/rest/v1/brief_profiles?account_id=eq.${encodeURIComponent(accountId)}&select=account_id,state_json,updated_at`;
    const res = await fetch(endpoint, { headers });
    if (!res.ok) {
      return new Response(JSON.stringify({ ok: false, error: await res.text() }), { status: 502 });
    }
    const rows = await res.json();
    const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
    return new Response(JSON.stringify({ ok: true, found: !!row, profile: row }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
    });
  }

  if (req.method === "POST") {
    try {
      const body = await req.json();
      const accountId = String(body.account_id || "").trim();
      const stateJson = body.state_json;
      if (!accountId || accountId === "__guest__" || !stateJson) {
        return new Response(JSON.stringify({ ok: false, error: "Missing account_id or state_json" }), { status: 400 });
      }

      const endpoint = `${supabaseUrl}/rest/v1/brief_profiles?on_conflict=account_id`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          ...headers,
          "Prefer": "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify({
          account_id: accountId,
          state_json: stateJson,
          updated_at: new Date().toISOString()
        })
      });

      if (!res.ok) {
        return new Response(JSON.stringify({ ok: false, error: await res.text() }), { status: 502 });
      }
      return new Response(JSON.stringify({ ok: true, synced_at: new Date().toISOString() }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: err.message }), { status: 500 });
    }
  }

  return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), { status: 405 });
};
