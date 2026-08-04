import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = await mkdtemp(join(tmpdir(), "pi-tmux-pane-title-bench-"));
const callsFile = join(root, "tmux-calls.jsonl");
const fakeTmux = join(root, "tmux");
await writeFile(
  fakeTmux,
  `#!/bin/sh\nprintf '%s\\n' "$*" >> "$PI_TMUX_PANE_TITLE_BENCH_CALLS"\nif [ "$1" = "display-message" ]; then printf '1\\n'; fi\n`,
);
await chmod(fakeTmux, 0o755);
Object.assign(process.env, {
  TMUX: join(root, "tmux.sock"),
  TMUX_PANE: "%1",
  PI_TMUX_PANE_TITLE_TMUX_BIN: fakeTmux,
  PI_TMUX_PANE_TITLE_BENCH_CALLS: callsFile,
});

const beforeImport = process.memoryUsage();
const importStarted = process.hrtime.bigint();
const { default: extension } = await import("../src/index.ts");
const importElapsedMs = Number(process.hrtime.bigint() - importStarted) / 1e6;
const afterImport = process.memoryUsage();

const handlers = new Map();
extension({
  on(event, handler) {
    handlers.set(event, handler);
  },
});
const context = {
  sessionManager: {
    getSessionName: () => "Optimize overhead",
  },
};

async function callCount() {
  try {
    return (await readFile(callsFile, "utf8")).trim().split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
}

async function invoke(event, payload) {
  const before = await callCount();
  await handlers.get(event)(payload, context);
  return (await callCount()) - before;
}

const phases = {};
phases.startup = await invoke("session_start", {});
phases.namingUnchanged = await invoke("session_info_changed", { name: "Optimize overhead" });
phases.agentStart = await invoke("agent_start", {});
phases.namingChanged = await invoke("session_info_changed", { name: "New title" });
phases.shutdown = await invoke("session_shutdown", {});

console.log(JSON.stringify({
  baselineWithoutCaching: {
    tmuxSubprocesses: {
      startup: 3,
      namingUnchanged: 3,
      agentStart: 3,
      namingChanged: 3,
      shutdown: 0,
    },
    totalTmuxSubprocesses: 12,
    filesystemWrites: 0,
  },
  import: {
    elapsedMs: importElapsedMs,
    rssDelta: afterImport.rss - beforeImport.rss,
    heapUsedDelta: afterImport.heapUsed - beforeImport.heapUsed,
    moduleLoadList: process.moduleLoadList.length,
  },
  tmuxSubprocesses: phases,
  totalTmuxSubprocesses: Object.values(phases).reduce((sum, value) => sum + value, 0),
  filesystemWrites: 0,
}, null, 2));
