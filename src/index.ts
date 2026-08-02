import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import { setPaneTitle } from "./title.ts";

function synchronizeTitle(ctx: ExtensionContext): Promise<boolean> {
  return setPaneTitle(ctx.sessionManager.getSessionName());
}

export default function piTmuxPaneTitle(pi: ExtensionAPI): void {
  pi.on("session_start", async (_event, ctx) => {
    await synchronizeTitle(ctx);
  });

  pi.on("session_info_changed", async (event) => {
    await setPaneTitle(event.name);
  });

  pi.on("agent_start", async (_event, ctx) => {
    await synchronizeTitle(ctx);
  });
}
