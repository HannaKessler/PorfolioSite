/**
 * Worker entry. Static pages are served straight from `dist/` by the assets
 * layer; only `/api/*` reaches this code (see `run_worker_first` in wrangler.jsonc).
 */
import { MAX_CODE, WS_PATH } from "./demos/dice-poker/protocol";

export { DicePokerRoom } from "./demos/dice-poker/room";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DICE_POKER: DurableObjectNamespace;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === WS_PATH) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected a WebSocket", { status: 426 });
      }
      const code = (url.searchParams.get("code") ?? "").trim().toLowerCase();
      if (!code || code.length > MAX_CODE) return new Response("Bad passcode", { status: 400 });
      // Computer tables get their own names: a newline can't be typed into the passcode box,
      // so no passcode can ever land on one.
      const name = url.searchParams.get("bot") === "1" ? `computer\n${code}` : code;
      return env.DICE_POKER.get(env.DICE_POKER.idFromName(name)).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
