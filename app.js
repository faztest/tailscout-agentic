// TailScout — page logic for the open agentic website (static bundle).
// Port of ~/workspace/superteam-long-tail/ai-agents-tailscout/server.py to
// browser fetch (Node 24 / browsers both have a global fetch). No server, no
// fixture mode, no key baked into the code: a visitor may optionally paste
// their own CoinGecko key in the settings panel; it lives only in this
// origin's localStorage ("tailscout.cgKey") and is never sent anywhere
// except api.coingecko.com / pro-api.coingecko.com.
// Data by CoinGecko API. Mint/freeze authority verified onchain via Solana RPC.

const CG_PUBLIC_BASE = "https://api.coingecko.com/api/v3";
const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
const CACHE_TTL_MS = 60 * 1000;
const CG_KEY_STORAGE_KEY = "tailscout.cgKey";
const USER_AGENT = "TailScout/1.0 (Open Agentic Web Challenge)";

export const WSOL = "So11111111111111111111111111111111111111112";
export const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Fallback mint -> CoinGecko coin id, used ONLY when the onchain token
// endpoint refuses the request without a key. Metadata, not data: every
// figure still comes from the API.
export const KNOWN_MINTS = {
  [WSOL]: "solana",
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: "bonk",
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "usd-coin",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "tether",
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: "jupiter",
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkfaVKKuhzvN9L5P3r4p": "raydium",
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: "dogwifcoin",
};

// ---------------------------------------------------------------- key store
// localStorage in the browser; an in-memory fallback under Node (tests) or
// when storage is unavailable. The key value itself is never returned by
// any function in this module.
let memoryKey = "";
function readStoredKey() {
  try {
    if (typeof localStorage !== "undefined") {
      return (localStorage.getItem(CG_KEY_STORAGE_KEY) || "").trim();
    }
  } catch { /* storage unavailable — fall through to memory */ }
  return memoryKey;
}
function writeStoredKey(value) {
  try {
    if (typeof localStorage !== "undefined") {
      if (value) localStorage.setItem(CG_KEY_STORAGE_KEY, value);
      else localStorage.removeItem(CG_KEY_STORAGE_KEY);
      return;
    }
  } catch { /* fall through */ }
  memoryKey = value;
}
export function getCoinGeckoKey() { return readStoredKey(); }
export function hasCoinGeckoKey() { return readStoredKey().length > 0; }
export function setCoinGeckoKey(key) {
  if (typeof key !== "string" || !key.trim() || key.trim().length > 256) {
    return { ok: false, reason: "Pass a non-empty CoinGecko API key (up to 256 characters)." };
  }
  writeStoredKey(key.trim());
  return { ok: true, key_present: true };
}
export function clearCoinGeckoKey() {
  writeStoredKey("");
  return { ok: true, key_present: false };
}
export function getSettings() {
  return {
    key_present: hasCoinGeckoKey(),
    coingecko_base: hasCoinGeckoKey() ? CG_PRO_BASE : CG_PUBLIC_BASE,
    solana_rpc: SOLANA_RPC_URL,
    attribution: "Data by CoinGecko API",
  };
}

// ---------------------------------------------------------------- helpers
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function f(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function parseTs(s) {
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : Date.now();
}
function source(label, endpoint, url) {
  return { label, endpoint, url: url || ("https://docs.coingecko.com/reference" + endpoint) };
}
export function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
export function fmt$(v) {
  if (v === null || v === undefined) return "—";
  return "$" + Number(v).toLocaleString(undefined, { maximumFractionDigits: v < 1 ? 6 : 2 });
}
export function fmtPct(v) {
  if (v === null || v === undefined) return "—";
  return (v > 0 ? "+" : "") + Number(v).toFixed(2) + "%";
}
function isoNow() { return new Date().toISOString().replace(/\.\d{3}Z$/, "Z"); }

// ---------------------------------------------------------------- CoinGecko
const cache = new Map(); // url -> {at, data}
let cgLastAt = 0;
let cgQueue = Promise.resolve();

// Test/support hook: drop the CoinGecko response cache. Production code
// never calls it; tests call it so a stubbed response cannot leak into the
// next test that fetches the same URL.
export function clearCache() { cache.clear(); }

export async function cg_get(path, params) {
  const key = readStoredKey();
  const base = key ? CG_PRO_BASE : CG_PUBLIC_BASE;
  const qs = params ? new URLSearchParams(params).toString() : "";
  const url = base + path + (qs ? "?" + qs : "");
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && now - hit.at < CACHE_TTL_MS) return { data: hit.data, error: null };
  const minInterval = key ? 300 : 1000;
  // Serialise CoinGecko calls so the public tier's spacing rule holds.
  const run = cgQueue.then(async () => {
    const wait = minInterval - (Date.now() - cgLastAt);
    if (wait > 0) await sleep(wait);
    let data = null;
    let err = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": USER_AGENT,
            ...(key ? { "x-cg-pro-api-key": key } : {}),
          },
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) {
          let msg = `HTTP ${res.status}`;
          try {
            const body = await res.json();
            msg = body?.status?.error_message || JSON.stringify(body);
          } catch { /* keep HTTP status */ }
          err = {
            status: res.status, message: msg,
            key_gated: res.status === 401 || res.status === 403
              || msg.includes("PRO API") || msg.includes("API key"),
            endpoint: path,
          };
          // The public tier answers bursts with 401 ("without API key") and
          // then works again after a pause — retry twice with backoff.
          if (!key && (res.status === 401 || res.status === 429) && attempt < 2) {
            await sleep(5000 * (attempt + 1));
            continue;
          }
          break;
        }
        data = await res.json();
        err = null;
        break;
      } catch (e) {
        err = { status: 0, message: String(e && e.message ? e.message : e), key_gated: false, endpoint: path };
        break;
      }
    }
    cgLastAt = Date.now();
    return { data, error: err };
  });
  // Keep the queue alive even if one call throws.
  cgQueue = run.then(() => undefined, () => undefined);
  const out = await run;
  if (!out.error) cache.set(url, { at: now, data: out.data });
  return out;
}

export async function sol_rpc(method, params) {
  try {
    const res = await fetch(SOLANA_RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(20000),
    });
    const payload = await res.json();
    if (payload && payload.error) return { result: null, error: String(payload.error.message || payload.error) };
    return { result: payload ? payload.result : null, error: null };
  } catch (e) {
    return { result: null, error: String(e && e.message ? e.message : e) };
  }
}

export async function mint_authority(mint) {
  const { result, error } = await sol_rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  if (error || !result || !result.value) {
    return { checked: false, error: error || "account not found" };
  }
  const info = result.value.data.parsed.info;
  return {
    checked: true,
    mint_authority: info.mintAuthority ?? null,
    freeze_authority: info.freezeAuthority ?? null,
    decimals: info.decimals,
    supply: info.supply,
    program: result.value.owner,
  };
}

// ---------------------------------------------------------------- token data
export async function fetch_token_core(mint) {
  const { data, error } = await cg_get(`/onchain/networks/solana/tokens/${mint}`);
  if (error) {
    return { core: {}, gaps: [{ endpoint: "/onchain/networks/solana/tokens/{mint}", reason: error.message, key_gated: error.key_gated }] };
  }
  const a = (data?.data?.attributes) || {};
  const rel = (data?.data?.relationships) || {};
  const core = {
    mint, name: a.name, symbol: a.symbol, decimals: a.decimals,
    price_usd: f(a.price_usd),
    fdv_usd: f(a.fdv_usd),
    market_cap_usd: f(a.market_cap_usd),
    volume_24h_usd: f(a.volume_usd?.h24),
    total_supply: f(a.normalized_total_supply),
    coingecko_coin_id: a.coingecko_coin_id,
    image_url: a.image_url,
    top_pool_ids: ((rel.top_pools?.data) || []).map((p) => String(p.id || "").replace("solana_", "")),
  };
  return { core, gaps: [] };
}

function pool_attrs(p) {
  const a = p.attributes || {};
  const chg = a.price_change_percentage || {};
  const txn = a.transactions || {};
  return {
    address: a.address,
    name: a.name,
    dex: (a.dex && typeof a.dex === "object") ? a.dex.name : a.dex_id,
    reserve_usd: f(a.reserve_in_usd),
    fdv_usd: f(a.fdv_usd),
    market_cap_usd: f(a.market_cap_usd),
    created_at: a.pool_created_at,
    price_change: Object.fromEntries(Object.entries(chg).map(([k, v]) => [k, f(v)])),
    txns_24h: txn.h24 || {},
    volume_24h_usd: f(a.volume_usd?.h24),
    base_token: String(((p.relationships?.base_token?.data?.id) || "").replace("solana_", "")),
  };
}

export async function fetch_top_pool(mint, core) {
  const { data: pools, error } = await cg_get(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 });
  if (!error && pools && pools.data && pools.data.length) {
    return { pool: pool_attrs(pools.data[0]), error: null };
  }
  if (core.top_pool_ids && core.top_pool_ids.length) {
    const { data: pool, error: perr } = await cg_get(`/onchain/networks/solana/pools/${core.top_pool_ids[0]}`);
    if (!perr && pool && pool.data) return { pool: pool_attrs(pool.data), error: null };
    return { pool: null, error: perr || error };
  }
  return { pool: null, error: error || { message: "no top pools returned" } };
}

export async function fetch_token_info(mint) {
  const { data, error } = await cg_get(`/onchain/networks/solana/tokens/${mint}/info`);
  if (error) return { info: null, error };
  return { info: (data?.data?.attributes) || null, error: null };
}

export async function fetch_coin_market(coin_id) {
  const { data, error } = await cg_get(`/coins/${coin_id}`, {
    localization: "false", tickers: "false", market_data: "true",
    community_data: "false", developer_data: "false", sparkline: "false",
  });
  const out = {};
  if (!error && data) {
    const md = data.market_data || {};
    out.market_cap_rank = data.market_cap_rank;
    out.categories = data.categories || [];
    out.price_usd = f(md.current_price?.usd);
    out.change_24h_pct = f(md.price_change_percentage_24h_in_currency?.usd);
    out.change_7d_pct = f(md.price_change_percentage_7d_in_currency?.usd);
    out.ath_usd = f(md.ath?.usd);
    out.atl_usd = f(md.atl?.usd);
    out.total_volume_usd = (typeof md.total_volume === "object" && md.total_volume) ? f(md.total_volume.usd) : null;
  }
  const { data: hist, error: herr } = await cg_get(`/coins/${coin_id}/market_chart`, { vs_currency: "usd", days: "7" });
  let points = [];
  if (!herr && hist) {
    const prices = hist.prices || [];
    const step = Math.max(1, Math.floor(prices.length / 28));
    points = prices.filter((_, i) => i % step === 0).map((p) => [p[0], p[1]]);
  }
  return { market: out, points, error };
}

export async function resolve_query(q) {
  const query = (q || "").trim();
  if (B58.test(query)) return { resolved: { mint: query, via: "mint address" }, error: null };
  const { data, error } = await cg_get("/search", { query });
  if (error) return { resolved: null, error };
  for (const c of (data?.coins) || []) {
    if ((c.symbol || "").toLowerCase() === query.toLowerCase()
      || (c.name || "").toLowerCase() === query.toLowerCase()) {
      const { data: coin, error: cerr } = await cg_get(`/coins/${c.id}`, {
        localization: "false", tickers: "false", market_data: "false",
        community_data: "false", developer_data: "false",
      });
      const mint = (!cerr && coin) ? (coin.platforms || {}).solana : null;
      if (mint) return { resolved: { mint, via: `ticker ${query} -> ${c.id}`, coin_id: c.id }, error: null };
      return {
        resolved: {
          mint: null, via: `ticker ${query} -> ${c.id}`, coin_id: c.id,
          note: "CoinGecko lists this coin but with no Solana contract address — memo uses CEX/coin market data only.",
        },
        error: null,
      };
    }
  }
  return { resolved: null, error: { message: `No coin matching '${query}' found in CoinGecko search.` } };
}

// ---------------------------------------------------------------- risk score
// Deterministic 0-100 score, ported exactly from server.py risk_score().
// NOTE: server.py deducts 5 when the top pool is <168h old (7 days); the
// PLAN/CHECKPOINT paraphrase "<7h" is a typo in those docs, not in the code.
export function risk_score(core, pool, authority, holders_top10_pct) {
  let score = 100;
  const reasons = [];
  const deduct = (n, reason) => { score -= n; reasons.push({ deduction: n, reason }); };

  if (authority && authority.checked) {
    if (authority.mint_authority) {
      deduct(35, "Mint authority is still live — new supply can be minted at any time.");
    } else {
      reasons.push({ deduction: 0, reason: "Mint authority is renounced (null) — no new supply can be minted." });
    }
    if (authority.freeze_authority) {
      deduct(15, "Freeze authority is still live — holders' tokens can be frozen.");
    }
  } else {
    deduct(5, "Mint/freeze authority could not be verified onchain (Solana RPC unavailable).");
  }
  const liq = pool ? pool.reserve_usd : null;
  if (liq !== null && liq !== undefined) {
    if (liq < 10000) deduct(25, `Top-pool liquidity is only $${Number(liq).toLocaleString(undefined, { maximumFractionDigits: 0 })} — thin, easy to move and hard to exit.`);
    else if (liq < 50000) deduct(15, `Top-pool liquidity is $${Number(liq).toLocaleString(undefined, { maximumFractionDigits: 0 })} — thin for its size.`);
    else if (liq < 200000) deduct(5, `Top-pool liquidity is $${Number(liq).toLocaleString(undefined, { maximumFractionDigits: 0 })} — modest.`);
  } else {
    deduct(5, "Top-pool liquidity unknown (pool detail needs a CoinGecko API key).");
  }
  const created = pool ? pool.created_at : null;
  if (created) {
    const age_h = (Date.now() - parseTs(created)) / 3600000;
    if (age_h < 24) deduct(10, `Top pool is only ${age_h.toFixed(1)}h old — brand-new pool.`);
    else if (age_h < 168) deduct(5, `Top pool is ${(age_h / 24).toFixed(1)} days old — very young.`);
  }
  if (holders_top10_pct !== null && holders_top10_pct !== undefined && holders_top10_pct > 50) {
    deduct(15, `Top 10 holders own ${Number(holders_top10_pct).toFixed(1)}% of supply.`);
  }
  const chg = pool?.price_change?.h24;
  if (chg !== null && chg !== undefined && Math.abs(chg) > 50) {
    deduct(5, `24h price move is ${chg > 0 ? "+" : ""}${Number(chg).toFixed(1)}% — extreme volatility.`);
  }
  score = Math.max(0, Math.min(100, score));
  const verdict = score >= 80 ? "Low" : score >= 60 ? "Moderate" : score >= 40 ? "Elevated" : "High";
  let confidence;
  if (pool && authority && authority.checked) confidence = "high";
  else if (authority && authority.checked && core && core.price_usd) confidence = "medium — top-pool liquidity/age unknown without a key";
  else confidence = "low — key figures missing, see data gaps";
  return { score, verdict: verdict + " risk", confidence, reasons };
}

// ---------------------------------------------------------------- builders
export async function build_memo(query) {
  const { resolved, error: rerr } = await resolve_query(query);
  if (rerr) return { ok: false, query, error: rerr.message || rerr, mode: "live", key_present: hasCoinGeckoKey() };
  const mint = resolved.mint;
  const sources = [];
  const gaps = [];
  const memo = {
    ok: true, query, mode: "live", key_present: hasCoinGeckoKey(),
    resolved_via: resolved.via, generated_at: isoNow(), sources, data_gaps: gaps,
  };
  if (resolved.note) gaps.push({ endpoint: "coin platforms", reason: resolved.note, key_gated: false });
  if (!mint) {
    const coin_id = resolved.coin_id;
    const { market, points } = coin_id ? await fetch_coin_market(coin_id) : { market: {}, points: [] };
    memo.mint = null;
    memo.coin_id = coin_id;
    memo.market = market;
    memo.history_7d = points;
    memo.risk = { score: null, verdict: "Not scored", reasons: [{ deduction: 0, reason: "No Solana mint address — onchain checks do not apply." }] };
    sources.push(source("Coin market data", `/coins/${coin_id}`));
    return memo;
  }
  const { core, gaps: cgaps } = await fetch_token_core(mint);
  gaps.push(...cgaps);
  memo.mint = mint;
  memo.token = core;
  sources.push(source("Onchain token (price, FDV, volume)", "/onchain/networks/solana/tokens/{mint}",
    `https://www.coingecko.com/en/coins/${core.coingecko_coin_id || ""}`));
  const coin_id = core.coingecko_coin_id || resolved.coin_id || KNOWN_MINTS[mint];
  if (!core.price_usd && coin_id) {
    const { data: sp, error: sperr } = await cg_get("/simple/price", {
      ids: coin_id, vs_currencies: "usd", include_24hr_change: "true",
      include_market_cap: "true", include_24hr_vol: "true",
    });
    if (!sperr && sp && sp[coin_id]) {
      const row = sp[coin_id];
      core.price_usd = f(row.usd);
      core.market_cap_usd = f(row.usd_market_cap);
      core.volume_24h_usd = f(row.usd_24h_vol);
      core.change_24h_pct = f(row.usd_24h_change);
      core.symbol = core.symbol || coin_id.toUpperCase();
      sources.push(source("Simple price (fallback, public)", "/simple/price?ids=" + coin_id));
    }
  }
  memo.coin_id = coin_id;
  const { pool, error: perr } = await fetch_top_pool(mint, core);
  memo.top_pool = pool;
  if (pool) sources.push(source("Top pool (liquidity, age, price changes)", "/onchain/networks/solana/tokens/{mint}/pools"));
  else if (perr) gaps.push({ endpoint: "/onchain/networks/solana/tokens/{mint}/pools", reason: perr.message, key_gated: perr.key_gated });
  const authority = await mint_authority(mint);
  memo.authority = authority;
  sources.push(source("Mint/freeze authority (onchain)", "Solana RPC getAccountInfo", `https://solscan.io/token/${mint}`));
  let holders_top10 = null;
  const { info, error: ierr } = await fetch_token_info(mint);
  memo.token_info = info;
  if (info) {
    sources.push(source("Token info (holders, security, links)", "/onchain/networks/solana/tokens/{mint}/info"));
    const holders = info.holders;
    if (holders && typeof holders === "object" && !Array.isArray(holders)) {
      const dist = holders.distribution_percentage || {};
      holders_top10 = f(dist.top_10);
    } else if (Array.isArray(holders) && holders.length) {
      try { holders_top10 = holders.slice(0, 10).reduce((s, h) => s + Number(h.percentage || 0), 0); } catch { holders_top10 = null; }
    } else {
      const top = info.top_holders || [];
      if (Array.isArray(top) && top.length) {
        try { holders_top10 = top.slice(0, 10).reduce((s, h) => s + Number(h.percentage || 0), 0); } catch { holders_top10 = null; }
      }
    }
  } else if (ierr) {
    gaps.push({ endpoint: "/onchain/networks/solana/tokens/{mint}/info", reason: ierr.message, key_gated: ierr.key_gated });
  }
  memo.holders_top10_pct = holders_top10;
  if (coin_id) {
    const { market, points } = await fetch_coin_market(coin_id);
    memo.market = market;
    memo.history_7d = points;
    sources.push(source("Coin market data + 7d history", `/coins/${coin_id}`));
    const cats = market.categories || [];
    memo.comparables = [];
    for (const cat of cats.slice(0, 4)) {
      const slug = cat.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const { data: comp } = await cg_get("/coins/markets", {
        vs_currency: "usd", category: slug, order: "market_cap_desc",
        per_page: 4, page: 1, sparkline: "false", price_change_percentage: "24h",
      });
      if (Array.isArray(comp) && comp.length) {
        memo.comparables = comp.map((c) => ({
          id: c.id, symbol: (c.symbol || "").toUpperCase(), price_usd: c.current_price,
          change_24h_pct: c.price_change_percentage_24h, market_cap_usd: c.market_cap,
        }));
        sources.push(source(`Same-category comparables (${cat})`, "/coins/markets?category=" + slug));
        break;
      }
    }
  }
  memo.risk = risk_score(core, pool, authority, holders_top10);
  return memo;
}

export async function build_scout(min_liquidity = 5000, max_age_hours = 48, limit = 10) {
  const out = {
    ok: true, mode: "live", key_present: hasCoinGeckoKey(), generated_at: isoNow(),
    filters: { min_liquidity_usd: min_liquidity, max_age_hours, limit },
    passed: [], dropped: [], data_gaps: [], sources: [],
  };
  let pools = [];
  if (hasCoinGeckoKey()) {
    const { data, error } = await cg_get("/onchain/pools/megafilter", {
      include: "base_token,quote_token", networks: "solana",
      pool_created_hour_max: max_age_hours, reserve_in_usd_min: min_liquidity,
      page: 1, limit: 20,
    });
    pools = (!error && data) ? (data.data || []) : [];
    out.sources.push(source("Megafilter (new pools, Analyst plan)", "/onchain/pools/megafilter?networks=solana"));
    if (error) {
      out.data_gaps.push({ endpoint: "megafilter", reason: error.message, key_gated: error.key_gated });
      const fb = await cg_get("/onchain/networks/solana/new_pools", { page: 1 });
      pools = (!fb.error && fb.data) ? (fb.data.data || []) : [];
      out.sources.push(source("New pools (public fallback)", "/onchain/networks/solana/new_pools"));
    }
  } else {
    const { data, error } = await cg_get("/onchain/networks/solana/new_pools", { page: 1 });
    pools = (!error && data) ? (data.data || []) : [];
    out.sources.push(source("New pools (public, no key needed)", "/onchain/networks/solana/new_pools"));
    if (error) { out.ok = false; out.error = error.message; return out; }
  }
  const now = Date.now();
  let checked = 0;
  for (const p of pools) {
    if (out.passed.length >= limit && checked >= limit * 2) break;
    const a = p.attributes || {};
    const rel = p.relationships || {};
    const base_id = (rel.base_token?.data?.id) || "";
    const mint = base_id.replace("solana_", "");
    const created = a.pool_created_at;
    const age_h = created ? (now - parseTs(created)) / 3600000 : null;
    let liq = f(a.reserve_in_usd);
    if (liq === null) liq = f(a.fdv_usd);
    const item = {
      pool: a.address, name: a.name, mint: mint || null,
      price_usd: f(a.base_token_price_usd), fdv_usd: f(a.fdv_usd),
      liquidity_usd: liq, age_hours: age_h !== null ? Math.round(age_h * 10) / 10 : null,
      created_at: created,
    };
    if (age_h !== null && age_h > max_age_hours) continue;
    if (liq !== null && liq < min_liquidity) {
      item.drop_reason = `Liquidity $${Number(liq).toLocaleString(undefined, { maximumFractionDigits: 0 })} below $${Number(min_liquidity).toLocaleString(undefined, { maximumFractionDigits: 0 })} floor.`;
      out.dropped.push(item);
      continue;
    }
    if (mint && checked < 12) {
      checked += 1;
      const auth = await mint_authority(mint);
      item.mint_authority = auth.mint_authority;
      item.freeze_authority = auth.freeze_authority;
      if (auth.checked && auth.mint_authority) {
        item.drop_reason = "Mint authority still live.";
        out.dropped.push(item);
        continue;
      }
      if (auth.checked && auth.freeze_authority) {
        item.drop_reason = "Freeze authority still live.";
        out.dropped.push(item);
        continue;
      }
    }
    out.passed.push(item);
  }
  out.sources.push(source("Mint/freeze authority (onchain)", "Solana RPC getAccountInfo"));
  return out;
}

export async function build_why_moved(query) {
  const memo = await build_memo(query);
  if (!memo.ok) return memo;
  const pool = memo.top_pool || {};
  let chg = pool.price_change?.h24 ?? null;
  if (chg === null) chg = memo.market?.change_24h_pct ?? null;
  if (chg === null) chg = memo.token?.change_24h_pct ?? null;
  const out = {
    ok: true, query, mode: "live", key_present: hasCoinGeckoKey(),
    change_24h_pct: chg, memo,
    sources: [...(memo.sources || [])], data_gaps: [...(memo.data_gaps || [])],
    explanation: [], context: {},
  };
  const { data: trend, error: terr } = await cg_get("/search/trending");
  if (!terr && trend) {
    out.context.trending = (trend.coins || []).slice(0, 10).map((c) => ({
      id: c.item.id, symbol: c.item.symbol, rank: c.item.market_cap_rank,
    }));
    out.sources.push(source("Trending coins", "/search/trending"));
  }
  if (hasCoinGeckoKey()) {
    const { data: gl, error: gerr } = await cg_get("/coins/top_gainers_losers", { vs_currency: "usd", duration: "24h" });
    if (!gerr && gl) {
      out.context.top_gainers_24h = (gl.top_gainers || []).slice(0, 5).map((c) => ({
        id: c.id, symbol: (c.symbol || "").toUpperCase(), change_pct: c.usd_24h_change,
      }));
      out.sources.push(source("Top gainers/losers 24h (Pro)", "/coins/top_gainers_losers"));
    } else {
      out.data_gaps.push({ endpoint: "/coins/top_gainers_losers", reason: (gerr || {}).message, key_gated: true });
    }
  } else {
    out.data_gaps.push({
      endpoint: "/coins/top_gainers_losers",
      reason: "Pro-only endpoint — needs a CoinGecko API key.", key_gated: true,
    });
  }
  const ex = out.explanation;
  if (chg === null || chg === undefined) {
    ex.push("No 24h price-change figure was available from CoinGecko, so no move can be explained — insufficient data.");
  } else if (Math.abs(chg) < 5) {
    ex.push(`24h move is only ${chg > 0 ? "+" : ""}${Number(chg).toFixed(1)}% — no sharp move to explain.`);
  } else {
    const direction = chg > 0 ? "up" : "down";
    ex.push(`Price moved ${chg > 0 ? "+" : ""}${Number(chg).toFixed(1)}% in 24h (${direction}).`);
    const vol = memo.token?.volume_24h_usd;
    const liq = pool.reserve_usd;
    if (vol && liq) {
      ex.push(`24h volume $${Number(vol).toLocaleString(undefined, { maximumFractionDigits: 0 })} against top-pool liquidity $${Number(liq).toLocaleString(undefined, { maximumFractionDigits: 0 })} (volume/liquidity ${(vol / liq).toFixed(2)}x) — ${vol / liq > 1 ? "heavy trading for the pool size" : "thin trading for the pool size"}.`);
    }
    const txns = pool.txns_24h || {};
    if (txns && (txns.buys !== undefined || txns.sells !== undefined)) {
      ex.push(`Top pool saw ${txns.buys || 0} buys / ${txns.sells || 0} sells in 24h.`);
    }
    const trending = out.context.trending || [];
    const sym = memo.token?.symbol || "";
    if (trending.some((t) => (t.symbol || "").toLowerCase() === (sym || "").toLowerCase())) {
      ex.push(`${sym} is in CoinGecko's trending list — attention, not necessarily a fundamental driver.`);
    }
    const cats = memo.market?.categories || [];
    if (cats.length) {
      ex.push(`Token category: ${cats.slice(0, 3).join(", ")}. Category-level moves are not separated out here — check the comparables in the memo before attributing the move to the category.`);
    }
    ex.push("No Coin Insights narrative is attached: that endpoint is key-gated and, even with a key, an insight is a summary, not proof of causation.");
  }
  return out;
}

export async function build_wallet(address) {
  if (!B58.test(address || "")) return { ok: false, error: "Not a valid Solana wallet address." };
  const { result, error } = await sol_rpc("getTokenAccountsByOwner", [
    address, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
    { encoding: "jsonParsed" },
  ]);
  if (error || result === null || result === undefined) {
    return { ok: false, error: error || "Solana RPC returned nothing." };
  }
  const holdings = [];
  let total = 0;
  for (const acc of result.value || []) {
    const info = acc.account.data.parsed.info;
    const amt = info.tokenAmount || {};
    const ui = f(amt.uiAmount);
    if (!ui) continue;
    holdings.push({ mint: info.mint, amount: ui, decimals: amt.decimals });
  }
  holdings.sort((a, b) => b.amount - a.amount);
  const top = holdings.slice(0, 15);
  const mints = top.map((h) => h.mint).join(",");
  let prices = {};
  if (mints) {
    const { data, error: perr } = await cg_get(
      `/onchain/simple/networks/solana/token_price/${mints}`,
      { include_24hr_price_change: "true" },
    );
    if (!perr && data) {
      const attrs = (data.data && typeof data.data === "object") ? (data.data.attributes || {}) : {};
      prices = attrs.token_prices || {};
    } else if (perr) {
      prices = { _error: perr.message, _key_gated: perr.key_gated };
    }
  }
  for (const h of top) {
    const p = (prices && typeof prices === "object") ? prices[h.mint] : null;
    if (p && typeof p === "object") {
      h.price_usd = f(p.price_usd);
      h.change_24h_pct = f(p.price_change_percentage_24h);
      if (h.price_usd) { h.value_usd = h.amount * h.price_usd; total += h.value_usd; }
    } else {
      h.price_usd = null;
    }
  }
  return {
    ok: true, address, holdings: top,
    total_value_usd: total ? Math.round(total * 100) / 100 : null,
    priced_holdings: top.filter((h) => h.price_usd).length,
    price_note: "Token prices via CoinGecko onchain simple price. Unpriced holdings are shown with amount only — no value is invented for them.",
    sources: [
      source("Token accounts (onchain)", "Solana RPC getTokenAccountsByOwner"),
      source("Token prices", "/onchain/simple/networks/solana/token_price/{mints}"),
    ],
  };
}

// ---------------------------------------------------------------- renderers
// HTML strings ported from static/index.html of the TailScout MVP. Only the
// simple classes the UI agent's stylesheet provides: card, stat, grid, table,
// pill good/warn/bad, gauge, banner, mut, examples.
function sourcesHtml(d) {
  if (!d.sources?.length) return "";
  return `<h3>Sources — every figure traces to one of these</h3><ul>`
    + d.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a> <span class="mut">${esc(s.endpoint)}</span></li>`).join("") + `</ul>`;
}
function gapsHtml(d) {
  if (!d.data_gaps?.length) return "";
  return `<h3>Data gaps (what we could not fetch, and why)</h3><ul>`
    + d.data_gaps.map((g) => `<li>${esc(g.endpoint)} — ${esc(g.reason)}${g.key_gated ? " <b>(needs a CoinGecko API key)</b>" : ""}</li>`).join("") + `</ul>`;
}
function spark(points) {
  if (!points?.length) return "";
  const vals = points.map((p) => p[1]);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const w = 560, h = 90;
  const xy = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - 6 - ((p[1] - mn) / ((mx - mn) || 1)) * (h - 12)}`).join(" ");
  return `<h3>Price — last 7 days</h3><svg viewBox="0 0 ${w} ${h}" width="100%" height="90"><polyline points="${xy}" fill="none" stroke-width="2"/></svg>`;
}
function riskHtml(r) {
  if (!r) return "";
  if (r.score === null || r.score === undefined) return `<p><b>Risk:</b> ${esc(r.verdict)}</p>`;
  const cls = r.score >= 80 ? "good" : r.score >= 60 ? "warn" : "bad";
  return `<h3>Risk score: ${r.score}/100 <span class="pill ${cls}">${esc(r.verdict)}</span></h3>
    ${r.confidence ? `<p class="mut">Confidence: ${esc(r.confidence)}</p>` : ""}
    <div class="gauge"><i style="width:${r.score}%"></i></div>
    <ul>${r.reasons.map((x) => `<li>${x.deduction ? `<b>−${x.deduction}</b> — ` : ""}${esc(x.reason)}</li>`).join("")}</ul>`;
}
export function renderMemo(d) {
  if (!d || !d.ok) return `<div class="card"><b>Error:</b> ${esc((d && (d.error || d.reason)) || "unknown")}</div>`;
  const t = d.token || {}, p = d.top_pool || {}, m = d.market || {};
  const age = p.created_at ? ((Date.now() - new Date(p.created_at)) / 3600000).toFixed(1) + "h" : "—";
  return `<div class="card"><h2>${esc(t.symbol || d.query)} ${t.name ? "— " + esc(t.name) : ""}</h2>
    <p class="mut">Mint: <code>${esc(d.mint || "—")}</code> · Resolved via: ${esc(d.resolved_via || "—")} · Generated ${esc(d.generated_at || "")} · ${d.key_present ? "CoinGecko Pro key in use" : "Public demo API (no key) — some endpoints unavailable, see data gaps"}</p>
    <div class="grid">
      <div class="stat"><b>${fmt$(t.price_usd ?? m.price_usd)}</b><span>Price (USD)</span></div>
      <div class="stat"><b>${fmtPct((p.price_change || {}).h24 ?? m.change_24h_pct)}</b><span>24h change</span></div>
      <div class="stat"><b>${fmt$(t.fdv_usd)}</b><span>Fully diluted valuation</span></div>
      <div class="stat"><b>${fmt$(t.volume_24h_usd)}</b><span>24h volume</span></div>
      <div class="stat"><b>${fmt$(p.reserve_usd)}</b><span>Top-pool liquidity</span></div>
      <div class="stat"><b>${esc(age)}</b><span>Top-pool age</span></div>
    </div>
    ${spark(d.history_7d)}
    ${riskHtml(d.risk)}
    <h3>Security — verified onchain</h3>
    <table><tr><th>Check</th><th>Result</th></tr>
      <tr><td>Mint authority</td><td>${d.authority?.checked ? (d.authority.mint_authority ? `<span class="pill bad">LIVE — ${esc(d.authority.mint_authority)}</span>` : '<span class="pill good">Renounced (null)</span>') : "Not verified — " + esc(d.authority?.error || "")}</td></tr>
      <tr><td>Freeze authority</td><td>${d.authority?.checked ? (d.authority.freeze_authority ? '<span class="pill bad">LIVE</span>' : '<span class="pill good">Renounced (null)</span>') : "Not verified"}</td></tr>
      <tr><td>Top 10 holders</td><td>${d.holders_top10_pct != null ? Number(d.holders_top10_pct).toFixed(1) + "% of supply" : "Unavailable without a CoinGecko API key"}</td></tr>
    </table>
    ${d.comparables?.length ? `<h3>Same-category comparables</h3><table><tr><th>Token</th><th>Price</th><th>24h</th><th>Market cap</th></tr>${d.comparables.map((c) => `<tr><td>${esc(c.symbol)}</td><td>${fmt$(c.price_usd)}</td><td>${fmtPct(c.change_24h_pct)}</td><td>${fmt$(c.market_cap_usd)}</td></tr>`).join("")}</table>` : ""}
    ${sourcesHtml(d)}${gapsHtml(d)}
    <p><a href="https://solscan.io/token/${esc(d.mint || "")}" target="_blank" rel="noopener">View on Solscan</a></p>
    <p class="mut">Data by CoinGecko API</p>
  </div>`;
}
export function renderScout(d) {
  if (!d || !d.ok) return `<div class="card"><b>Error:</b> ${esc((d && (d.error || d.reason)) || "unknown")}</div>`;
  const row = (x) => `<tr><td>${esc(x.name || x.mint || "")}<br><span class="mut">${esc(x.mint || "")}</span></td><td>${fmt$(x.price_usd)}</td><td>${fmt$(x.liquidity_usd)}</td><td>${x.age_hours ?? "—"}h</td><td>${x.drop_reason ? esc(x.drop_reason) : (x.mint_authority ? '<span class="pill bad">mint live</span>' : '<span class="pill good">mint renounced</span>')}</td></tr>`;
  return `<div class="card"><h2>Scout brief — newest Solana pools</h2>
    <p class="mut">Filters: liquidity ≥ $${Number(d.filters.min_liquidity_usd).toLocaleString()}, age ≤ ${d.filters.max_age_hours}h · ${d.key_present ? "Megafilter (Analyst plan)" : "Public new-pools feed (no key)"}</p>
    <h3>Passed (${d.passed.length})</h3>
    ${d.passed.length ? `<table><tr><th>Pool / token</th><th>Price</th><th>Liquidity</th><th>Age</th><th>Authority</th></tr>${d.passed.map(row).join("")}</table>` : "<p>No pools passed the filters.</p>"}
    <h3>Dropped (${d.dropped.length}) — with reasons</h3>
    ${d.dropped.length ? `<table><tr><th>Pool / token</th><th>Price</th><th>Liquidity</th><th>Age</th><th>Why dropped</th></tr>${d.dropped.map(row).join("")}</table>` : "<p>Nothing dropped.</p>"}
    ${sourcesHtml(d)}${gapsHtml(d)}
    <p class="mut">Data by CoinGecko API</p></div>`;
}
export function renderWhy(d) {
  if (!d || !d.ok) return `<div class="card"><b>Error:</b> ${esc((d && (d.error || d.reason)) || "unknown")}</div>`;
  return `<div class="card"><h2>Why did it move? — ${esc((d.memo.token || {}).symbol || d.query)}</h2>
    <p>24h change: <b>${fmtPct(d.change_24h_pct)}</b></p>
    <ul>${d.explanation.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>
    ${d.context.trending ? `<h3>Trending on CoinGecko right now</h3><p class="mut">${d.context.trending.map((t) => esc(t.symbol)).join(" · ")}</p>` : ""}
    ${d.context.top_gainers_24h ? `<h3>Top gainers 24h</h3><p class="mut">${d.context.top_gainers_24h.map((t) => esc(t.symbol) + " " + fmtPct(t.change_pct)).join(" · ")}</p>` : ""}
    ${sourcesHtml(d)}${gapsHtml(d)}
    <p class="mut">Data by CoinGecko API</p></div>${renderMemo(d.memo)}`;
}
export function renderWallet(d) {
  if (!d || !d.ok) return `<div class="card"><b>Error:</b> ${esc((d && (d.error || d.reason)) || "unknown")}</div>`;
  return `<div class="card"><h2>Wallet holdings</h2>
    <p class="mut">Address: <code>${esc(d.address)}</code> · ${d.priced_holdings}/${d.holdings.length} holdings priced · Total (priced only): <b>${fmt$(d.total_value_usd)}</b></p>
    <p class="mut">${esc(d.price_note)}</p>
    <table><tr><th>Mint</th><th>Amount</th><th>Price</th><th>24h</th><th>Value</th></tr>
    ${d.holdings.map((h) => `<tr><td><code>${esc(h.mint.slice(0, 8))}…${esc(h.mint.slice(-4))}</code></td><td>${Number(h.amount).toLocaleString()}</td><td>${fmt$(h.price_usd)}</td><td>${fmtPct(h.change_24h_pct)}</td><td>${fmt$(h.value_usd)}</td></tr>`).join("")}</table>
    ${sourcesHtml(d)}
    <p class="mut">Data by CoinGecko API</p></div>`;
}

// ---------------------------------------------------------------- App.page
// The single page object site-actions.js and the page's own buttons share.
// Methods validate input and refuse with {ok:false, reason} without changing
// anything; they never touch the DOM (handlers render). State is plain JSON.
const state = { tab: "memo", key_present: hasCoinGeckoKey(), last_kind: null, last_result: null };
function remember(kind, result) {
  state.last_kind = kind;
  state.last_result = result;
  state.key_present = hasCoinGeckoKey();
  return result;
}
function badReason(reason) { return { ok: false, reason }; }
function validMint(mint) {
  if (typeof mint !== "string" || !B58.test(mint.trim())) {
    return badReason("Pass a Solana mint address (base58, 32–44 characters).");
  }
  return null;
}

export const page = {
  getState() {
    return {
      tab: state.tab,
      key_present: hasCoinGeckoKey(),
      coingecko_base: getSettings().coingecko_base,
      solana_rpc: SOLANA_RPC_URL,
      last_kind: state.last_kind,
      last_result: state.last_result,
      attribution: "Data by CoinGecko API",
    };
  },
  getSettings() { return getSettings(); },
  setCoinGeckoKey(key) {
    const out = setCoinGeckoKey(key);
    if (out.ok) state.key_present = true;
    return out;
  },
  clearCoinGeckoKey() {
    const out = clearCoinGeckoKey();
    state.key_present = false;
    return out;
  },
  async getTokenMemo(query) {
    if (typeof query !== "string" || !query.trim() || query.trim().length > 128) {
      return badReason("Pass a token mint address or ticker, up to 128 characters.");
    }
    return remember("memo", await build_memo(query.trim()));
  },
  async getTokenPools(mint) {
    const bad = validMint(mint);
    if (bad) return bad;
    const { pool, error } = await fetch_top_pool(mint.trim(), { top_pool_ids: [] });
    // fetch_top_pool's list call is the pools list; without a key the list
    // 401s and there is no top-pool id to fall back to, so report it.
    if (error) return remember("pools", { ok: false, reason: error.message, key_gated: !!error.key_gated, endpoint: error.endpoint || "/onchain/networks/solana/tokens/{mint}/pools" });
    return remember("pools", { ok: true, mint: mint.trim(), top_pool: pool });
  },
  async getTokenHolders(mint) {
    const bad = validMint(mint);
    if (bad) return bad;
    const { info, error } = await fetch_token_info(mint.trim());
    if (error) return remember("holders", { ok: false, reason: error.message, key_gated: !!error.key_gated, endpoint: error.endpoint || "/onchain/networks/solana/tokens/{mint}/info" });
    let top10 = null;
    if (info) {
      const holders = info.holders;
      if (holders && typeof holders === "object" && !Array.isArray(holders)) top10 = f(holders.distribution_percentage?.top_10);
      else if (Array.isArray(holders) && holders.length) top10 = holders.slice(0, 10).reduce((s, h) => s + Number(h.percentage || 0), 0);
    }
    return remember("holders", { ok: true, mint: mint.trim(), holders_top10_pct: top10, token_info: info });
  },
  async checkMintAuthority(mint) {
    const bad = validMint(mint);
    if (bad) return bad;
    const auth = await mint_authority(mint.trim());
    if (!auth.checked) return remember("authority", { ok: false, reason: auth.error || "Mint authority could not be verified onchain.", checked: false });
    return remember("authority", { ok: true, mint: mint.trim(), ...auth });
  },
  async getNewPools(pageNum = 1) {
    const p = Number(pageNum);
    if (!Number.isInteger(p) || p < 1 || p > 10) return badReason("Page must be an integer from 1 to 10.");
    const { data, error } = await cg_get("/onchain/networks/solana/new_pools", { page: p });
    if (error) return remember("new_pools", { ok: false, reason: error.message, key_gated: !!error.key_gated });
    return remember("new_pools", { ok: true, page: p, pools: data?.data || [] });
  },
  async getPoolScreen(opts = {}) {
    const minLiq = opts.min_liquidity_usd === undefined ? 5000 : Number(opts.min_liquidity_usd);
    const maxAge = opts.max_age_hours === undefined ? 48 : Number(opts.max_age_hours);
    const limit = opts.limit === undefined ? 10 : Number(opts.limit);
    if (!Number.isFinite(minLiq) || minLiq < 0 || minLiq > 100000000) return badReason("min_liquidity_usd must be between 0 and 100000000.");
    if (!Number.isFinite(maxAge) || maxAge < 1 || maxAge > 720) return badReason("max_age_hours must be between 1 and 720.");
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) return badReason("limit must be an integer from 1 to 20.");
    return remember("scout", await build_scout(minLiq, maxAge, limit));
  },
  async getPriceHistory(coinIdOrMint) {
    if (typeof coinIdOrMint !== "string" || !coinIdOrMint.trim() || coinIdOrMint.trim().length > 128) {
      return badReason("Pass a CoinGecko coin id or a Solana mint address.");
    }
    const q = coinIdOrMint.trim();
    let coin_id = q;
    if (B58.test(q)) {
      const { resolved, error } = await resolve_query(q);
      if (error || !resolved || !resolved.coin_id) {
        return badReason("Could not resolve that mint to a CoinGecko coin id for price history.");
      }
      coin_id = resolved.coin_id;
    }
    const { market, points, error } = await fetch_coin_market(coin_id);
    if (error && !points.length && !Object.keys(market).length) {
      return remember("history", { ok: false, reason: error.message, key_gated: !!error.key_gated });
    }
    return remember("history", { ok: true, coin_id, market, points_7d: points });
  },
  async getMarketContext(coinId, category) {
    if (typeof coinId !== "string" || !coinId.trim() || coinId.trim().length > 128) {
      return badReason("Pass a CoinGecko coin id.");
    }
    if (category !== undefined && (typeof category !== "string" || category.length > 80)) {
      return badReason("Category must be a string up to 80 characters.");
    }
    const id = coinId.trim();
    const out = { ok: true, coin_id: id, trending: [], top_gainers_24h: [], comparables: [], data_gaps: [] };
    const { data: trend, error: terr } = await cg_get("/search/trending");
    if (!terr && trend) {
      out.trending = (trend.coins || []).slice(0, 10).map((c) => ({ id: c.item.id, symbol: c.item.symbol, rank: c.item.market_cap_rank }));
    }
    if (hasCoinGeckoKey()) {
      const { data: gl, error: gerr } = await cg_get("/coins/top_gainers_losers", { vs_currency: "usd", duration: "24h" });
      if (!gerr && gl) out.top_gainers_24h = (gl.top_gainers || []).slice(0, 5).map((c) => ({ id: c.id, symbol: (c.symbol || "").toUpperCase(), change_pct: c.usd_24h_change }));
      else out.data_gaps.push({ endpoint: "/coins/top_gainers_losers", reason: (gerr || {}).message, key_gated: true });
    } else {
      out.data_gaps.push({ endpoint: "/coins/top_gainers_losers", reason: "Pro-only endpoint — needs a CoinGecko API key.", key_gated: true });
    }
    let slug = category ? category.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "";
    if (!slug) {
      const { market } = await fetch_coin_market(id);
      const cats = market.categories || [];
      if (cats.length) slug = cats[0].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    }
    if (slug) {
      const { data: comp } = await cg_get("/coins/markets", {
        vs_currency: "usd", category: slug, order: "market_cap_desc",
        per_page: 4, page: 1, sparkline: "false", price_change_percentage: "24h",
      });
      if (Array.isArray(comp)) {
        out.comparables = comp.map((c) => ({ id: c.id, symbol: (c.symbol || "").toUpperCase(), price_usd: c.current_price, change_24h_pct: c.price_change_percentage_24h, market_cap_usd: c.market_cap }));
      }
    }
    return remember("market", out);
  },
  async getWalletHoldings(address) {
    if (typeof address !== "string" || !B58.test(address.trim())) {
      return badReason("Pass a valid Solana wallet address (base58, 32–44 characters).");
    }
    return remember("wallet", await build_wallet(address.trim()));
  },
};

export const App = { page };

// ---------------------------------------------------------------- DOM wiring
// Runs only in a browser page that has the app-frame elements (ids fixed by
// the UI agent). Importing this module under Node or in the action bridge
// (no #out element) does nothing here.
function wireDOM() {
  if (typeof document === "undefined") return;
  const out = document.getElementById("out");
  if (!out) return;
  const $ = (id) => document.getElementById(id);
  const tabs = Array.from(document.querySelectorAll("#tabs button[data-tab]"));
  const forms = ["memo", "scout", "why", "wallet"];
  function setTab(name) {
    if (!forms.includes(name)) return;
    state.tab = name;
    tabs.forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    forms.forEach((t) => { const el = $("form-" + t); if (el) el.hidden = t !== name; });
    out.innerHTML = "";
  }
  tabs.forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  document.querySelectorAll(".examples button").forEach((b) => b.addEventListener("click", () => {
    const q = $("q"); if (q) q.value = b.dataset.q || "";
  }));
  async function run(btn, fn, render) {
    if (!btn) return;
    btn.disabled = true;
    out.innerHTML = '<div class="card">Working — fetching live CoinGecko + Solana data…</div>';
    try {
      const d = await fn();
      out.innerHTML = render(d);
    } catch (e) {
      out.innerHTML = `<div class="card"><b>Request failed:</b> ${esc(e && e.message ? e.message : e)}</div>`;
    }
    btn.disabled = false;
  }
  const runMemo = $("run-memo");
  if (runMemo) runMemo.addEventListener("click", (e) => run(e.target, () => page.getTokenMemo($("q") ? $("q").value : ""), renderMemo));
  const runScout = $("run-scout");
  if (runScout) runScout.addEventListener("click", (e) => run(e.target, () => page.getPoolScreen({
    min_liquidity_usd: $("minliq") ? Number($("minliq").value) : 5000,
    max_age_hours: $("maxage") ? Number($("maxage").value) : 48,
  }), renderScout));
  const runWhy = $("run-why");
  if (runWhy) runWhy.addEventListener("click", (e) => run(e.target, () => build_why_moved($("q2") ? $("q2").value : ""), renderWhy));
  const runWallet = $("run-wallet");
  if (runWallet) runWallet.addEventListener("click", (e) => run(e.target, () => page.getWalletHoldings($("addr") ? $("addr").value : ""), renderWallet));
  // Visitor CoinGecko key (settings panel, built by the UI agent).
  const keyInput = $("cg-key");
  const keyStatus = $("cg-key-status");
  function refreshKeyStatus() {
    if (keyStatus) keyStatus.textContent = hasCoinGeckoKey()
      ? "CoinGecko API key saved in this browser — pool detail, holders and megafilter are unlocked."
      : "No CoinGecko API key — public demo API. Pool detail, holders and megafilter are unavailable; see data gaps.";
  }
  const keySave = $("cg-key-save");
  if (keySave) keySave.addEventListener("click", () => {
    const res = page.setCoinGeckoKey(keyInput ? keyInput.value : "");
    if (keyInput) keyInput.value = "";
    if (keyStatus) keyStatus.textContent = res.ok ? "CoinGecko API key saved in this browser." : res.reason;
    refreshKeyStatus();
  });
  const keyClear = $("cg-key-clear");
  if (keyClear) keyClear.addEventListener("click", () => {
    page.clearCoinGeckoKey();
    if (keyInput) keyInput.value = "";
    refreshKeyStatus();
  });
  refreshKeyStatus();
  // Deep-linking: ?tab=&q=&address=&autorun=1 (same contract as the old UI).
  try {
    const p = new URLSearchParams(window.location.search);
    if (p.get("tab")) setTab(p.get("tab"));
    if (p.get("q")) {
      if ($("q")) $("q").value = p.get("q");
      if ($("q2")) $("q2").value = p.get("q");
    }
    if (p.get("address") && $("addr")) $("addr").value = p.get("address");
    if (p.get("autorun") === "1") {
      const btn = { memo: "#run-memo", scout: "#run-scout", why: "#run-why", wallet: "#run-wallet" }[state.tab];
      setTimeout(() => document.querySelector(btn)?.click(), 300);
    }
  } catch { /* deep-link is best-effort */ }
}
wireDOM();
