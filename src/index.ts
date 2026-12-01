import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import { loadConfig } from "./config.ts";
import { createPaneTitleSynchronizer } from "./title.ts";

export default function piTmuxPaneTitle(pi: ExtensionAPI): void {
  let titles = createPaneTitleSynchronizer();

  pi.on("session_start", async (_event, ctx) => {
    const { windowTitleLength, warnings } = await loadConfig();
    for (const warning of warnings) console.warn(`[tmux-pane-title] ${warning}`);
    // A new synchronizer also forgets the titles of the previous session.
    titles = createPaneTitleSynchronizer({ windowTitleLength });
    await titles.synchronize(ctx.sessionManager.getSessionName());
  });

  pi.on("session_info_changed", async (event) => {
    await titles.synchronize(event.name);
  });

  pi.on("agent_start", async (_event, ctx) => {
    await titles.synchronize(ctx.sessionManager.getSessionName());
  });

  pi.on("session_shutdown", async () => {
    titles.reset();
  });
}
