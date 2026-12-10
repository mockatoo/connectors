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
	it("is attended only for a terminal with no agent and no CI", () => {
		expect(isUnattended({}, true)).toBe(false);
		expect(isUnattended({ CI: "false" }, true)).toBe(false);
		expect(isUnattended({ CI: "0" }, true)).toBe(false);
	});

	it("is unattended without a terminal, under an agent, or in CI", () => {
		expect(isUnattended({}, undefined)).toBe(true);
		expect(isUnattended({}, false)).toBe(true);
		// An agent running commands in a real terminal, e.g. an Orca or tmux pane.
		expect(isUnattended({ PI_CODING_AGENT: "true" }, true)).toBe(true);
		expect(isUnattended({ CI: "true" }, true)).toBe(true);
	});
});
