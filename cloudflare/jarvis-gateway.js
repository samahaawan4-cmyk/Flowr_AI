export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-api-key, x-registration-secret",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const json = (data, status = 200) => new Response(JSON.stringify(data), {
      status, headers: { ...cors, "Content-Type": "application/json" },
    });

    if (url.pathname === "/" && request.method === "GET") {
      const tunnel = await env.JARVIS_KV.get("active_tunnel");
      return json({ status: "online", gateway: "Flowr JARVIS", registered: Boolean(tunnel) });
    }

    if (url.pathname === "/register" && request.method === "POST") {
      if (!env.REGISTRATION_SECRET || request.headers.get("x-registration-secret") !== env.REGISTRATION_SECRET) {
        return json({ error: "Unauthorized registration" }, 401);
      }
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
      let target;
      try { target = new URL(body.tunnel_url); } catch { return json({ error: "Invalid tunnel URL" }, 400); }
      if (target.protocol !== "https:" || !target.hostname.endsWith(".trycloudflare.com") || target.username || target.password || target.port || (target.pathname !== "/" && target.pathname !== "")) {
        return json({ error: "Only a standard HTTPS Cloudflare Quick Tunnel URL is accepted" }, 400);
      }
      await env.JARVIS_KV.put("active_tunnel", target.origin);
      return json({ ok: true, registered: true });
    }

    if (url.pathname === "/chat" && request.method === "POST") {
      const apiKey = request.headers.get("x-api-key") || "";
      if (!apiKey) return json({ error: "Missing x-api-key" }, 401);
      const tunnel = await env.JARVIS_KV.get("active_tunnel");
      if (!tunnel) return json({ error: "JARVIS is offline. Start the Colab notebook and register its tunnel." }, 503);
      let target;
      try { target = new URL(tunnel); } catch { return json({ error: "Stored tunnel URL is invalid" }, 502); }
      if (target.protocol !== "https:" || !target.hostname.endsWith(".trycloudflare.com")) {
        return json({ error: "Stored tunnel URL failed validation" }, 502);
      }
      try {
        const upstream = await fetch(`${target.origin}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": apiKey },
          body: await request.text(),
        });
        return new Response(upstream.body, {
          status: upstream.status,
          headers: { ...cors, "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
        });
      } catch {
        return json({ error: "Could not reach the Colab JARVIS runtime. It may have disconnected." }, 502);
      }
    }
    return json({ error: "Not found" }, 404);
  },
};
