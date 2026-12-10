/**
 * Whether `init` installs the Mockatoo skill: asked of a person, never of an
 * agent. See docs/adr/0011-cli-asks-people-never-agents.md.
 */

/** `-y` stops the skills CLI asking questions of its own: consent came from the flag or the answer. */
export const SKILL_INSTALL_ARGS = [
	"-y",
	"skills",
	"add",
	"mockatoo/connectors",
	"--skill",
	"mockatoo",
	"-y",
];
export const SKILL_INSTALL_COMMAND =
	"npx skills add mockatoo/connectors --skill mockatoo -y";

export const SKILL_QUESTION =
	"Install the Mockatoo skill for your coding agent? [Y/n] ";

export type SkillChoice = "install" | "skip" | "ask" | "tell";

/** `flag` is true for --install-skill, false for --no-install-skill, undefined for neither. */
export function skillChoice(
	flag: boolean | undefined,
	unattended: boolean,
): SkillChoice {
	if (flag !== undefined) return flag ? "install" : "skip";
	return unattended ? "tell" : "ask";
}

/** Enter means yes. */
export function isYes(answer: string): boolean {
	return ["", "y", "yes"].includes(answer.trim().toLowerCase());
}

export async function skillStep(options: {
	flag: boolean | undefined;
	unattended: boolean;
	ask: (question: string) => Promise<string>;
	/** Runs the install; true when it succeeded. */
	install: () => boolean;
	log: (line: string) => void;
}): Promise<"installed" | "skipped" | "failed"> {
	const { flag, unattended, ask, install, log } = options;
	let choice = skillChoice(flag, unattended);
	if (choice === "ask")
		choice = isYes(await ask(SKILL_QUESTION)) ? "install" : "skip";

	if (choice === "tell") {
		log(
			`Skipped the Mockatoo skill. To install it for your coding agent, run: ${SKILL_INSTALL_COMMAND} (or rerun init with --install-skill).`,
		);
		return "skipped";
	}
	if (choice === "skip") return "skipped";

	log("Installing the Mockatoo skill…");
	if (install()) return "installed";
	// The credentials matter more than the skill, so init carries on.
	log(
		`Could not install the Mockatoo skill. Install it later with: ${SKILL_INSTALL_COMMAND}`,
	);
	return "failed";
}
