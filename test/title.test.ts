import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createPaneTitleSynchronizer,
  normalizeSessionName,
  paneCountArguments,
  paneTitleArguments,
  setPaneTitle,
  truncateTitle,
  windowTitleArguments,
} from "../src/title.ts";

test("normalizes non-empty session names", () => {
  assert.equal(normalizeSessionName("  Fix backups  "), "Fix backups");
  assert.equal(normalizeSessionName("   "), undefined);
  assert.equal(normalizeSessionName(undefined), undefined);
});

test("truncates window titles by Unicode characters", () => {
  assert.equal(truncateTitle("Short title", 20), "Short title");
  assert.equal(truncateTitle("123456", 5), "1234…");
  assert.equal(truncateTitle("A😀BC", 4), "A😀BC");
  assert.equal(truncateTitle("A😀BCD", 4), "A😀B…");
  assert.equal(truncateTitle("Long", 1), "…");
});

test("builds tmux arguments without shell interpolation", () => {
  const title = "Fix 'quotes' and $variables";
  assert.deepEqual(paneTitleArguments("%42", title), ["select-pane", "-t", "%42", "-T", title]);
  assert.deepEqual(paneCountArguments("%42"), [
    "display-message",
    "-p",
    "-t",
    "%42",
    "#{window_panes}",
  ]);
  assert.deepEqual(windowTitleArguments("%42", title), ["rename-window", "-t", "%42", title]);
});

test("does nothing outside tmux or without a session name", async () => {
  assert.equal(await setPaneTitle("Name", { env: {} }), false);
  assert.equal(
    await setPaneTitle("   ", { env: { TMUX: "/tmp/tmux", TMUX_PANE: "%1" } }),
    false,
  );
});

async function createFakeTmux(windowPanes: number): Promise<{
  fakeTmux: string;
  output: string;
}> {
  const directory = await mkdtemp(join(tmpdir(), "pi-tmux-pane-title-"));
  const output = join(directory, "calls.jsonl");
  const fakeTmux = join(directory, "tmux");
  await writeFile(
    fakeTmux,
    `#!/bin/sh\nnode -e 'const fs=require("fs");fs.appendFileSync(process.argv[1],JSON.stringify(process.argv.slice(2))+"\\n")' "$PI_TMUX_PANE_TITLE_TEST_OUTPUT" "$@"\nif [ "$1" = "display-message" ]; then printf '%s\\n' "${windowPanes}"; fi\n`,
  );
  await chmod(fakeTmux, 0o755);
  return { fakeTmux, output };
}

async function recordedCalls(output: string): Promise<readonly (readonly string[])[]> {
  return (await readFile(output, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

test("sets pane and single-pane window titles with literal arguments", async () => {
  const { fakeTmux, output } = await createFakeTmux(1);
  const previousOutput = process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
  process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = output;
  try {
    assert.equal(
      await setPaneTitle("  Fix 'quotes' and $variables  ", {
        env: { TMUX: "/tmp/tmux", TMUX_PANE: "%42" },
        tmuxBin: fakeTmux,
        timeoutMs: 5000,
        windowTitleLength: 16,
      }),
      true,
    );
    assert.deepEqual(await recordedCalls(output), [
      ["select-pane", "-t", "%42", "-T", "Fix 'quotes' and $variables"],
      ["display-message", "-p", "-t", "%42", "#{window_panes}"],
      ["rename-window", "-t", "%42", "Fix 'quotes' an…"],
    ]);
  } finally {
    if (previousOutput === undefined) {
      delete process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
    } else {
      process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = previousOutput;
    }
  }
});

test("keeps the whole name as window title when the length is 0", async () => {
  const { fakeTmux, output } = await createFakeTmux(1);
  const previousOutput = process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
  process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = output;
  const name = "DEMO-42: A ticket title that is much longer than the default window title length";
  try {
    assert.equal(
      await setPaneTitle(name, {
        env: { TMUX: "/tmp/tmux", TMUX_PANE: "%3" },
        tmuxBin: fakeTmux,
        timeoutMs: 5000,
        windowTitleLength: 0,
      }),
      true,
    );
    assert.deepEqual((await recordedCalls(output)).at(-1), ["rename-window", "-t", "%3", name]);
  } finally {
    if (previousOutput === undefined) {
      delete process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
    } else {
      process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = previousOutput;
    }
  }
});

test("deduplicates unchanged titles and resets retained state", async () => {
  const { fakeTmux, output } = await createFakeTmux(2);
  const previousOutput = process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
  process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = output;
  try {
    const titles = createPaneTitleSynchronizer({
      env: { TMUX: "/tmp/tmux", TMUX_PANE: "%8" },
      tmuxBin: fakeTmux,
      timeoutMs: 5000,
    });
    assert.equal(await titles.synchronize("Same task"), true);
    assert.equal(await titles.synchronize(" Same task "), true);
    assert.equal((await recordedCalls(output)).length, 2);

    titles.reset();
    assert.equal(await titles.synchronize("Same task"), true);
    assert.equal((await recordedCalls(output)).length, 4);
  } finally {
    if (previousOutput === undefined) {
      delete process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
    } else {
      process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = previousOutput;
    }
  }
});

test("does not cache failed title updates", async () => {
  const titles = createPaneTitleSynchronizer({
    env: { TMUX: "/tmp/tmux", TMUX_PANE: "%9" },
    tmuxBin: "/missing/tmux",
  });
  assert.equal(await titles.synchronize("Retry task"), false);
  assert.equal(await titles.synchronize("Retry task"), false);
});

test("does not rename a window containing multiple panes", async () => {
  const { fakeTmux, output } = await createFakeTmux(2);
  const previousOutput = process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
  process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = output;
  try {
    assert.equal(
      await setPaneTitle("Split task", {
        env: { TMUX: "/tmp/tmux", TMUX_PANE: "%7" },
        tmuxBin: fakeTmux,
        timeoutMs: 5000,
      }),
      true,
    );
    assert.deepEqual(await recordedCalls(output), [
      ["select-pane", "-t", "%7", "-T", "Split task"],
      ["display-message", "-p", "-t", "%7", "#{window_panes}"],
    ]);
  } finally {
    if (previousOutput === undefined) {
      delete process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT;
    } else {
      process.env.PI_TMUX_PANE_TITLE_TEST_OUTPUT = previousOutput;
    }
  }
});
