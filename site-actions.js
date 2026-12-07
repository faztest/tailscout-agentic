// Registers TailScout's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the
// names in "actions.agentTools" become model tools, called website_<name>.
//
// Every action is a read: TailScout is research only — it never trades,
// swaps, transfers or writes anything onchain, so no confirmation dialog
// is needed. Operations return {ok: false, reason} when they refuse input,
// before changing anything, and throw only on unexpected failures.
// Business rules live in app.js (App.page); this module only wraps them.
// Import the page script by the same URL the page uses (./app.js), or the
// actions get a second, separate copy of the page state.
import { App } from "./app.js";

export const ACTION_DEFS = [
  {
    name: "get_token_memo",
    description: "Write a due-diligence memo for one Solana token from live CoinGecko data and an onchain Solana check: price, 24h change, volume, FDV, top-pool liquidity and age, top-10 holder share, mint/freeze authority, and a deterministic 0-100 risk score with every deduction listed. Call it first for any question about one token. Returns the memo with sources and data gaps, or ok false with a reason. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["query"],
      properties: {
        query: {
          type: "string", minLength: 1, maxLength: 128,
          description: "A Solana mint address or a ticker, such as BONK or SOL, as the visitor gave it.",
        },
      },
    },
    execute: (args) => App.page.getTokenMemo(args.query),
  },
  {
    name: "get_token_pools",
    description: "List the top pool for one Solana token: liquidity, age, price changes and 24h buys/sells. Needs the visitor's CoinGecko API key; without one it returns ok false with key_gated true and the memo reports a data gap instead. Call it only to fill a gap in a memo. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["mint"],
      properties: {
        mint: {
          type: "string", minLength: 32, maxLength: 44,
          description: "The Solana mint address, from a memo result or from the visitor.",
        },
      },
    },
    execute: (args) => App.page.getTokenPools(args.mint),
  },
  {
    name: "get_token_holders",
    description: "Read the top-10 holder share and security flags for one Solana token. Needs the visitor's CoinGecko API key; without one it returns ok false with key_gated true and the memo reports a data gap instead. Call it only to fill a gap in a memo. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["mint"],
      properties: {
        mint: {
          type: "string", minLength: 32, maxLength: 44,
          description: "The Solana mint address, from a memo result or from the visitor.",
        },
      },
    },
    execute: (args) => App.page.getTokenHolders(args.mint),
  },
  {
    name: "check_mint_authority",
    description: "Check a token's mint and freeze authority directly onchain via Solana RPC. Returns the authority addresses, or null for each when renounced. Needs no API key. Call it when a memo could not verify authority, or when the visitor asks about one mint. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["mint"],
      properties: {
        mint: {
          type: "string", minLength: 32, maxLength: 44,
          description: "The Solana mint address to check, as the visitor gave it.",
        },
      },
    },
    execute: (args) => App.page.checkMintAuthority(args.mint),
  },
  {
    name: "get_new_pools",
    description: "Read the newest Solana pools from the public CoinGecko feed: name, mint, price, FDV, liquidity and age. Needs no API key. Call it for a raw feed, or use get_pool_screen when the visitor wants only pools that pass the filters. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        page: {
          type: "integer", minimum: 1, maximum: 10, default: 1,
          description: "Feed page to read, 1 to 10. Omit for the first page.",
        },
      },
    },
    execute: (args) => App.page.getNewPools(args.page === undefined ? 1 : args.page),
  },
  {
    name: "get_pool_screen",
    description: "Screen the newest Solana pools and return the ones that pass, plus the ones dropped with a one-line reason for each drop. Drops pools under the liquidity floor, over the max age, or with a live mint or freeze authority. With a visitor CoinGecko key it uses the megafilter; without one it screens the public new-pools feed. Call it for any new-pool screening question. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        min_liquidity_usd: {
          type: "number", minimum: 0, maximum: 100000000, default: 5000,
          description: "Minimum top-pool liquidity in USD. Omit for 5000.",
        },
        max_age_hours: {
          type: "number", minimum: 1, maximum: 720, default: 48,
          description: "Maximum pool age in hours. Omit for 48.",
        },
        limit: {
          type: "integer", minimum: 1, maximum: 20, default: 10,
          description: "Maximum pools to pass. Omit for 10.",
        },
      },
    },
    execute: (args) => App.page.getPoolScreen(args),
  },
  {
    name: "get_price_history",
    description: "Read 7 days of price history for one token, as points for a chart. Takes a CoinGecko coin id (such as bonk) or a Solana mint address. Needs no API key. Call it when the visitor asks why a token moved or wants a chart. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["coin_id"],
      properties: {
        coin_id: {
          type: "string", minLength: 1, maxLength: 128,
          description: "A CoinGecko coin id or a Solana mint address, from a memo result or from the visitor.",
        },
      },
    },
    execute: (args) => App.page.getPriceHistory(args.coin_id),
  },
  {
    name: "get_market_context",
    description: "Read market context for one token: CoinGecko trending coins, top gainers over 24h, and same-category comparables. Top gainers need the visitor's CoinGecko API key and otherwise come back as a data gap. Call it together with get_token_memo and get_price_history when explaining a move. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["coin_id"],
      properties: {
        coin_id: {
          type: "string", minLength: 1, maxLength: 128,
          description: "A CoinGecko coin id, such as bonk, from a memo result or from the visitor.",
        },
        category: {
          type: "string", maxLength: 80,
          description: "A CoinGecko category slug, such as solana-ecosystem. Omit to use the token's own first category.",
        },
      },
    },
    execute: (args) => App.page.getMarketContext(args.coin_id, args.category),
  },
  {
    name: "get_wallet_holdings",
    description: "Read the token holdings of one Solana wallet address from Solana RPC, with CoinGecko prices where available. At most 15 holdings, largest first. Holdings without a price are shown with their amount only — no value is invented. Call it only when the visitor gives their own wallet address. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["address"],
      properties: {
        address: {
          type: "string", minLength: 32, maxLength: 44,
          description: "The Solana wallet address to check, as the visitor gave it.",
        },
      },
    },
    execute: (args) => App.page.getWalletHoldings(args.address),
  },
];

/**
 * Register every site action with the runtime.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  for (const definition of ACTION_DEFS) actions.register(definition);
}
