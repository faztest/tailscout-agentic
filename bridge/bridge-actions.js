// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's
// assistant calls this site, the bridge loads it in a hidden frame on this
// site's origin, which has no page. Only the names in the manifest's
// "actions.agentTools" reach a partner's agents.
//
// Shared reads ONLY — TailScout has no writes at all. Every read returns
// public data only (live CoinGecko data and public Solana RPC results, the
// same figures the public page shows), never a visitor's own records, so
// each read lists EVERY_SITE ("*") as its callers, per the checkpoint
// decision in references/linking.md ("Share reads"). A read needs no page:
// App.page methods fetch the public APIs directly.
import { ACTION_DEFS } from "../site-actions.js";

class BridgeActions {
  /**
   * Every site on the web, for reads that return only what the public page
   * shows. TailScout's reads return public CoinGecko / Solana data only —
   * no personal data, no visitor state — so "*" is the right list here.
   * Writes never use it (and this site shares no writes).
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of ACTION_DEFS) {
      actions.register({
        ...definition,
        effect: "read",
        availability: "bridge",
        callerOrigins: BridgeActions.EVERY_SITE,
      });
    }
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
