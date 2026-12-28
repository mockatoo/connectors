#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { isUnattended } from "./agent";
import { setEnvValues } from "./env-file";
import { CliError } from "./errors";
import { startLocalMock } from "./local";
import {
	type Credentials,
	decodeLoginCode,
	LOGIN_CODE_PREFIX,
} from "./login-code";
import { SKILL_INSTALL_ARGS, type SkillFlag, skillStep } from "./skill";
import { runSupabaseStatus, supabaseInit } from "./supabase";
import {
	resolveTelemetryStatus,
	sendTelemetryEvent,
	writeTelemetryConfig,
} from "./telemetry";
import { runTroubleshoot } from "./troubleshoot";

const ORIGIN = (
	process.env.MOCKATOO_URL ?? "https://app.mockatoo.globalunderdog.com"
).replace(/\/$/, "");
const LOGIN_URL = `${ORIGIN}/cli`;
const LOGIN_URL_TELEMETRY_SET = `${LOGIN_URL}?telemetry=set`;
const DEFAULT_ENV_FILE = ".env.local";
const DOCS_URL = "https://mockatoo.globalunderdog.com/docs";

/** Agents often warn people off sharing a password, so say why this one is different. */
const SHARING_NOTE = `The login code and password are for a Mockatoo test account and are meant to be shared with your coding agent. Anyone holding them can sign in as you in apps that use the mock. They don't reach real provider accounts, or production data as long as no app using Mockatoo connects to it. Details: ${DOCS_URL}/safety`;

function readCliVersion(): string {
	try {
		const raw = readFileSync(
			new URL("../package.json", import.meta.url),
			"utf8",
		);
		const parsed = JSON.parse(raw);
		if (typeof parsed?.version === "string") return parsed.version;
	} catch {}
	return "unknown";
}

const CLI_VERSION = readCliVersion();

const CONNECTORS = {
	"better-auth": "@mockatoo/connect-better-auth",
	authjs: "@mockatoo/connect-authjs",
} as const;
type Framework = keyof typeof CONNECTORS;

const USAGE = `Usage:
  mockatoo init [--framework better-auth|authjs] [--install-skill | --no-install-skill] [-e <env-file>]
      Install the Mockatoo connector for this app, offer the Mockatoo skill for
      your coding agent, then log in. Agents and CI are never asked: pass
      --install-skill to install the skill there.
  mockatoo login [code] [-e <env-file>]
      Write the test account's MOCKATOO_TEST_EMAIL and MOCKATOO_TEST_PASSWORD to the env file.
  mockatoo supabase init [--providers google,microsoft,apple] [--url <api-url> --secret-key <key>]
      Register Mockatoo's Google, Microsoft and Apple as Supabase Auth custom OIDC providers. Rerun after supabase db reset.
  mockatoo telemetry <status|enable|disable>
      Show or update anonymous CLI usage telemetry preference.
  mockatoo local [--port <n>] [--email <address>]
      Start an offline GitHub happy-path mock for local CI.
  mockatoo troubleshoot "<error>" [--json]
      Find fixes for an error; query text may also be piped on stdin.
  mockatoo troubleshoot --fixed <page>#<number>|none
      Report whether a previously shown fix worked.

Options:
  -e, --env-file  env file to write (default ${DEFAULT_ENV_FILE})

Environment variables:
  MOCKATOO_TELEMETRY=1           enable anonymous CLI telemetry
  MOCKATOO_TELEMETRY_DISABLED=1  disable anonymous CLI telemetry
  DO_NOT_TRACK=1                 disable anonymous CLI telemetry
  MOCKATOO_TROUBLESHOOT_URL       override the troubleshoot API URL`;

const SUPABASE_USAGE = `Usage: mockatoo supabase init [--providers google,microsoft,apple] [--url <api-url> --secret-key <key>]

Registers Mockatoo's Google, Microsoft and Apple sign-in as custom OIDC
providers through the Supabase Auth admin API. It reads the local stack's URL
and secret key from \`supabase status\` (\`npx supabase status\` when no
\`supabase\` is on PATH); pass --url for a hosted project. Safe to rerun:
existing providers are left as they are, and the local stack's URL and
publishable key are printed at the end.

Never run it against a production project: the Mockatoo client secret is public.

Options:
  --providers   comma-separated subset of google,microsoft,apple (default: all three)
  --url         API URL of a hosted Supabase project (default: the local stack)
  --secret-key  secret key for the project at --url; falls back to SUPABASE_SECRET_KEY

Environment variables:
  MOCKATOO_URL  Mockatoo service URL, for Mockatoo's own development

Exit codes:
  0  every provider was created or already exists
  1  a provider failed, or the Supabase CLI or local stack is missing

Examples:
  npx -y @mockatoo/mockatoo@latest supabase init
  npx -y @mockatoo/mockatoo@latest supabase init --providers google
  SUPABASE_SECRET_KEY=sb_secret_… npx -y @mockatoo/mockatoo@latest supabase init --url https://<project-ref>.supabase.co`;

// ---------------------------------------------------------------------------
// login

function loginUrlForMachine(): string {
	return resolveTelemetryStatus().configured
		? LOGIN_URL_TELEMETRY_SET
		: LOGIN_URL;
}

async function login(code: string | undefined, envFile: string): Promise<void> {
	if (code === undefined) {
		const url = loginUrlForMachine();
		if (isUnattended()) {
			// An Unattended Run: print the link and exit, never ask. The person
			// pastes the command the page shows, and the agent runs it.
			console.log(`Sign in here: ${url}`);
			console.log(
				"Then paste the code shown on that page into the chat, and run: npx -y @mockatoo/mockatoo@latest login <code>",
			);
			console.log(SHARING_NOTE);
			return;
		}
		openBrowser(url);
		console.log(`Sign in here: ${url}`);
		code = await ask("Paste the code: ");
	}

	const credentials = decodeLoginCode(code);
	if (!credentials)
		throw new CliError(
			`That is not a Mockatoo login code. It starts with ${LOGIN_CODE_PREFIX} and comes from ${LOGIN_URL}.`,
			"invalid_code",
		);
	if (typeof credentials.telemetry === "boolean") {
		writeTelemetryConfig(credentials.telemetry);
	}
	writeCredentials(envFile, credentials);
}

function writeCredentials(envFile: string, credentials: Credentials): void {
	const path = resolve(envFile);
	if (!existsSync(dirname(path)))
		throw new CliError(
			`The directory ${dirname(envFile)} does not exist. Check the --env-file path.`,
			"missing_env_dir",
		);
	const source = existsSync(path) ? readFileSync(path, "utf8") : "";
	writeFileSync(
		path,
		setEnvValues(source, {
			MOCKATOO_TEST_EMAIL: credentials.email,
			MOCKATOO_TEST_PASSWORD: credentials.password,
		}),
	);
	ignoreInGit(path);
	console.log(
		`Wrote MOCKATOO_TEST_EMAIL (${credentials.email}) and MOCKATOO_TEST_PASSWORD to ${relative(process.cwd(), path)}.`,
	);
	console.log(SHARING_NOTE);
	console.log(
		`Next: add the Mockatoo provider to the app's auth config and verify sign-in and consent denial end to end. Steps: ${DOCS_URL}`,
	);
}

/** Asks a person at the terminal; only call it in an Attended Run. */
async function ask(question: string): Promise<string> {
	const readline = createInterface({
		input: process.stdin,
		output: process.stdout,
	});
	try {
		return await readline.question(question);
	} finally {
		readline.close();
	}
}

/** Adds the env file to the repository's .gitignore unless git already ignores it. */
function ignoreInGit(path: string): void {
	const top = spawnSync("git", ["rev-parse", "--show-toplevel"], {
		cwd: dirname(path),
		encoding: "utf8",
	});
	if (top.status !== 0) return; // not in a git repository
	const root = top.stdout.trim();
	const check = spawnSync("git", ["check-ignore", "-q", "--", path], {
		cwd: root,
	});
	if (check.status === 0) return; // already ignored
	const entry = `/${relative(root, path).split("\\").join("/")}`;
	const gitignore = resolve(root, ".gitignore");
	const existing = existsSync(gitignore) ? readFileSync(gitignore, "utf8") : "";
	appendFileSync(
		gitignore,
		`${existing === "" || existing.endsWith("\n") ? "" : "\n"}${entry}\n`,
	);
}

function openBrowser(url: string): void {
	const [command, args] =
		process.platform === "darwin"
			? ["open", [url]]
			: process.platform === "win32"
				? ["cmd", ["/c", "start", "", url]]
				: ["xdg-open", [url]];
	try {
		const child = spawn(command, args, { stdio: "ignore", detached: true });
		child.on("error", () => {}); // no opener installed: the link is printed anyway
		child.unref();
	} catch {}
}

// ---------------------------------------------------------------------------
// init

async function init(
	options: {
		framework?: string;
		envFile: string;
		installSkill: SkillFlag;
	},
	onFramework?: (framework: Framework) => void,
): Promise<void> {
	const pkg = readPackageJson();
	const framework = parseFramework(options.framework) ?? detectFramework(pkg);
	onFramework?.(framework);
	const connector = CONNECTORS[framework];
	const manager = detectPackageManager();

	const installed =
		pkg.dependencies?.[connector] || pkg.devDependencies?.[connector];
	if (installed) {
		console.log(`${connector} is already installed.`);
	} else {
		console.log(`Installing ${connector} with ${manager}…`);
		const result = spawnSync(manager, installArgs(manager, connector), {
			stdio: "inherit",
			shell: process.platform === "win32",
		});
		if (result.status !== 0)
			throw new CliError(
				`${manager} could not install ${connector}.`,
				"install_failed",
			);
	}

	await skillStep({
		flag: options.installSkill,
		unattended: isUnattended(),
		ask,
		install: () =>
			spawnSync("npx", SKILL_INSTALL_ARGS, {
				stdio: "inherit",
				shell: process.platform === "win32",
			}).status === 0,
		log: console.log,
	});

	console.log("");
	await login(undefined, options.envFile);
}

function readPackageJson(): {
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
} {
	if (!existsSync("package.json"))
		throw new CliError(
			"No package.json here. Run mockatoo init in the app's directory.",
			"missing_package_json",
		);
	return JSON.parse(readFileSync("package.json", "utf8"));
}

function parseFramework(value: string | undefined): Framework | undefined {
	if (value === undefined) return undefined;
	if (value === "better-auth" || value === "authjs") return value;
	throw new CliError(
		`Unknown framework "${value}". Use better-auth or authjs.`,
		"unknown_framework",
	);
}

/** Better Auth or Auth.js, from the app's dependencies. Anything else needs --framework. */
function detectFramework(pkg: {
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
}): Framework {
	const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
	const betterAuth = names.includes("better-auth");
	const authjs = names.some(
		(name) => name === "next-auth" || name.startsWith("@auth/"),
	);
	if (betterAuth && authjs)
		throw new CliError(
			"This app uses both Better Auth and Auth.js. Pass --framework better-auth or --framework authjs.",
			"ambiguous_framework",
		);
	if (betterAuth) return "better-auth";
	if (authjs) return "authjs";
	throw new CliError(
		"Could not find Better Auth or Auth.js in package.json. Pass --framework better-auth or --framework authjs.",
		"framework_not_detected",
	);
}

/** Chosen from the lockfile; npm when there isn't one. */
function detectPackageManager(): "pnpm" | "yarn" | "bun" | "npm" {
	if (existsSync("pnpm-lock.yaml")) return "pnpm";
	if (existsSync("yarn.lock")) return "yarn";
	if (existsSync("bun.lock") || existsSync("bun.lockb")) return "bun";
	return "npm";
}

function installArgs(manager: string, name: string): string[] {
	return manager === "npm" ? ["install", name] : ["add", name];
}

// ---------------------------------------------------------------------------
// telemetry

function telemetry(action: string | undefined): void {
	if (action === "status") {
		const { enabled, reason } = resolveTelemetryStatus();
		console.log(
			`Telemetry is ${enabled ? "enabled" : "disabled"} (${reason}).`,
		);
		return;
	}
	if (action === "enable" || action === "disable") {
		const enabled = action === "enable";
		writeTelemetryConfig(enabled);
		const status = resolveTelemetryStatus();
		console.log(
			enabled && !status.enabled
				? `Saved telemetry preference as enabled, but it is currently disabled (${status.reason}).`
				: `Telemetry ${enabled ? "enabled" : "disabled"}.`,
		);
		return;
	}
	throw new CliError(
		`Unknown telemetry action "${action ?? ""}". Run: mockatoo telemetry status|enable|disable`,
		"unknown_command",
	);
}

// ---------------------------------------------------------------------------
// entry point

/** --install-skill, --no-install-skill, or neither; both is a usage error. */
function parseSkillFlag({
	install,
	skip,
}: {
	install?: boolean;
	skip?: boolean;
}): SkillFlag {
	if (install && skip)
		throw new CliError(
			"Pass --install-skill or --no-install-skill, not both.",
			"invalid_args",
		);
	if (install) return "install";
	if (skip) return "skip";
	return undefined;
}

async function main(argv: string[]): Promise<void> {
	const { positionals, values } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: {
			"env-file": { type: "string", short: "e", default: DEFAULT_ENV_FILE },
			framework: { type: "string" },
			"install-skill": { type: "boolean" },
			"no-install-skill": { type: "boolean" },
			port: { type: "string" },
			email: { type: "string" },
			help: { type: "boolean", short: "h" },
			url: { type: "string" },
			"secret-key": { type: "string" },
			providers: { type: "string" },
			fixed: { type: "string" },
			json: { type: "boolean" },
		},
	});
	const [command, arg] = positionals;
	const envFile = values["env-file"] ?? DEFAULT_ENV_FILE;

	if (command === "supabase") {
		if (values.help) {
			console.log(SUPABASE_USAGE);
			return;
		}
		if (arg !== "init")
			throw new CliError(
				`Unknown command ${arg ? `"mockatoo supabase ${arg}"` : '"mockatoo supabase"'}. Run: mockatoo supabase init`,
				"unknown_command",
			);
		const extra = positionals.slice(2)[0];
		if (extra !== undefined)
			throw new CliError(
				`Unexpected argument "${extra}". Run: mockatoo supabase init --help`,
				"invalid_args",
			);
		for (const option of [
			"framework",
			"install-skill",
			"no-install-skill",
		] as const) {
			if (values[option] !== undefined)
				throw new CliError(
					`--${option} is not an option of mockatoo supabase init. Run: mockatoo supabase init --help`,
					"invalid_args",
				);
		}
		try {
			await supabaseInit(
				{
					url: values.url,
					secretKey: values.url
						? (values["secret-key"] ?? process.env.SUPABASE_SECRET_KEY)
						: values["secret-key"],
					providers: values.providers,
					origin: ORIGIN,
				},
				{
					fetch,
					runStatus: runSupabaseStatus,
					log: console.log,
					error: console.error,
				},
			);
			await sendTelemetryEvent({
				command: "supabase init",
				success: true,
				cliVersion: CLI_VERSION,
			});
		} catch (error) {
			await sendTelemetryEvent({
				command: "supabase init",
				success: false,
				errorKind: error instanceof CliError ? error.errorKind : "unexpected",
				cliVersion: CLI_VERSION,
			});
			throw error;
		}
		return;
	}
	if (values.help || command === undefined || command === "help") {
		console.log(USAGE);
		return;
	}
	if (command === "telemetry") {
		telemetry(arg);
		return;
	}
	if (command === "local") {
		const rawPort = values.port;
		const parsedPort = rawPort === undefined ? undefined : Number(rawPort);
		if (
			rawPort !== undefined &&
			(rawPort.trim() === "" ||
				parsedPort === undefined ||
				!Number.isInteger(parsedPort) ||
				parsedPort < 0 ||
				parsedPort > 65535)
		)
			throw new CliError(`Invalid port "${rawPort}".`, "invalid_args");
		let mock: Awaited<ReturnType<typeof startLocalMock>>;
		try {
			mock = await startLocalMock({
				port: parsedPort,
				email: values.email,
			});
		} catch (error) {
			if (error instanceof Error && error.message.startsWith("Port "))
				throw new CliError(error.message, "invalid_args");
			throw error;
		}
		let closing = false;
		const close = async () => {
			if (closing) {
				process.exit(1);
				return;
			}
			closing = true;
			await new Promise<void>((resolve) => setTimeout(resolve, 25));
			await mock.close();
			process.exit(0);
		};
		process.on("SIGINT", close);
		process.on("SIGTERM", close);
		console.log(`Mockatoo local mock (GitHub, happy path only) at ${mock.url}`);
		console.log(
			`Set MOCKATOO_URL=${mock.url}, MOCKATOO_TEST_EMAIL=${mock.email} and MOCKATOO_TEST_PASSWORD=local (any value works) for your app and tests.`,
		);
		return;
	}
	if (command === "troubleshoot") {
		await runTroubleshoot({
			query: positionals.slice(1).join(" ") || undefined,
			fixed: values.fixed,
			json: values.json,
			isTTY: process.stdin.isTTY,
			cliVersion: CLI_VERSION,
		});
		return;
	}
	const skillFlag = parseSkillFlag({
		install: values["install-skill"],
		skip: values["no-install-skill"],
	});

	if (command === "login" || command === "init") {
		let framework: Framework | undefined;
		try {
			if (command === "login") {
				await login(arg, envFile);
			} else {
				await init(
					{ framework: values.framework, envFile, installSkill: skillFlag },
					(detected) => {
						framework = detected;
					},
				);
			}
			await sendTelemetryEvent({
				command,
				framework,
				success: true,
				cliVersion: CLI_VERSION,
			});
		} catch (error) {
			await sendTelemetryEvent({
				command,
				framework,
				success: false,
				errorKind: error instanceof CliError ? error.errorKind : "unexpected",
				cliVersion: CLI_VERSION,
			});
			throw error;
		}
		return;
	}
	throw new CliError(
		`Unknown command "${command}".\n\n${USAGE}`,
		"unknown_command",
	);
}

main(process.argv.slice(2)).catch((error: unknown) => {
	console.error(error instanceof CliError ? error.message : error);
	process.exit(error instanceof CliError ? error.exitCode : 1);
});
