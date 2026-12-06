import crypto from "node:crypto";

function randomCode(prefix = "BRIEF") {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const seg = () => Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join("");
  return `${prefix}-${seg()}-${seg()}`;
}

export default async (req) => {
  const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!supabaseUrl || !supabaseKey) {
    return new Response(JSON.stringify({ ok: false, error: "Supabase env not configured" }), {
      status: 501,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }

  const headers = {
    "Content-Type": "application/json",
    "apikey": supabaseKey,
    "Authorization": `Bearer ${supabaseKey}`
  };

  const url = new URL(req.url);

  // 1. Admin batch generate card keys: GET /api/license/generate?token=TRIGGER_SECRET&count=10&days=365&plan=annual
  if (url.pathname.endsWith("/generate") || url.searchParams.get("action") === "generate") {
    const token = url.searchParams.get("token");
    if (!process.env.TRIGGER_SECRET || token !== process.env.TRIGGER_SECRET) {
      return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), { status: 401 });
    }
    const count = Math.min(100, Math.max(1, Number(url.searchParams.get("count") || 10)));
    const days = Math.min(3650, Math.max(1, Number(url.searchParams.get("days") || 365)));
    const plan = url.searchParams.get("plan") || "annual";
    const maxAccounts = Math.min(5, Math.max(1, Number(url.searchParams.get("max_accounts") || 1)));

    const rows = Array.from({ length: count }, () => ({
      code: randomCode("BRIEF"),
      plan,
      valid_days: days,
      max_accounts: maxAccounts,
      status: "unused"
    }));

    const res = await fetch(`${supabaseUrl}/rest/v1/brief_licenses`, {
      method: "POST",
      headers: { ...headers, "Prefer": "return=representation" },
      body: JSON.stringify(rows)
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ ok: false, error: await res.text() }), { status: 502 });
    }
    const created = await res.json();
    return new Response(JSON.stringify({
      ok: true,
      count: created.length,
      valid_days: days,
      codes: created.map(r => r.code)
    }, null, 2), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }

  // 2. User activate card key: POST /api/license/activate { code, account_id }
  if (req.method === "POST" && (url.pathname.endsWith("/activate") || url.searchParams.get("action") === "activate")) {
    try {
      const body = await req.json();
      const code = String(body.code || "").trim().toUpperCase();
      const accountId = String(body.account_id || "__guest__").trim();

      if (!code) {
        return new Response(JSON.stringify({ ok: false, error: "请输入卡密" }), { status: 400 });
      }
      if (!accountId || accountId === "__guest__") {
        return new Response(JSON.stringify({
          ok: false,
          error: "请先点击右上角「切换/登录」登录你的个人账号或昵称，再激活卡密"
        }), { status: 400 });
      }

      const qRes = await fetch(`${supabaseUrl}/rest/v1/brief_licenses?code=eq.${encodeURIComponent(code)}&select=*`, { headers });
      if (!qRes.ok) {
        return new Response(JSON.stringify({ ok: false, error: "查询卡密失败" }), { status: 502 });
      }
      const list = await qRes.json();
      const lic = Array.isArray(list) && list[0] ? list[0] : null;
      if (!lic) {
        return new Response(JSON.stringify({ ok: false, error: "卡密不存在，请检查是否输入有误" }), { status: 404 });
      }
      if (lic.status === "revoked") {
        return new Response(JSON.stringify({ ok: false, error: "该卡密已作废" }), { status: 403 });
      }

      const now = new Date();
      if (lic.expires_at && new Date(lic.expires_at) < now) {
        return new Response(JSON.stringify({ ok: false, error: "该卡密已过期" }), { status: 403 });
      }

      const bound = Array.isArray(lic.bound_accounts) ? lic.bound_accounts : [];
      const alreadyBound = bound.includes(accountId);
      if (!alreadyBound && (lic.status === "active" || bound.length >= 1)) {
        return new Response(JSON.stringify({
          ok: false,
          error: "该卡密已被其他账号激活使用，一卡一码不可重复兑换"
        }), { status: 403 });
      }

      const nextBound = alreadyBound ? bound : [...bound, accountId];
      const activatedAt = lic.activated_at || now.toISOString();
      const expiresAt = lic.expires_at || new Date(now.getTime() + (lic.valid_days || 365) * 86400000).toISOString();

      const uRes = await fetch(`${supabaseUrl}/rest/v1/brief_licenses?code=eq.${encodeURIComponent(code)}`, {
        method: "PATCH",
        headers: { ...headers, "Prefer": "return=minimal" },
        body: JSON.stringify({
          status: "active",
          bound_accounts: nextBound,
          activated_at: activatedAt,
          expires_at: expiresAt
        })
      });

      if (!uRes.ok) {
        return new Response(JSON.stringify({ ok: false, error: "激活写入失败" }), { status: 502 });
      }

      return new Response(JSON.stringify({
        ok: true,
        code,
        plan: lic.plan,
        expires_at: expiresAt
      }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: err.message }), { status: 500 });
    }
  }

  return new Response(JSON.stringify({ ok: false, error: "Not found" }), { status: 404 });
};
