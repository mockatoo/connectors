import { describe, expect, it } from "vitest";
import { detectAgent, isUnattended } from "./agent";

describe("detectAgent", () => {
	it("names the agent from its environment variable", () => {
		expect(detectAgent({ CLAUDECODE: "1" })).toBe("claude-code");
		expect(detectAgent({ CURSOR_AGENT: "1" })).toBe("cursor");
		expect(detectAgent({ PI_CODING_AGENT: "true" })).toBe("pi");
		expect(detectAgent({ AI_AGENT: "some-agent" })).toBe("other");
		expect(detectAgent({})).toBeUndefined();
	});

	it("prefers a named agent over AI_AGENT", () => {
		expect(detectAgent({ AI_AGENT: "x", CLAUDECODE: "1" })).toBe("claude-code");
	});
});

describe("isUnattended", () => {
	it("is an Attended Run only at a terminal with no agent and no CI", () => {
		expect(isUnattended({ env: {}, stdinIsTTY: true })).toBe(false);
		expect(isUnattended({ env: { CI: "false" }, stdinIsTTY: true })).toBe(
			false,
		);
		expect(isUnattended({ env: { CI: "0" }, stdinIsTTY: true })).toBe(false);
	});

	it("is an Unattended Run without a terminal, under an agent, or in CI", () => {
		expect(isUnattended({ env: {}, stdinIsTTY: false })).toBe(true);
		// An agent running commands in a real terminal, e.g. an Orca or tmux pane.
		expect(
			isUnattended({ env: { PI_CODING_AGENT: "true" }, stdinIsTTY: true }),
		).toBe(true);
		expect(isUnattended({ env: { CI: "true" }, stdinIsTTY: true })).toBe(true);
	});
});
