/**
 * Whether `init` installs the Mockatoo skill: asked of a person, never of an
 * agent. See docs/adr/0011-cli-asks-people-never-agents.md.
 */

/**
 * `npx -y` skips npx's own install prompt; the trailing `-y` stops the skills
 * CLI asking questions of its own, since the flag or the answer gave consent.
 */
export const SKILL_INSTALL_ARGS = [
	"-y",
	"skills",
	"add",
	"mockatoo/connectors",
	"--skill",
	"mockatoo",
	"-y",
];
/** The command a person or agent can run by hand (without npx's own `-y`). */
export const SKILL_INSTALL_COMMAND = `npx ${SKILL_INSTALL_ARGS.slice(1).join(" ")}`;

export const SKILL_QUESTION =
	"Install the Mockatoo skill for your coding agent? [Y/n] ";

/** What the flags asked for: --install-skill, --no-install-skill, or neither. */
export type SkillFlag = "install" | "skip" | undefined;

export type SkillChoice = "install" | "skip" | "ask" | "tell";

/** The flag decides; without one, an Attended Run is asked and an Unattended Run is told. */
export function skillChoice({
	flag,
	unattended,
}: {
	flag: SkillFlag;
	unattended: boolean;
}): SkillChoice {
	if (flag !== undefined) return flag;
	return unattended ? "tell" : "ask";
}

/** Enter means yes. */
export function isYes(answer: string): boolean {
	return ["", "y", "yes"].includes(answer.trim().toLowerCase());
}

/** Asks the question and turns the answer into install or skip. */
async function askPerson(
	ask: (question: string) => Promise<string>,
): Promise<"install" | "skip"> {
	return isYes(await ask(SKILL_QUESTION)) ? "install" : "skip";
}

/** Runs init's skill step; it never throws, so a failed install doesn't stop the login. */
export async function skillStep({
	flag,
	unattended,
	ask,
	install,
	log,
}: {
	flag: SkillFlag;
	unattended: boolean;
	ask: (question: string) => Promise<string>;
	/** Runs the install; true when it succeeded. */
	install: () => boolean;
	log: (line: string) => void;
}): Promise<"installed" | "skipped" | "failed"> {
	const planned = skillChoice({ flag, unattended });
	const choice = planned === "ask" ? await askPerson(ask) : planned;

	if (choice === "tell") {
		log(
			`Skipped the Mockatoo skill. To install it for your coding agent, run: ${SKILL_INSTALL_COMMAND} (or rerun init with --install-skill).`,
		);
		return "skipped";
	}
	if (choice === "skip") return "skipped";

	log("Installing the Mockatoo skill…");
	if (install()) return "installed";
	log(
		`Could not install the Mockatoo skill. Install it later with: ${SKILL_INSTALL_COMMAND}`,
	);
	return "failed";
}
