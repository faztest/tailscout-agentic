# TailScout — copy plan (design-taste-frontend, step 2)

Kind: software (AI/developer tool). Page type software, site-kind software.
Brand: TailScout. Language: English. Primary action: "Check a token".

## Fact sheet (from PLAN.md + CHECKPOINT-1, nothing invented)

- What it is: Solana token due-diligence agent. Runs memos, screens new pools,
  explains sharp moves, checks wallet holdings. Research only.
- For whom: people holding or eyeing long-tail Solana tokens. Not for traders
  wanting buy/sell calls.
- Today instead: checking CoinGecko pages and Solscan by hand, guessing at mint authority.
- True difference: every figure names its source endpoint; mint/freeze authority
  verified onchain via Solana RPC; deterministic 0–100 risk score with each
  deduction listed; data gaps shown, never filled in.
- Numbers (with source): 9 read-only checks (website_* actions, CHECKPOINT §1.6);
  risk score 0–100, bands Low ≥80 / Moderate 60–79 / Elevated 40–59 / High <40
  (CHECKPOINT §1.4); scout defaults liquidity ≥ $5,000, pool age ≤ 48h, limit 10
  (CHECKPOINT §1.3); max 12 onchain checks per scout run (CHECKPOINT §1.3);
  3 specialist agents + 1 front agent (CHECKPOINT §2.2); 7-day price history
  (CHECKPOINT §1.5); deductions: live mint authority −35, live freeze −15,
  liquidity <$10k −25 / <$50k −15 / <$200k −5, pool age <24h −10 / <7h −5,
  top-10 holders >50% −15, |24h| >50% −5 (CHECKPOINT §1.4).
- People: none named in the brief. No testimonials, no quotes, no customer names.
- Limit: no trading, no swaps, no transfers, no price predictions, no scheduled
  tasks. Some CoinGecko endpoints need the visitor's own API key.
- Enemy: invented numbers; "trust me" token threads.
- Offer: free to use in the browser; visitor brings their own LLM key (BYOK);
  CoinGecko key optional, stored in the visitor's browser only.

## Voice card

Voice: technical-dry (copy-registers.md 2)
Pairs: exact, not cold; sure, not loud; dry only in the empty state
Person: "you" for what the buyer gets, "we" for the work; the product is the
subject in feature lines
Sentences: mostly 8 to 16 words; one long one a section, where it explains
Humour: none in the hero, the prices or the FAQ
House words: memo, mint, pool, liquidity, authority, score, source, gap
Never: virtue words about ourselves, a pun on the name, a strip of claims

## Deal (SKILL.md step 4 — dealt, never chosen)

- Hero: collage (text span-5, product window on the right six columns, cut by
  the frame, one small card over its lower-left)
- Palette: soot-pale-lime — bg #0f0f0f, surface #1a1a1a, ink #ffffff,
  accent #dafa9c. Why it fits: a near-black ground and a lime accent is the
  room a developer tool lives in — a terminal at night, one bright marker.
  Primary hex for agent-manifest.json theme.primary: #dafa9c.
- Pairing: instrument — Instrument Sans + DM Mono (first dealt)
- CSS: start.mjs css --page software --palette soot-pale-lime --type instrument
  --radius sharp
- Effect (one): grain-gradient, hero slot, quiet, seed 7 — the hero art frame.
- Moments (two): marquee-row (agents section, last row — the nine check words);
  counter-rolls (figures section — 9, $5,000, 48, 12).
- Nav: nav-centre (re-dealt from nav-mega: the mega panel needs a photograph
  the page has none of). Footer: footer-statement. Close: close-type.
  Rhythm: surface-pairs (figures section on .ground-surface). Buttons: pill.
  Mark: stack.
- Hero moment (from the collage deal): the small-card loop (data-ly-steps) —
  three process steps, no figures.

## Page plan (one section per screen; 60–80 words per screen outside UI mocks)

1. Hero (collage, 1 screen): h1 "Solana token due-diligence agent"; lead 24
   words; buttons "Check a token" → #app, "Ask the assistant" → #assistant;
   proof line with the hard fact (nine read-only checks). Art: dark app window
   (ui-win fragment, form state, no result figures) + small card with the
   three process steps. Effect grain-gradient on the art frame.
2. App-frame #app (--h: 2): h2 "Four checks in one window"; live TailScout UI —
   4 tabs/forms with the wired DOM IDs, #out results area, CoinGecko key
   settings (#cg-key, #cg-key-save, #cg-key-clear, #cg-key-status).
3. Agents #agents (1 screen): h2 "Three specialist agents, one assistant";
   3 cards (Scout, Risk Analyst, Explainer); marquee-row last row.
4. Steps #how (1 screen): h2 "A memo in three steps"; 3 step cards with
   search / terminal-run / doc fragments, rewritten to TailScout, no invented
   figures or timings.
5. Figures #figures (1 screen, .ground-surface): h2 "Four numbers behind every
   memo"; counter-rolls stats (9, $5,000, 48, 12) + risk-band rows.
6. Sources #sources (1 screen): h2 "Where the figures come from"; fanin
   diagram — CoinGecko API, Solana RPC, Otari, OpenRouter → TailScout → Memo.
7. FAQ #faq (1 screen): h2 "Questions"; 4 open answers, short.
8. Assistant #assistant (--h: 2): assistant-section.html adapted; GREETING
   filled; DIALOGS empty (all 9 actions read-only); --ns-* on palette tokens.
9. Footer.closing (footer-statement, close-type): h2 "Check a token", button
   "Check a token" → #app; legal row carries "Data by CoinGecko API" and
   "TailScout never trades or moves funds."

## Round 1 fixes (after consistency run 1: 192 FAIL, 111 WARN)

- Fonts self-hosted: Instrument Sans (variable) + DM Mono 400/500 copied from
  the local Google Fonts library into assets/fonts/, @font-face in the head;
  the Google Fonts CDN link removed (it failed to load in the check run,
  ERR_TUNNEL_CONNECTION_FAILED, so every measure ran without fonts).
- Headings reworded so each names a thing (copy-headings): "4 checks in one
  window", "4 numbers behind every memo", "CoinGecko and Solana RPC feed the
  memo", "Does the TailScout agent trade or move funds?", "Where do the figures
  come from: CoinGecko or the chain?", "Why are some figures missing from the
  0–100 score?", "What does the 0–100 risk score mean?", "Ask the TailScout
  agent". Card titles are the agent names (Scout, Risk analyst, Explainer)
  and "Read the memo and the 0–100 score".
- Agent cards carry one real Lucide icon each (radar, shield-check,
  trending-up, inlined from assets/icons) and a second sentence of real
  detail; FAQ and assistant heads carry one 24px icon each (circle-help, bot).
- App section: the forms sit in a kit .ui-panel and #out is a .ui-panel, so
  the live app UI counts as the section's visual; #out span-7 / key card
  span-5 (right column starts on split line k=7); .examples hidden on phone.
- Section heights: #how --h: 2 on tablet; #agents and #how --hm: 2 on phone;
  #assistant --hm: 3 on phone; footer .g2m on phone.
- Hero mock button restyled to the primary pill (44px, lime); pause button
  gets a lime focus ring; steps fragments centred with --ax: 24px; marquee
  track line-height 1.25 (ascenders were clipped 4px).
- Runtime (assistant.css): white panel behind #agent-app (fixes 1:1 title and
  3:1 muted text); runtime buttons restyled to the dark pill at 44px (Send,
  New chat, Developer, Save and start, Connect); provider links read as plain
  links; header/settings/advanced borders removed; key-help ground removed;
  agents heading set to 18px; chat height 720px to 680px (the 1440 open state
  was 10px over two screens).
- FAQ gained a fifth question ("What does the TailScout agent need to
  answer?") to fill the tablet gap to the assistant section.
- Waivers added: shader-lint x6 (runtime/ui.js is CSS-in-JS, not a shader).

## Round 2 fixes (after consistency run 2: 25 FAIL, 58 WARN)

- Runtime buttons take the page's two styles with no border (New chat and
  Developer kept a dark outline, which the checker counted as a third style).
- Settings body and key-help lose their horizontal padding, so their labels
  start on the page's left line; the bot message's left padding goes too
  (12px msgs + 12px bubble put its text 25px off the line).
- App results split is span-6/span-6 (the page's one split pair is the 732px
  line; span-7/span-5 started the right column at 841px).
- #out is 600px tall (the app-to-agents gap was 476px, then 336px against a
  201px median); 400px on a phone.
- The agents marquee is pinned to the section's bottom edge (the agents-to-how
  gap was 465px at 1440 and 720px on a phone).
- Footer top padding 128px to 64px (the assistant-to-footer gap at 1440);
  the legal row stacks on a phone.
- The assistant runtime is restyled to the dark ground (no white panel: the
  panel read as a band). Tokens are dark, Send is the lime primary, the other
  runtime buttons are the dark secondary, the user message takes dark text on
  lime, the amber warning is lightened, and the agent rows, toolboxes, consent
  card and modal take dark surfaces.
- site.js adds a visible label ("Message TailScout") to the runtime's chat
  input, which had only a placeholder.
- share.jpg made from the hero tile (1200x630).

## Round 3 fixes (after gate round 2: FAIL 14)

- Settings summaries lose their left padding and disclosure triangle (their
  text sat 22px off the page's left line); a chevron at the right end says
  the row opens.
- The key-help link is lime outright (it took the manifest's teal #0f766e,
  3.5:1 on dark, because the runtime applies theme.primary over --ns-primary).
- The chat input's label takes no side padding (its text sat 13px off the
  line).
- Settings inputs and the select are 44px tall on a phone (the select was
  28px), with a 12px gap between rows.
- The marquee host carries data-ui, so the layout checker reads its track
  and clone as UI (they scroll past the wrap by design, clipped by the rail).
- Phone assistant: the chat is 480px, the agents rail hides (the three agents
  are introduced in #agents), and the settings slot scrolls inside 480px —
  so the section stays two screens instead of three. --hm is 2 again.
- site.js loads right after system.js and the runtime entry is modulepreloaded,
  so the assistant mounts before the layout check measures the section.

## Notes / open items

- app.js does not exist yet (network agent writes it and wires #tabs, forms,
  #out, #cg-key*). index.html loads it as <script type="module">; until it
  lands the forms show but do nothing. Same for runtime/ + site-actions.js
  (assistant boot fails closed with a status line; page keeps working).
- No photographs on this page (software UI is the subject). No photo credits
  line needed. No Privacy/Terms pages written — links left out.
- No example numbers shown as results anywhere. Hero window shows the form
  state; #out shows an empty state until a live check runs.
- Assistant --ns-primary/--ns-accent set to #0f0f0f (palette --p-inv-action):
  the runtime puts white text on --ns-primary, and the lime #dafa9c cannot
  carry white text at 4.5:1. Chat sits on the light inverse ground.
  theme.primary in agent-manifest.json stays #dafa9c (network agent's call).

## Post-gate fixes (8 Dec, after independent design-review: TERTAHAN)

- Gate stayed OPEN (3 rounds used up): 6 shader-lint FAILs are a checker
  false positive on the vendored runtime (never edit runtime/).
- H1: `.step-num` was the kit's 32px one-digit circle filled with "Step N"
  text — reset to a plain mono label (width/height/border/radius cleared).
- H2: the hero window's two-track grid overrode the fragment's container
  query that hides the sidebar under 419px, squeezing `.hero-main` to
  168px at 1024/390. The grid now applies only inside
  `@container ui-win (min-width: 420px)`. On phones the art frame also
  takes the window's height outright (412px) so the memo rows are no
  longer cut by the frame, and the cut shrinks to 20px so the window
  stays inside the viewport. Trade-off recorded 8 Dec: the 412px art
  frame makes the phone hero 986px (1.17 screens), so check.mjs flags
  `hero-fold` / `hero-maxchars` at 390 — the window fully visible was
  judged worth more than a hero that ends exactly at the fold.
- M1: the Sources diagram's phone tiles are icons only by the kit's own
  rule; a phone-only list below the panel names the four sources with
  their roles (a `<ul>`, not a caption — a `<p class="sources-legend">`
  was tried first and the checker read it as a caption under the visual
  and as 5.93:1 body text; the list's roles are #b0b0b0, 9:1). (Forcing
  captions with `cap: true` was tried first and reverted: the captions
  overflowed their tiles and read 2.1:1.)
- M2: Step 3's memo fragment is ~300px on a phone; its panel is 320px
  there, the floating Sources note is hidden on phones, and the fragment
  page goes full width — all three rows and the title show.
- M3: secondary pills were #1e1e1e (~1.1:1 on dark). They are #404040
  now (1.5:1+ on both dark grounds) and still cluster with the footer's
  #25303a close button as one dark look (the checker's near() allows 28
  per channel; #404040 is 27 off it). An outline was tried first and
  reverted: it made a third button look.
- M4: the footer lost its `g2m` (it forced two screens on phones and left
  a ~450px void); it is ~980px on a phone now.
- M5: the agents section lost its `--hm: 2` on phones (its content is
  ~1.4 screens); the marquee sits directly under the cards. The marquee
  stays a still word list on phones by the kit's own rule (moments are
  static where still() is true) — that is the design, not a defect.
- M6: the settings key-help and provider links are 44px tall on phones.
- Phone assistant (measured): settings end 147px before the footer at
  390; greeting 127 chars, uncut; summaries 44px.
