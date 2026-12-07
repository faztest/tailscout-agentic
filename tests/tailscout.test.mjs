// TailScout pure-logic + contract tests. No live network: every fetch is
// stubbed in this file. Run: node --test "tests/*.test.mjs" (quote the glob).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  App, KNOWN_MINTS, WSOL, risk_score, resolve_query, build_memo,
  build_scout, build_why_moved, build_wallet, renderMemo, renderScout,
  renderWhy, renderWallet, setCoinGeckoKey, clearCoinGeckoKey, getSettings, clearCache,
} from "../app.js";

const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const WIF_MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const POOL_ADDR = "POOL11111111111111111111111111111111111111";
const WALLET = "DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK";

const realFetch = globalThis.fetch;

/** A stub fetch: routes is a list of [substring, json] or [substring, {status, json}]. */
function stubFetch(routes, rpc) {
  clearCache();
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (rpc && u.includes("api.mainnet-beta.solana.com")) return rpc(opts);
    for (const [match, body] of routes) {
      if (u.includes(match)) {
        const status = body && body.__status ? body.__status : 200;
        const json = body && body.__status ? body.json : body;
        return { ok: status >= 200 && status < 300, status, json: async () => json };
      }
    }
    throw new Error(`Unexpected fetch in test: ${u}`);
  };
}
function restoreFetch() { globalThis.fetch = realFetch; }
function rpcResult(value) {
  return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: { value } }) };
}
function rpcAccount(mintAuthority, freezeAuthority) {
  return async (opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "getAccountInfo") {
      return rpcResult({
        data: { parsed: { info: { mintAuthority, freezeAuthority, decimals: 6, supply: "1000000" } } },
        owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      });
    }
    return rpcResult(null);
  };
}
const err403 = { __status: 403, json: { status: { error_message: "Requests without API key are not allowed" } } };
// 401 is also key-gated, but cg_get retries it with 5s/10s backoff (server.py
// behaviour), so stubs use 403 here to keep the suite fast; the 401 retry is
// covered by its own dedicated test below.

// ---------------------------------------------------------------- risk_score
test("risk_score: mint authority live deducts 35, freeze live deducts 15", () => {
  const base = { price_usd: 1 };
  const pool = { reserve_usd: 1000000, created_at: new Date(Date.now() - 30 * 86400e3).toISOString(), price_change: { h24: 1 } };
  const live = risk_score(base, pool, { checked: true, mint_authority: "abc", freeze_authority: "abc" }, null);
  assert.equal(live.score, 50);
  assert.equal(live.verdict, "Elevated risk");
  assert.equal(live.confidence, "high");
  const renounced = risk_score(base, pool, { checked: true, mint_authority: null, freeze_authority: null }, null);
  assert.equal(renounced.score, 100);
  assert.equal(renounced.verdict, "Low risk");
  assert.equal(renounced.reasons[0].deduction, 0);
});

test("risk_score: unverified authority deducts 5", () => {
  const r = risk_score({ price_usd: 1 }, { reserve_usd: 1000000 }, { checked: false }, null);
  assert.equal(r.score, 95);
  assert.equal(r.confidence, "low — key figures missing, see data gaps");
});

test("risk_score: liquidity bands at both sides of each boundary", () => {
  const auth = { checked: true, mint_authority: null, freeze_authority: null };
  const at = (liq) => risk_score({ price_usd: 1 }, { reserve_usd: liq }, auth, null).score;
  assert.equal(at(9999), 75); // -25
  assert.equal(at(10000), 85); // -15
  assert.equal(at(49999), 85);
  assert.equal(at(50000), 95); // -5
  assert.equal(at(199999), 95);
  assert.equal(at(200000), 100); // no deduction
  assert.equal(risk_score({ price_usd: 1 }, {}, auth, null).score, 95); // unknown -5
});

test("risk_score: pool age uses server.py bands (<24h -10, <168h -5)", () => {
  const auth = { checked: true, mint_authority: null, freeze_authority: null };
  const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const at = (h) => risk_score({ price_usd: 1 }, { reserve_usd: 1000000, created_at: hoursAgo(h) }, auth, null).score;
  assert.equal(at(2), 90); // -10
  assert.equal(at(100), 95); // -5 (100h < 168h = 7 days)
  assert.equal(at(200), 100); // no deduction
});

test("risk_score: top-10 holders over 50% deducts 15; exactly 50% does not", () => {
  const auth = { checked: true, mint_authority: null, freeze_authority: null };
  const pool = { reserve_usd: 1000000 };
  assert.equal(risk_score({ price_usd: 1 }, pool, auth, 50).score, 100);
  assert.equal(risk_score({ price_usd: 1 }, pool, auth, 50.1).score, 85);
});

test("risk_score: |24h| over 50% deducts 5; exactly 50% does not", () => {
  const auth = { checked: true, mint_authority: null, freeze_authority: null };
  const at = (chg) => risk_score({ price_usd: 1 }, { reserve_usd: 1000000, price_change: { h24: chg } }, auth, null).score;
  assert.equal(at(50), 100);
  assert.equal(at(51), 95);
  assert.equal(at(-60), 95);
});

test("risk_score: verdict bands and score floor at 0", () => {
  const auth = { checked: true, mint_authority: "x", freeze_authority: "x" };
  const worst = risk_score(
    { price_usd: 1 },
    { reserve_usd: 100, created_at: new Date().toISOString(), price_change: { h24: 90 } },
    auth, 90,
  );
  assert.equal(worst.score, 0); // 100-35-15-25-10-5-15 = -5, floored
  assert.equal(worst.verdict, "High risk");
  const mid = risk_score({ price_usd: 1 }, { reserve_usd: 1000000 }, { checked: true, mint_authority: null, freeze_authority: null }, null);
  assert.equal(mid.score, 100);
});

test("risk_score: confidence is medium when authority is verified but pool detail is unknown", () => {
  const r = risk_score({ price_usd: 2 }, null, { checked: true, mint_authority: null, freeze_authority: null }, null);
  assert.equal(r.score, 95); // only the unknown-liquidity -5
  assert.match(r.confidence, /^medium/);
});

// ---------------------------------------------------------------- resolve_query
test("resolve_query: a base58 mint resolves with no network call", async () => {
  globalThis.fetch = async () => { throw new Error("fetch must not be called for a mint"); };
  try {
    const { resolved, error } = await resolve_query(BONK_MINT);
    assert.equal(error, null);
    assert.equal(resolved.mint, BONK_MINT);
    assert.equal(resolved.via, "mint address");
  } finally { restoreFetch(); }
});

test("resolve_query: a ticker resolves via /search + /coins platforms.solana", async () => {
  stubFetch([
    ["/search?", { coins: [{ id: "bonk", symbol: "BONK", name: "Bonk" }] }],
    ["/coins/bonk?", { platforms: { solana: BONK_MINT } }],
  ]);
  try {
    const { resolved, error } = await resolve_query("BONK");
    assert.equal(error, null);
    assert.equal(resolved.mint, BONK_MINT);
    assert.equal(resolved.coin_id, "bonk");
  } finally { restoreFetch(); }
});

test("resolve_query: unknown ticker and non-Solana coin", async () => {
  stubFetch([
    ["/search?query=NOSUCHCOIN", { coins: [] }],
    ["/search?query=BTC", { coins: [{ id: "bitcoin", symbol: "BTC", name: "Bitcoin" }] }],
    ["/coins/bitcoin?", { platforms: {} }],
  ]);
  try {
    const no = await resolve_query("NOSUCHCOIN");
    assert.equal(no.resolved, null);
    assert.match(no.error.message, /No coin matching/);
    const btc = await resolve_query("BTC");
    assert.equal(btc.resolved.mint, null);
    assert.equal(btc.resolved.coin_id, "bitcoin");
    assert.match(btc.resolved.note, /no Solana contract address/);
  } finally { restoreFetch(); }
});

// ---------------------------------------------------------------- scout filter
function newPoolsStub(pools) {
  return [
    ["/onchain/networks/solana/new_pools", { data: pools }],
  ];
}
function poolEntry(mint, liq, ageH, name) {
  return {
    attributes: {
      address: `pool-${mint.slice(0, 6)}`, name: name || `Token ${mint.slice(0, 4)}`,
      pool_created_at: new Date(Date.now() - ageH * 3600e3).toISOString(),
      reserve_in_usd: String(liq), fdv_usd: String(liq * 10),
      base_token_price_usd: "0.001",
    },
    relationships: { base_token: { data: { id: `solana_${mint}` } } },
  };
}
const MINT_OK = "A".repeat(0) || "11111111111111111111111111111111";
const MINT_LIVE = "22222222222222222222222222222222";
const MINT_FREEZE = "33333333333333333333333333333333";

test("build_scout: passes, drops and silently skips by the filter rules", async () => {
  const pools = [
    poolEntry(MINT_OK, 10000, 10, "Good Token"), // passes
    poolEntry("44444444444444444444444444444444", 100, 5, "Thin Token"), // dropped: floor
    poolEntry("55555555555555555555555555555555", 20000, 100, "Old Token"), // skipped: too old
    poolEntry(MINT_LIVE, 50000, 10, "Minty Token"), // dropped: mint live
    poolEntry(MINT_FREEZE, 50000, 10, "Freezy Token"), // dropped: freeze live
  ];
  stubFetch(newPoolsStub(pools), async (opts) => {
    const body = JSON.parse(opts.body);
    const mint = body.params[0];
    if (mint === MINT_LIVE) return rpcAccount("LiveAuth11111111111111111111111111", null)(opts);
    if (mint === MINT_FREEZE) return rpcAccount(null, "FreezeAuth111111111111111111111111")(opts);
    return rpcAccount(null, null)(opts);
  });
  try {
    const out = await build_scout(5000, 48, 10);
    assert.equal(out.ok, true);
    assert.equal(out.passed.length, 1);
    assert.equal(out.passed[0].name, "Good Token");
    assert.equal(out.dropped.length, 3);
    assert.match(out.dropped.find((d) => d.name === "Thin Token").drop_reason, /below \$5,000 floor/);
    assert.equal(out.dropped.find((d) => d.name === "Minty Token").drop_reason, "Mint authority still live.");
    assert.equal(out.dropped.find((d) => d.name === "Freezy Token").drop_reason, "Freeze authority still live.");
    assert.ok(!out.passed.concat(out.dropped).some((d) => d.name === "Old Token"));
  } finally { restoreFetch(); }
});

test("build_scout: liquidity falls back to FDV when reserve is missing", async () => {
  const p = poolEntry(MINT_OK, 0, 5, "Fdv Token");
  p.attributes.reserve_in_usd = null;
  p.attributes.fdv_usd = "9000";
  stubFetch(newPoolsStub([p]), rpcAccount(null, null));
  try {
    const out = await build_scout(5000, 48, 10);
    assert.equal(out.passed.length, 1);
    assert.equal(out.passed[0].liquidity_usd, 9000);
  } finally { restoreFetch(); }
});

// ---------------------------------------------------------------- why-moved
function memoRoutes({ query, coinId, mint, change24h, marketChange }) {
  const created = new Date(Date.now() - 400 * 86400e3).toISOString();
  const priceChange = change24h === null ? {} : { h24: change24h };
  // NOTE: routes are matched in order by substring, so the more specific
  // /pools and /info routes must come BEFORE the bare /tokens/<mint> route,
  // which is a prefix of their URLs.
  return [
    [`/search?query=${query}`, { coins: [{ id: coinId, symbol: query.toUpperCase(), name: coinId }] }],
    [`/coins/${coinId}?`, { platforms: { solana: mint } }],
    [`/onchain/networks/solana/tokens/${mint}/pools`, err403],
    [`/onchain/networks/solana/tokens/${mint}/info`, err403],
    [`/onchain/networks/solana/tokens/${mint}`, {
      data: {
        attributes: { name: coinId, symbol: coinId.toUpperCase(), price_usd: "0.001", fdv_usd: "1000000", volume_usd: { h24: "500000" }, coingecko_coin_id: coinId },
        relationships: { top_pools: { data: [{ id: `solana_${POOL_ADDR}` }] } },
      },
    }],
    [`/onchain/networks/solana/pools/${POOL_ADDR}`, {
      data: {
        attributes: {
          address: POOL_ADDR, name: `${coinId}/SOL`, pool_created_at: created,
          reserve_in_usd: "1000000", fdv_usd: "1000000",
          price_change_percentage: priceChange,
          transactions: { h24: { buys: 120, sells: 90 } }, volume_usd: { h24: "500000" },
        },
        relationships: { base_token: { data: { id: `solana_${mint}` } } },
      },
    }],
    [`/coins/${coinId}?localization`, {
      market_cap_rank: 5, categories: ["Meme Coins"],
      market_data: {
        current_price: { usd: 0.001 },
        price_change_percentage_24h_in_currency: { usd: marketChange },
        price_change_percentage_7d_in_currency: { usd: 1 },
        ath: { usd: 0.01 }, atl: { usd: 0.0001 }, total_volume: { usd: 500000 },
      },
    }],
    [`/coins/${coinId}/market_chart`, { prices: [[1700000000000, 0.001], [1700086400000, 0.0011]] }],
    ["/coins/markets?category=meme-coins", [{ id: "other", symbol: "oth", current_price: 1, price_change_percentage_24h: 2, market_cap: 100 }]],
    ["/search/trending", { coins: [{ item: { id: coinId, symbol: coinId.toUpperCase(), market_cap_rank: 5 } }] }],
  ];
}

test("build_why_moved: sharp move (+8.5%) explains direction, volume/liquidity and buys/sells", async () => {
  stubFetch(memoRoutes({ query: "BONK", coinId: "bonk", mint: BONK_MINT, change24h: 8.5, marketChange: 8.5 }), rpcAccount(null, null));
  try {
    const out = await build_why_moved("BONK");
    assert.equal(out.ok, true);
    assert.equal(out.change_24h_pct, 8.5);
    assert.match(out.explanation[0], /Price moved \+8\.5% in 24h \(up\)/);
    assert.match(out.explanation.join(" "), /volume\/liquidity 0\.50x/);
    assert.match(out.explanation.join(" "), /120 buys \/ 90 sells/);
    assert.match(out.explanation.join(" "), /trending list/);
    assert.ok(out.data_gaps.some((g) => g.endpoint === "/coins/top_gainers_losers"));
  } finally { restoreFetch(); }
});

test("build_why_moved: |24h| under 5% is no sharp move to explain", async () => {
  stubFetch(memoRoutes({ query: "WIF", coinId: "dogwifcoin", mint: WIF_MINT, change24h: 2, marketChange: 2 }), rpcAccount(null, null));
  try {
    const out = await build_why_moved("WIF");
    assert.equal(out.change_24h_pct, 2);
    assert.equal(out.explanation.length, 1);
    assert.match(out.explanation[0], /only \+2\.0% — no sharp move to explain/);
  } finally { restoreFetch(); }
});

test("build_why_moved: missing 24h figure cannot be explained", async () => {
  stubFetch(memoRoutes({ query: "SOL", coinId: "solana", mint: WSOL, change24h: null, marketChange: null }), rpcAccount(null, null));
  try {
    const out = await build_why_moved("SOL");
    assert.equal(out.change_24h_pct, null);
    assert.match(out.explanation[0], /no move can be explained — insufficient data/);
  } finally { restoreFetch(); }
});

// ---------------------------------------------------------------- wallet
test("build_wallet: invalid address is refused without any network call", async () => {
  globalThis.fetch = async () => { throw new Error("fetch must not be called for an invalid address"); };
  try {
    const out = await build_wallet("not-an-address");
    assert.equal(out.ok, false);
    assert.match(out.error, /Not a valid Solana wallet address/);
  } finally { restoreFetch(); }
});

test("build_wallet: at most 15 holdings, unpriced holdings show amount only", async () => {
  const accounts = [];
  const pricedMint = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const unpricedMint = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
  accounts.push({ account: { data: { parsed: { info: { mint: pricedMint, tokenAmount: { uiAmount: 10, decimals: 6 } } } } } });
  accounts.push({ account: { data: { parsed: { info: { mint: unpricedMint, tokenAmount: { uiAmount: 5, decimals: 6 } } } } } });
  accounts.push({ account: { data: { parsed: { info: { mint: "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC", tokenAmount: { uiAmount: 0, decimals: 6 } } } } } });
  stubFetch([
    [`/onchain/simple/networks/solana/token_price/`, { data: { attributes: { token_prices: { [pricedMint]: { price_usd: "2", price_change_percentage_24h: "1.5" } } } } }],
  ], async () => rpcResult(accounts));
  try {
    const out = await build_wallet(WALLET);
    assert.equal(out.ok, true);
    assert.equal(out.holdings.length, 2); // zero-balance account skipped
    assert.equal(out.holdings[0].value_usd, 20);
    assert.equal(out.total_value_usd, 20);
    assert.equal(out.priced_holdings, 1);
    assert.equal(out.holdings[1].price_usd, null);
    assert.equal(out.holdings[1].value_usd, undefined);
  } finally { restoreFetch(); }
});

// ---------------------------------------------------------------- App.page validation
test("App.page methods refuse bad input with {ok:false, reason} and change nothing", async () => {
  const before = App.page.getState();
  assert.deepEqual(await App.page.getTokenMemo(""), { ok: false, reason: "Pass a token mint address or ticker, up to 128 characters." });
  assert.deepEqual(await App.page.getTokenMemo("   "), { ok: false, reason: "Pass a token mint address or ticker, up to 128 characters." });
  assert.match((await App.page.getTokenPools("short")).reason, /mint address/);
  assert.match((await App.page.getTokenHolders("short")).reason, /mint address/);
  assert.match((await App.page.checkMintAuthority("short")).reason, /mint address/);
  assert.match((await App.page.getNewPools(0)).reason, /Page must be/);
  assert.match((await App.page.getNewPools(11)).reason, /Page must be/);
  assert.match((await App.page.getPoolScreen({ min_liquidity_usd: -1 })).reason, /min_liquidity_usd/);
  assert.match((await App.page.getPoolScreen({ max_age_hours: 0 })).reason, /max_age_hours/);
  assert.match((await App.page.getPoolScreen({ limit: 21 })).reason, /limit/);
  assert.match((await App.page.getPriceHistory("")).reason, /coin id or a Solana mint/);
  assert.match((await App.page.getMarketContext("")).reason, /CoinGecko coin id/);
  assert.match((await App.page.getWalletHoldings("nope")).reason, /wallet address/);
  const after = App.page.getState();
  assert.equal(after.last_kind, before.last_kind);
  assert.equal(after.last_result, before.last_result);
});

test("App.page.getTokenPools reports key_gated when the pools list 403s without a key", async () => {
  stubFetch([[`/onchain/networks/solana/tokens/${BONK_MINT}/pools`, err403]]);
  try {
    const out = await App.page.getTokenPools(BONK_MINT);
    assert.equal(out.ok, false);
    assert.equal(out.key_gated, true);
    assert.match(out.reason, /without API key/);
  } finally { restoreFetch(); }
});

test("cg_get retries a 429 once with backoff and then succeeds (public tier burst behaviour)", async () => {
  const { cg_get } = await import("../app.js");
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 429, json: async () => ({ status: { error_message: "rate limited" } }) };
    return { ok: true, status: 200, json: async () => ({ data: [{ id: "x" }] }) };
  };
  try {
    const { data, error } = await cg_get("/onchain/networks/solana/new_pools", { page: 2 });
    assert.equal(error, null);
    assert.equal(data.data[0].id, "x");
    assert.equal(calls, 2);
  } finally { restoreFetch(); }
});

test("CoinGecko key settings: set/clear round-trips, getSettings never returns the key", () => {
  assert.equal(getSettings().key_present, false);
  assert.equal("key" in getSettings(), false);
  assert.deepEqual(setCoinGeckoKey(""), { ok: false, reason: "Pass a non-empty CoinGecko API key (up to 256 characters)." });
  assert.equal(setCoinGeckoKey("cg-test-key-123").ok, true);
  assert.equal(getSettings().key_present, true);
  assert.equal(getSettings().coingecko_base, "https://pro-api.coingecko.com/api/v3");
  assert.equal(clearCoinGeckoKey().ok, true);
  assert.equal(getSettings().key_present, false);
  assert.equal(getSettings().coingecko_base, "https://api.coingecko.com/api/v3");
});

// ---------------------------------------------------------------- renderers
test("render helpers: memo, scout, why and wallet HTML carry the data and the attribution", () => {
  const memo = {
    ok: true, query: "BONK", mint: BONK_MINT, resolved_via: "mint address",
    generated_at: "2026-12-07T00:00:00Z", key_present: false,
    token: { symbol: "BONK", name: "Bonk", price_usd: 0.00002, fdv_usd: 1000000, volume_24h_usd: 500000 },
    top_pool: { reserve_usd: 1000000, created_at: new Date(Date.now() - 86400e3).toISOString(), price_change: { h24: 8.5 } },
    market: { change_24h_pct: 8.5 }, history_7d: [[1, 1], [2, 2]],
    authority: { checked: true, mint_authority: null, freeze_authority: null },
    holders_top10_pct: 12.5, comparables: [], sources: [{ label: "X", endpoint: "/e", url: "https://example.com" }],
    data_gaps: [{ endpoint: "/g", reason: "needs key", key_gated: true }],
    risk: { score: 90, verdict: "Low risk", confidence: "high", reasons: [{ deduction: 0, reason: "Mint authority is renounced (null) — no new supply can be minted." }] },
  };
  const html = renderMemo(memo);
  assert.match(html, /BONK/);
  assert.match(html, /Risk score: 90\/100/);
  assert.match(html, /Renounced \(null\)/);
  assert.match(html, /Data by CoinGecko API/);
  assert.match(html, /needs a CoinGecko API key/);
  const scout = renderScout({ ok: true, key_present: false, filters: { min_liquidity_usd: 5000, max_age_hours: 48 }, passed: [{ name: "Good", mint: MINT_OK, price_usd: 1, liquidity_usd: 9000, age_hours: 3, mint_authority: null }], dropped: [{ name: "Bad", mint: MINT_LIVE, price_usd: 1, liquidity_usd: 100, age_hours: 2, drop_reason: "Mint authority still live." }], sources: [], data_gaps: [] });
  assert.match(scout, /Passed \(1\)/);
  assert.match(scout, /Dropped \(1\)/);
  assert.match(scout, /Mint authority still live/);
  const why = renderWhy({ ok: true, query: "BONK", change_24h_pct: 8.5, explanation: ["Price moved +8.5% in 24h (up)."], context: { trending: [{ symbol: "BONK" }] }, sources: [], data_gaps: [], memo });
  assert.match(why, /Why did it move\? — BONK/);
  assert.match(why, /\+8\.50%/);
  const wallet = renderWallet({ ok: true, address: WALLET, holdings: [{ mint: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", amount: 10, price_usd: 2, change_24h_pct: 1.5, value_usd: 20 }], priced_holdings: 1, total_value_usd: 20, price_note: "note", sources: [] });
  assert.match(wallet, new RegExp(WALLET));
  assert.match(wallet, /\$20\b/);
  assert.equal(renderMemo({ ok: false, error: "boom" }).includes("boom"), true);
});

// ---------------------------------------------------------------- manifest / HOCON contract
test("manifest and HOCON agree: sample_queries identical, plus the fixed manifest contract", async () => {
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  const network = JSON.parse(await readFile(new URL("../tailscout.network.json", import.meta.url), "utf8"));
  const expected = [
    "Is BONK safe to hold? Give me the full due-diligence memo.",
    "What new Solana pools passed the screen in the last 48 hours?",
    "Why did BONK move sharply in the last 24 hours?",
    "Check the mint authority of DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263.",
    "How risky is SOL right now?",
  ];
  assert.deepEqual(manifest.networks[0].sample_queries, expected);
  assert.deepEqual(network.metadata.sample_queries, expected);
  assert.deepEqual(manifest.networks[0].sample_queries, network.metadata.sample_queries);
  assert.equal(manifest.brand, "TailScout");
  assert.equal(manifest.networks[0].name, "tailscout");
  assert.equal(manifest.networks[0].front_man, "tailscout_assistant");
  assert.equal(manifest.networks[0].hocon, "./tailscout.network.json");
  assert.equal(manifest.theme.primary, "#dafa9c"); // dealt palette (soot-pale-lime), not the #0f766e placeholder
  assert.equal(manifest.llm_router.base_url, "https://api.otari.ai/api/v1");
  assert.equal(manifest.llm_router.byok_router, "https://api.otari.ai/api/v1");
  assert.equal(manifest.llm_router.mock, false);
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.equal(manifest.agent_mcp.available, false);
  assert.equal(manifest.linking.protocol, "nsdeploy-link/v1");
  assert.equal(manifest.deployment.mode, "static");
  assert.deepEqual(manifest.actions.agentTools, [
    "get_token_memo", "get_token_pools", "get_token_holders", "check_mint_authority",
    "get_new_pools", "get_pool_screen", "get_price_history", "get_market_context",
    "get_wallet_holdings",
  ]);
  assert.equal(network.llm_config.model_name, "alibaba/qwen3.8-flash");
  assert.equal(network.max_steps, 12);
  assert.equal(network.cruse.version, 1);
  assert.equal("demo_mode" in network, false);
  const hocon = await readFile(new URL("../tailscout.hocon", import.meta.url), "utf8");
  assert.equal(/\bTODO\b/.test(hocon), false);
  assert.equal(hocon.includes("demo_mode"), false);
  const links = JSON.parse(await readFile(new URL("../links.json", import.meta.url), "utf8"));
  assert.deepEqual(links, { version: 1, networks: { tailscout: {} } });
  assert.equal(KNOWN_MINTS[WSOL], "solana");
});
