import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import { loadConfig } from "./config.ts";
import { createPaneTitleSynchronizer } from "./title.ts";

export default function piTmuxPaneTitle(pi: ExtensionAPI): void {
  let titles = createPaneTitleSynchronizer();
  let generation = 0;

  const scheduleSync = (run: () => Promise<void>): void => {
    void run().catch(() => {});
  };

  pi.on("session_start", (_event, ctx) => {
    const currentGeneration = ++generation;
    const sessionName = ctx.sessionManager.getSessionName();
    // Avoid blocking Pi startup on sequential tmux subprocesses; drop stale updates on switch/shutdown.
    scheduleSync(async () => {
      const { windowTitleLength, warnings } = await loadConfig();
      if (currentGeneration !== generation) return;
      for (const warning of warnings) console.warn(`[tmux-pane-title] ${warning}`);
      // A new synchronizer also forgets the titles of the previous session.
      titles = createPaneTitleSynchronizer({ windowTitleLength });
      await titles.synchronize(sessionName);
    });
  });

  pi.on("session_info_changed", (event) => {
    const currentGeneration = generation;
    scheduleSync(async () => {
      if (currentGeneration !== generation) return;
      await titles.synchronize(event.name);
    });
  });

  pi.on("agent_start", (_event, ctx) => {
    const currentGeneration = generation;
    const sessionName = ctx.sessionManager.getSessionName();
    scheduleSync(async () => {
      if (currentGeneration !== generation) return;
      await titles.synchronize(sessionName);
    });
  });

  pi.on("session_shutdown", () => {
    ++generation;
    titles.reset();
  });
}
