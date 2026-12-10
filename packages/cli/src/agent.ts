/**
 * Who is running the CLI: a person who can answer a question, or an agent or
 * CI job that can't. See docs/adr/0011-cli-asks-people-never-agents.md.
 */

export type Agent =
	| "claude-code"
	| "cursor"
	| "codex"
	| "windsurf"
	| "aider"
	| "opencode"
	| "antigravity"
	| "pi"
	| "other";

/** The first row whose variable is set names the agent, so `AI_AGENT` goes last. */
const AGENT_ENV_VARS: { envVar: string; agent: Agent }[] = [
	{ envVar: "CLAUDECODE", agent: "claude-code" },
	{ envVar: "CLAUDE_CODE", agent: "claude-code" },
	{ envVar: "CURSOR_AGENT", agent: "cursor" },
	{ envVar: "CODEX_CI", agent: "codex" },
	{ envVar: "CODEX_SANDBOX", agent: "codex" },
	{ envVar: "CODEX_THREAD_ID", agent: "codex" },
	{ envVar: "WINDSURF_AGENT", agent: "windsurf" },
	{ envVar: "CODEIUM_AGENT", agent: "windsurf" },
	{ envVar: "AIDER", agent: "aider" },
	{ envVar: "OPENCODE", agent: "opencode" },
	{ envVar: "ANTIGRAVITY_AGENT", agent: "antigravity" },
	{ envVar: "PI_CODING_AGENT", agent: "pi" },
	// A convention several agents follow, Claude Code among them.
	{ envVar: "AI_AGENT", agent: "other" },
];

/** The coding agent running the CLI, from its environment variables, if any. */
export function detectAgent(
	env: NodeJS.ProcessEnv = process.env,
): Agent | undefined {
	return AGENT_ENV_VARS.find(({ envVar }) => Boolean(env[envVar]))?.agent;
}

/**
 * True for an Unattended Run, where no person can be relied on to answer a
 * question: stdin isn't a terminal, a coding agent is running the CLI, or `CI`
 * is set.
 */
export function isUnattended({
	env = process.env,
	stdinIsTTY = process.stdin.isTTY,
}: {
	env?: NodeJS.ProcessEnv;
	stdinIsTTY?: boolean;
} = {}): boolean {
	const ci = env.CI?.trim().toLowerCase();
	const inCI = ci !== undefined && ci !== "" && ci !== "false" && ci !== "0";
	return !stdinIsTTY || detectAgent(env) !== undefined || inCI;
}
