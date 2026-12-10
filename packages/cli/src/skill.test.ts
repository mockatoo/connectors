import { describe, expect, it, vi } from "vitest";
import {
	isYes,
	SKILL_INSTALL_COMMAND,
	SKILL_QUESTION,
	skillChoice,
	skillStep,
} from "./skill";

describe("skillChoice", () => {
	it("follows the flag, then asks only an attended run", () => {
		expect(skillChoice(true, true)).toBe("install");
		expect(skillChoice(true, false)).toBe("install");
		expect(skillChoice(false, true)).toBe("skip");
		expect(skillChoice(false, false)).toBe("skip");
		expect(skillChoice(undefined, false)).toBe("ask");
		expect(skillChoice(undefined, true)).toBe("tell");
	});
});

describe("isYes", () => {
	it("treats Enter and y as yes", () => {
		for (const answer of ["", "y", "Y", " yes "])
			expect(isYes(answer)).toBe(true);
		for (const answer of ["n", "no", "nope"]) expect(isYes(answer)).toBe(false);
	});
});

function run(
	flag: boolean | undefined,
	unattended: boolean,
	answer = "",
	installs = true,
) {
	const ask = vi.fn(async () => answer);
	const install = vi.fn(() => installs);
	const log = vi.fn();
	return {
		result: skillStep({ flag, unattended, ask, install, log }),
		ask,
		install,
		log,
	};
}

describe("skillStep", () => {
	it("never asks an unattended run, and tells it the command", async () => {
		const step = run(undefined, true);
		expect(await step.result).toBe("skipped");
		expect(step.ask).not.toHaveBeenCalled();
		expect(step.install).not.toHaveBeenCalled();
		expect(step.log.mock.calls[0]?.[0]).toContain(SKILL_INSTALL_COMMAND);
		expect(step.log.mock.calls[0]?.[0]).toContain("--install-skill");
	});

	it("installs without asking when given --install-skill", async () => {
		const step = run(true, true);
		expect(await step.result).toBe("installed");
		expect(step.ask).not.toHaveBeenCalled();
		expect(step.install).toHaveBeenCalledOnce();
	});

	it("skips silently with --no-install-skill", async () => {
		const step = run(false, false);
		expect(await step.result).toBe("skipped");
		expect(step.ask).not.toHaveBeenCalled();
		expect(step.log).not.toHaveBeenCalled();
	});

	it("asks a person, and follows the answer", async () => {
		const yes = run(undefined, false, "");
		expect(await yes.result).toBe("installed");
		expect(yes.ask).toHaveBeenCalledWith(SKILL_QUESTION);

		const no = run(undefined, false, "n");
		expect(await no.result).toBe("skipped");
		expect(no.install).not.toHaveBeenCalled();
	});

	it("reports a failed install and carries on", async () => {
		const step = run(true, true, "", false);
		expect(await step.result).toBe("failed");
		expect(step.log.mock.calls.at(-1)?.[0]).toContain(SKILL_INSTALL_COMMAND);
	});
});
