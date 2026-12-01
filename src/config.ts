import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { DEFAULT_WINDOW_TITLE_LENGTH } from "./title.ts";

export const MAX_WINDOW_TITLE_LENGTH = 500;

export type ConfigEnvironment = Readonly<{
  PI_CODING_AGENT_DIR?: string;
  PI_TMUX_PANE_TITLE_WINDOW_LENGTH?: string;
}>;

export type LoadedConfig = Readonly<{
  /** Longest tmux window name in characters; 0 keeps the whole session name. */
  windowTitleLength: number;
  warnings: readonly string[];
}>;

function agentDir(env: ConfigEnvironment): string {
  const configured = env.PI_CODING_AGENT_DIR;
  if (!configured) return join(homedir(), ".pi", "agent");
  if (configured === "~") return homedir();
  return configured.startsWith("~/") ? join(homedir(), configured.slice(2)) : configured;
}

export function configPath(env: ConfigEnvironment = process.env): string {
  return join(agentDir(env), "extensions", "tmux-pane-title.json");
}

function parseLength(value: unknown): number | undefined {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isInteger(parsed)) return undefined;
  return parsed >= 0 && parsed <= MAX_WINDOW_TITLE_LENGTH ? parsed : undefined;
}

/**
 * Reads the window title length from the global config file and the environment, which wins.
 * A missing file is normal; an invalid value keeps the previous one and adds a warning.
 */
export async function loadConfig(env: ConfigEnvironment = process.env): Promise<LoadedConfig> {
  const warnings: string[] = [];
  let windowTitleLength = DEFAULT_WINDOW_TITLE_LENGTH;
  const apply = (value: unknown, source: string): void => {
    if (value === undefined || value === "") return;
    const length = parseLength(value);
    if (length === undefined) warnings.push(`${source} must be an integer from 0 to ${MAX_WINDOW_TITLE_LENGTH}`);
    else windowTitleLength = length;
  };

  const path = configPath(env);
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      warnings.push(`${path} must contain a JSON object`);
    } else if ("windowTitleLength" in parsed) {
      apply(parsed.windowTitleLength, `${path}.windowTitleLength`);
    }
  } catch (error: unknown) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    if (!missing) warnings.push(`Could not read ${path}: ${error instanceof Error ? error.message : "unknown error"}`);
  }

  apply(env.PI_TMUX_PANE_TITLE_WINDOW_LENGTH, "PI_TMUX_PANE_TITLE_WINDOW_LENGTH");
  return { windowTitleLength, warnings };
}
