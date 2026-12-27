// Public, read-only Minecraft catalogue. Only this function receives the server secret.
const limits = new Map();
export default async function handler(req, res) {
  const fail = (status) => res.status(status).end();
  if (req.method !== "GET") return fail(405);
  const input = new URL(req.url, "https://localhost").searchParams;
  const path = input.get("path") || "";
  if (path !== "mods/search" && !/^mods\/[1-9]\d{0,10}\/(files|description)$/.test(path)) return fail(400);
  const apiKey = process.env.CURSEFORGE_API_KEY?.trim();
  res.setHeader("X-Slate-Catalog", "1");
  if (!apiKey) return fail(503);
  const ip = String(req.headers["x-real-ip"] || req.socket?.remoteAddress || "").slice(0, 64);
  const minute = Math.floor(Date.now() / 60000);
  if (limits.size > 10000) limits.clear();
  const entry = limits.get(ip);
  const count = entry?.minute === minute ? entry.count + 1 : 1;
  limits.set(ip, { minute, count });
  if (count > 120) return fail(429);
  const target = new URL("https://api.curseforge.com/v1/" + path);
  for (const [key, regex] of Object.entries({
    gameVersion: /^[\w. +-]{1,48}$/,
    modLoaderType: /^[1456]$/,
    index: /^\d{1,4}$/,
    pageSize: /^(?:[1-9]|[1-4]\d|50)$/,
    searchFilter: /^[^\x00-\x1f]{0,160}$/,
    sortField: /^(1|3|6|11)$/,
    classId: /^(6|12|6552)$/,
  })) {
    const value = input.get(key);
    if (value === null) continue;
    if (!regex.test(value)) return fail(400);
    target.searchParams.set(key, value);
  }
  if (path === "mods/search") {
    target.searchParams.set("gameId", "432");
    target.searchParams.set("sortOrder", "desc");
  }
  try {
    const reply = await fetch(target, {
      headers: { "x-api-key": apiKey, Accept:"application/json", "User-Agent":"SlateLauncher/1.0" },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if ([401,403].includes(reply.status)) return fail(424);
    if (!reply.ok) return fail(reply.status === 429 ? 429 : 502);
    const { data, pagination } = await reply.json();
    if (path.endsWith("/description")) {
      if (typeof data !== "string") return fail(502);
      res.setHeader("Cache-Control", "public, s-maxage=600");
      return res.status(200).json({ data });
    }
    if (!Array.isArray(data) || !pagination) return fail(502);
    res.setHeader("Cache-Control", "public, s-maxage=180, stale-while-revalidate=300");
    return res.status(200).json({ data: data.filter((x) => x.gameId === 432), pagination });
  } catch {
    return fail(502);
  }
}
