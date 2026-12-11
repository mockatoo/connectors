import { spawnSync } from "node:child_process";
import { CliError } from "./errors";

export type SupabaseProvider = "google" | "microsoft" | "apple";

export const SUPABASE_PROVIDERS: SupabaseProvider[] = [
	"google",
	"microsoft",
	"apple",
];

/** What runStatus returns: `supabase status -o json` as text. */
export type RunResult = {
	status: number | null;
	stdout: string;
	stderr: string;
	error?: NodeJS.ErrnoException;
};

export type Spawn = (command: string, args: string[]) => RunResult;

const spawnCommand: Spawn = (command, args) => {
	const result = spawnSync(command, args, {
		encoding: "utf8",
		shell: process.platform === "win32",
	});
	return {
		status: result.status,
		stdout: result.stdout,
		stderr: result.stderr,
		...(result.error ? { error: result.error } : {}),
	};
};

/** ENOENT without a shell; exit 9009 is cmd.exe's "is not recognized" on Windows. */
const commandMissing = (result: RunResult): boolean =>
	result.error?.code === "ENOENT" || result.status === 9009;

/**
 * Runs `supabase status -o json` in the current directory, falling back to
 * `npx --yes supabase` when no `supabase` program is on PATH.
 */
export function runSupabaseStatus(spawn: Spawn = spawnCommand): RunResult {
	const args = ["status", "-o", "json"];
	const result = spawn("supabase", args);
	if (!commandMissing(result)) return result;
	return spawn("npx", ["--yes", "supabase", ...args]);
}

type ProviderBody = {
	identifier: string;
	name: string;
	provider_type: "oidc";
	client_id: string;
	client_secret: string;
	issuer: string;
	scopes: string[];
	authorization_params?: Record<string, string>;
};

const identifier = (provider: SupabaseProvider): string =>
	`custom:mockatoo-${provider}`;

export function providerBody(
	provider: SupabaseProvider,
	origin: string,
): ProviderBody {
	const shared = {
		provider_type: "oidc" as const,
		client_id: "mockatoo",
		client_secret: "mockatoo-secret",
	};
	if (provider === "google")
		return {
			identifier: identifier(provider),
			name: "Mockatoo (Google)",
			...shared,
			issuer: `${origin}/google`,
			scopes: ["openid", "email", "profile"],
		};
	if (provider === "microsoft") {
		// Supabase checks the discovery issuer exactly, so the tenant is fixed
		// (the multi-tenant `common` document names a {tenantid} placeholder).
		return {
			identifier: identifier(provider),
			name: "Mockatoo (Microsoft)",
			...shared,
			issuer: `${origin}/login.microsoftonline.com/00000000-0000-4000-8000-000000000001/v2.0`,
			scopes: ["openid", "email", "profile"],
		};
	}
	// Apple requires response_mode=form_post when the email scope is requested;
	// Supabase Auth accepts the POST on its callback.
	return {
		identifier: identifier(provider),
		name: "Mockatoo (Apple)",
		...shared,
		issuer: `${origin}/apple`,
		scopes: ["openid", "email"],
		authorization_params: { response_mode: "form_post" },
	};
}

export function parseProviders(value: string | undefined): SupabaseProvider[] {
	if (value === undefined) return [...SUPABASE_PROVIDERS];
	const requested = value.split(",").map((part) => part.trim());
	for (const part of requested) {
		if (!SUPABASE_PROVIDERS.includes(part as SupabaseProvider))
			throw new CliError(
				`Unknown provider "${part}". Use google, microsoft or apple.`,
				"invalid_args",
			);
	}
	return SUPABASE_PROVIDERS.filter((provider) => requested.includes(provider));
}

export type LocalStack = {
	url: string;
	secretKey: string;
	publishableKey?: string;
};

export function readLocalStack(run: () => RunResult): LocalStack {
	const notRunning = () =>
		new CliError(
			"No running local Supabase stack found. Start it with `supabase start`, or pass --url and --secret-key for a hosted project.",
			"supabase_not_running",
		);
	const result = run();
	if (commandMissing(result))
		throw new CliError(
			"Could not run the Supabase CLI (`supabase`, or `npx supabase` as a fallback). Install it, or run this through your package manager, e.g. `pnpm exec mockatoo supabase init`.",
			"supabase_cli_missing",
		);
	if (result.status !== 0) throw notRunning();
	let parsed: unknown;
	try {
		parsed = JSON.parse(result.stdout);
	} catch {
		throw notRunning();
	}
	if (typeof parsed !== "object" || parsed === null) throw notRunning();
	const status = parsed as Record<string, unknown>;
	const url = status.API_URL;
	const secretKey = status.SECRET_KEY ?? status.SERVICE_ROLE_KEY;
	if (typeof url !== "string" || url === "") throw notRunning();
	if (typeof secretKey !== "string" || secretKey === "") throw notRunning();
	const publishableKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
	return {
		url,
		secretKey,
		...(typeof publishableKey === "string" && publishableKey !== ""
			? { publishableKey }
			: {}),
	};
}

type CreateResult =
	| { outcome: "created" }
	| { outcome: "exists" }
	| { outcome: "failed"; message: string };

const ADMIN_PROVIDERS_PATH = "/auth/v1/admin/custom-providers";
const MAX_MESSAGE_LENGTH = 300;

const parseJsonObject = (text: string): Record<string, unknown> | undefined => {
	try {
		const parsed: unknown = JSON.parse(text);
		return typeof parsed === "object" && parsed !== null
			? (parsed as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
};

const stringField = (
	parsed: Record<string, unknown> | undefined,
	key: string,
): string | undefined => {
	const value = parsed?.[key];
	return typeof value === "string" && value !== "" ? value : undefined;
};

export async function createProvider({
	url,
	secretKey,
	body,
	fetch: doFetch,
}: {
	url: string;
	secretKey: string;
	body: ProviderBody;
	fetch: typeof fetch;
}): Promise<CreateResult> {
	let response: Response;
	try {
		response = await doFetch(
			`${url.replace(/\/$/, "")}${ADMIN_PROVIDERS_PATH}`,
			{
				method: "POST",
				headers: {
					apikey: secretKey,
					Authorization: `Bearer ${secretKey}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(body),
			},
		);
	} catch (error) {
		return {
			outcome: "failed",
			message: error instanceof Error ? error.message : String(error),
		};
	}
	const text = await response.text();
	if (response.status === 200 || response.status === 201)
		return { outcome: "created" };
	const parsed = parseJsonObject(text);
	if (response.status === 400 && parsed?.error_code === "conflict")
		return { outcome: "exists" };
	const detail =
		stringField(parsed, "msg") ??
		stringField(parsed, "message") ??
		stringField(parsed, "error_description") ??
		stringField(parsed, "error") ??
		text.trim().slice(0, MAX_MESSAGE_LENGTH);
	return { outcome: "failed", message: `HTTP ${response.status}: ${detail}` };
}

export type SupabaseInitOptions = {
	url?: string;
	secretKey?: string;
	providers?: string;
	origin: string;
};

export type SupabaseInitDeps = {
	fetch: typeof fetch;
	runStatus: () => RunResult;
	log: (line: string) => void;
	error: (line: string) => void;
};

export type ProviderResult =
	| { provider: SupabaseProvider; outcome: "created" }
	| { provider: SupabaseProvider; outcome: "exists" }
	| { provider: SupabaseProvider; outcome: "failed"; message: string };

export async function supabaseInit(
	options: SupabaseInitOptions,
	deps: SupabaseInitDeps,
): Promise<ProviderResult[]> {
	const providers = parseProviders(options.providers);
	if (options.secretKey !== undefined && options.url === undefined)
		throw new CliError(
			"--secret-key needs --url; without --url the local stack's key is used.",
			"invalid_args",
		);

	let url: string;
	let secretKey: string;
	let local: boolean;
	let publishableKey: string | undefined;
	if (options.url !== undefined) {
		if (!options.secretKey)
			throw new CliError(
				"Pass --secret-key or set SUPABASE_SECRET_KEY with --url.",
				"invalid_args",
			);
		url = options.url;
		secretKey = options.secretKey;
		local = false;
	} else {
		const stack = readLocalStack(deps.runStatus);
		url = stack.url;
		secretKey = stack.secretKey;
		publishableKey = stack.publishableKey;
		local = true;
	}

	deps.log(`Registering Mockatoo providers on ${url}`);

	const results: ProviderResult[] = [];
	for (const provider of providers) {
		const result = await createProvider({
			url,
			secretKey,
			body: providerBody(provider, options.origin),
			fetch: deps.fetch,
		});
		const id = identifier(provider);
		if (result.outcome === "failed") {
			deps.error(`${id} failed: ${result.message}`);
			results.push({ provider, outcome: "failed", message: result.message });
		} else {
			deps.log(
				result.outcome === "created" ? `created ${id}` : `${id} already exists`,
			);
			results.push({ provider, outcome: result.outcome });
		}
	}

	if (local) {
		deps.log(`Supabase URL: ${url}`);
		if (publishableKey !== undefined)
			deps.log(`Publishable key: ${publishableKey}`);
	}

	if (results.some((result) => result.outcome === "failed"))
		throw new CliError(
			"Some providers were not registered; see the errors above.",
			"supabase_failed",
		);
	return results;
}
