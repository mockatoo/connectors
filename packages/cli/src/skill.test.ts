import { describe, expect, it, vi } from "vitest";
import {
	isYes,
	SKILL_INSTALL_COMMAND,
	SKILL_QUESTION,
	type SkillFlag,
	skillChoice,
	skillStep,
} from "./skill";

describe("skillChoice", () => {
	it("follows the flag, then asks only an Attended Run", () => {
		expect(skillChoice({ flag: "install", unattended: true })).toBe("install");
		expect(skillChoice({ flag: "install", unattended: false })).toBe("install");
		expect(skillChoice({ flag: "skip", unattended: true })).toBe("skip");
		expect(skillChoice({ flag: "skip", unattended: false })).toBe("skip");
		expect(skillChoice({ flag: undefined, unattended: false })).toBe("ask");
		expect(skillChoice({ flag: undefined, unattended: true })).toBe("tell");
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
	flag: SkillFlag,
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
	it("never asks an Unattended Run, and tells it the command", async () => {
		const step = run(undefined, true);
		expect(await step.result).toBe("skipped");
		expect(step.ask).not.toHaveBeenCalled();
		expect(step.install).not.toHaveBeenCalled();
		expect(step.log.mock.calls[0]?.[0]).toContain(SKILL_INSTALL_COMMAND);
		expect(step.log.mock.calls[0]?.[0]).toContain("--install-skill");
	});

	it("installs without asking when given --install-skill", async () => {
		const step = run("install", true);
		expect(await step.result).toBe("installed");
		expect(step.ask).not.toHaveBeenCalled();
		expect(step.install).toHaveBeenCalledOnce();
	});

	it("skips silently with --no-install-skill", async () => {
		const step = run("skip", false);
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
		const step = run("install", true, "", false);
		expect(await step.result).toBe("failed");
		expect(step.log.mock.calls.at(-1)?.[0]).toContain(SKILL_INSTALL_COMMAND);
	});
});
