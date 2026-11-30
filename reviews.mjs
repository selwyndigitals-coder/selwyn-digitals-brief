import { getStore } from "@netlify/blobs";

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export default async (req) => {
  try {
    return await handle(req);
  } catch (e) {
    return json({ error: "Server error: " + (e && e.message ? e.message : String(e)) }, 500);
  }
};

async function handle(req) {
  const store = getStore("reviews");

  if (req.method === "GET") {
    const { blobs } = await store.list();
    const items = (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
    items.sort((a, b) => b.ts - a.ts);
    return json({ reviews: items.slice(0, 50) });
  }

  if (req.method === "POST") {
    let b;
    try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
    if (b.hp) return json({ ok: true }); // honeypot: silently drop bots
    const n = clean(b.n, 60) || "Anonymous";
    const t = clean(b.t, 600);
    const s = Math.round(Number(b.s));
    if (t.length < 5 || !(s >= 1 && s <= 5)) return json({ error: "Please add a rating and a short review." }, 400);

    // simple rate limit: one review per IP per minute
    const rl = getStore("ratelimit");
    const ip = req.headers.get("x-nf-client-connection-ip") || "unknown";
    const last = await rl.get(ip, { type: "json" });
    if (last && Date.now() - last < 60000) return json({ error: "Please wait a minute before posting again." }, 429);
    await rl.setJSON(ip, Date.now());

    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await store.setJSON(id, { id, n, s, t, ts: Date.now() });
    return json({ ok: true });
  }

  if (req.method === "DELETE") {
    const key = Netlify.env.get("ADMIN_KEY");
    if (!key || req.headers.get("x-admin-key") !== key) return json({ error: "Not allowed" }, 401);
    const id = new URL(req.url).searchParams.get("id");
    if (id) await store.delete(id);
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, 405);
}
