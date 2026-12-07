# TailScout — open agentic website

Solana token due-diligence agent for the **Open Agentic Web Challenge**
(Cognizant, Devpost). Three agents — Scout, Risk Analyst, Explainer — answer
from live CoinGecko onchain data and Solana RPC checks, through nine
read-only website actions. No trading, no onchain writes, no price
predictions, no buy/sell recommendations.

Live site: _URL after hosting — see BUILD_REPORT.md._

## Try it

Open the site in a current browser. The assistant needs an AI provider key
to chat — bring your own:

1. Click **AI model settings** under the assistant.
2. Connect **Otari** (default router) or **OpenRouter** (free tier model
   `google/gemma-4-31b-it:free`).
3. Your key stays in your browser (local storage / cookie); it is never sent
   to this site's server — there is no server, the site is static.

The page itself works without a key: the nine checks are described in the
App section, and the sample queries are listed in the assistant. A visitor
CoinGecko API key can also be added in the settings (stored only in this
browser's local storage) to raise the public CoinGecko rate limits; without
one the site uses the public demo tier and some fields may show as data gaps.

Sample queries:

1. "Is BONK safe to hold? Give me the full due-diligence memo."
2. "What new Solana pools passed the screen in the last 48 hours?"
3. "Why did BONK move sharply in the last 24 hours?"
4. "Check the mint authority of DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263."
5. "How risky is SOL right now?"

## What it does

- **Full due-diligence memo** for any Solana token: price and 24h move,
  liquidity, pool age, holder concentration (top-10 share), mint and freeze
  authority, price history, market context, and comparable tokens.
- **Risk score 0–100** (deterministic, from the same rules as the TailScout
  Superteam entry): Low ≥ 80, Moderate 60–79, Elevated 40–59, High < 40.
- **New-pool screen**: pools from the last 48 hours that pass minimum
  liquidity and maximum age.
- **Why-moved**: explains a sharp 24h move from the price history.
- **Wallet holdings**: reads a Solana wallet's token balances and prices
  them.

Every figure names its source. Where the public tier has no data, the
assistant says so instead of inventing a number.

## Files

- `index.html` — the site (dark soot-pale-lime design, Instrument Sans /
  DM Mono, self-hosted fonts).
- `app.js` — the nine website actions and the deterministic risk/memo logic
  (ported from the TailScout Superteam entry).
- `site.js` — runtime wiring: greeting, dialogs, chat label.
- `site-actions.js` — the nine actions as the runtime sees them.
- `assistant.css` — the assistant's restyle (dark, lime accent).
- `tailscout.hocon` — the agent network (1 front agent + 3 specialists).
- `agent-manifest.json` — the manifest: router, tools, peers, theme.
- `tailscout.network.json` — the resolved network (generated; do not edit).
- `links.json`, `agent-mcp.json`, `.well-known/` — linking and discovery
  (generated; do not edit).
- `bridge/` — the action bridge other agentic sites can call.
- `runtime/` — the nsDeploy runtime, copied as-is from the
  `agentify-website` skill (Apache 2.0). Do not edit.
- `tests/` — 30 tests (`node --test "tests/*.test.mjs"`).
- `assets/` — design-kit assets (fonts, icons, moments, UI fragments).
- `COPY.md` — fact sheet and copy voice for the site.

## Build

Node 22+ only, no npm install:

```sh
node <skill>/scripts/build_network.mjs tailscout.hocon --manifest agent-manifest.json
node <skill>/scripts/build_network.mjs tailscout.hocon --manifest agent-manifest.json --check
node --test "tests/*.test.mjs"
```

Serve locally with any static server, e.g.
`node <skill>/scripts/serve_site.mjs. --port 8080`.

## Deploying

Four binary files are **not** in this repo (the upload path used cannot
push binaries) — upload them through the GitHub web UI to these paths,
or the site falls back to system fonts and has no share image:

- `assets/fonts/InstrumentSans.ttf`
- `assets/fonts/DMMono-Regular.ttf`
- `assets/fonts/DMMono-Medium.ttf`
- `share.jpg`

To publish with GitHub Pages (free, no card): repo **Settings → Pages →
Build and deployment → Deploy from a branch → Branch `main` → Save**.
The site then runs at `https://faztest.github.io/tailscout-agentic/`.
GitHub Pages sends `Access-Control-Allow-Origin: *`, so the manifest and
network files stay fetchable by other agentic sites.

## Attribution

Data by CoinGecko API. Solana data via public Solana RPC. Built on the
Neuro SAN / nsDeploy runtime from
https://github.com/cognizant-ai-labs/agentic-web (Apache 2.0).
