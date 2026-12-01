import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { configPath, loadConfig } from "../src/config.ts";
import { DEFAULT_WINDOW_TITLE_LENGTH } from "../src/title.ts";

/** Runs `check` with an agent directory that holds `contents` as the config file, if given. */
async function withAgentDir(
  contents: string | undefined,
  check: (env: { PI_CODING_AGENT_DIR: string }) => Promise<void>,
): Promise<void> {
  const agentDir = await mkdtemp(join(tmpdir(), "pi-tmux-pane-title-config-"));
  try {
    const env = { PI_CODING_AGENT_DIR: agentDir };
    if (contents !== undefined) {
      await mkdir(join(agentDir, "extensions"));
      await writeFile(configPath(env), contents);
    }
    await check(env);
  } finally {
    await rm(agentDir, { recursive: true, force: true });
  }
}

test("uses the default window title length without a config file", async () => {
  await withAgentDir(undefined, async (env) => {
    assert.deepEqual(await loadConfig(env), { windowTitleLength: DEFAULT_WINDOW_TITLE_LENGTH, warnings: [] });
  });
});

test("reads the window title length from the config file", async () => {
  await withAgentDir(JSON.stringify({ windowTitleLength: 80 }), async (env) => {
    assert.deepEqual(await loadConfig(env), { windowTitleLength: 80, warnings: [] });
  });
  await withAgentDir(JSON.stringify({ windowTitleLength: 0 }), async (env) => {
    assert.equal((await loadConfig(env)).windowTitleLength, 0);
  });
});

test("the environment overrides the config file", async () => {
  await withAgentDir(JSON.stringify({ windowTitleLength: 80 }), async (env) => {
    const loaded = await loadConfig({ ...env, PI_TMUX_PANE_TITLE_WINDOW_LENGTH: "120" });
    assert.deepEqual(loaded, { windowTitleLength: 120, warnings: [] });
    assert.equal((await loadConfig({ ...env, PI_TMUX_PANE_TITLE_WINDOW_LENGTH: "" })).windowTitleLength, 80);
  });
});

test("keeps the previous value and warns about invalid values", async () => {
  for (const value of [-1, 501, 12.5, "wide", null]) {
    await withAgentDir(JSON.stringify({ windowTitleLength: value }), async (env) => {
      const loaded = await loadConfig(env);
      assert.equal(loaded.windowTitleLength, DEFAULT_WINDOW_TITLE_LENGTH, String(value));
      assert.match(loaded.warnings[0] ?? "", /windowTitleLength must be an integer from 0 to 500/);
    });
  }
  await withAgentDir(JSON.stringify({ windowTitleLength: 80 }), async (env) => {
    const loaded = await loadConfig({ ...env, PI_TMUX_PANE_TITLE_WINDOW_LENGTH: "wide" });
    assert.equal(loaded.windowTitleLength, 80);
    assert.match(loaded.warnings[0] ?? "", /^PI_TMUX_PANE_TITLE_WINDOW_LENGTH must be an integer/);
  });
});

test("warns about a config file that is no JSON object without failing", async () => {
  await withAgentDir("not json", async (env) => {
    const loaded = await loadConfig(env);
    assert.equal(loaded.windowTitleLength, DEFAULT_WINDOW_TITLE_LENGTH);
    assert.match(loaded.warnings[0] ?? "", /^Could not read /);
  });
  await withAgentDir("[80]", async (env) => {
    assert.match((await loadConfig(env)).warnings[0] ?? "", /must contain a JSON object$/);
  });
});
