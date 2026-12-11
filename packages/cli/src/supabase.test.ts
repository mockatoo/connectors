import { describe, expect, it, vi } from "vitest";
import {
	createProvider,
	parseProviders,
	providerBody,
	type RunResult,
	runSupabaseStatus,
	supabaseInit,
} from "./supabase";

const ORIGIN = "https://mock.example";
const HOSTED_URL = "https://proj.supabase.co/";

const jsonResponse = (body: unknown, status: number) =>
	new Response(JSON.stringify(body), { status });

const stackRun = (overrides: Record<string, unknown> = {}): RunResult => ({
	status: 0,
	stdout: JSON.stringify({
		API_URL: "http://127.0.0.1:54321",
		SECRET_KEY: "sb_secret_local",
		PUBLISHABLE_KEY: "sb_publishable_local",
		...overrides,
	}),
	stderr: "",
});

const deps = (
	fetchMock: typeof fetch,
	runStatus: () => RunResult = stackRun,
) => ({
	fetch: fetchMock,
	runStatus,
	log: vi.fn<(line: string) => void>(),
	error: vi.fn<(line: string) => void>(),
});

const bodyOf = (init?: RequestInit) => JSON.parse(String(init?.body));

describe("parseProviders", () => {
	it("defaults to all providers, then trims, dedupes and orders", () => {
		expect(parseProviders(undefined)).toEqual(["google", "microsoft", "apple"]);
		expect(parseProviders(" apple ,google,apple")).toEqual(["google", "apple"]);
	});

	it("names the bad value and the valid choices", () => {
		expect(() => parseProviders("google,azure")).toThrow(
			'Unknown provider "azure". Use google, microsoft or apple.',
		);
	});
});

describe("providerBody", () => {
	it("builds the exact provider bodies", () => {
		expect(providerBody("google", ORIGIN)).toEqual({
			identifier: "custom:mockatoo-google",
			name: "Mockatoo (Google)",
			provider_type: "oidc",
			client_id: "mockatoo",
			client_secret: "mockatoo-secret",
			issuer: `${ORIGIN}/google`,
			scopes: ["openid", "email", "profile"],
		});
		expect(providerBody("microsoft", ORIGIN).issuer).toBe(
			`${ORIGIN}/login.microsoftonline.com/00000000-0000-4000-8000-000000000001/v2.0`,
		);
		expect(providerBody("apple", ORIGIN).authorization_params).toEqual({
			response_mode: "form_post",
		});
	});
});

describe("createProvider", () => {
	it("prefers msg, then message, error_description, error, then raw text", async () => {
		const fail = (body: string, status: number) =>
			createProvider({
				url: HOSTED_URL,
				secretKey: "sk",
				body: providerBody("google", ORIGIN),
				fetch: async () => new Response(body, { status }),
			});
		expect(await fail('{"msg":"first","message":"second"}', 500)).toEqual({
			outcome: "failed",
			message: "HTTP 500: first",
		});
		expect(await fail('{"error_description":"issuer mismatch"}', 500)).toEqual({
			outcome: "failed",
			message: "HTTP 500: issuer mismatch",
		});
		expect(await fail('{"error":"bad"}', 500)).toEqual({
			outcome: "failed",
			message: "HTTP 500: bad",
		});
		expect(await fail("<html>boom</html>", 502)).toEqual({
			outcome: "failed",
			message: "HTTP 502: <html>boom</html>",
		});
	});
});

describe("runSupabaseStatus", () => {
	const ARGS = ["status", "-o", "json"];
	const missing = (command: string): RunResult => ({
		status: null,
		stdout: "",
		stderr: "",
		error: Object.assign(new Error(`spawn ${command} ENOENT`), {
			code: "ENOENT",
		}),
	});

	it("runs supabase when it is on PATH", () => {
		const spawn = vi.fn((_command: string, _args: string[]) => stackRun());
		expect(runSupabaseStatus(spawn)).toEqual(stackRun());
		expect(spawn.mock.calls).toEqual([["supabase", ARGS]]);
	});

	it("falls back to npx supabase when supabase is missing", () => {
		const spawn = vi.fn((command: string, _args: string[]) =>
			command === "supabase" ? missing(command) : stackRun(),
		);
		expect(runSupabaseStatus(spawn)).toEqual(stackRun());
		expect(spawn.mock.calls).toEqual([
			["supabase", ARGS],
			["npx", ["--yes", "supabase", ...ARGS]],
		]);
	});

	it("falls back when the Windows shell can't find supabase (exit 9009)", () => {
		const spawn = vi.fn((command: string, _args: string[]) =>
			command === "supabase"
				? { status: 9009, stdout: "", stderr: "not recognized" }
				: stackRun(),
		);
		expect(runSupabaseStatus(spawn)).toEqual(stackRun());
		expect(spawn).toHaveBeenCalledTimes(2);
	});

	it("reports a missing CLI when neither supabase nor npx runs", async () => {
		const spawn = (command: string) => missing(command);
		await expect(
			supabaseInit(
				{ origin: ORIGIN },
				deps(vi.fn<typeof fetch>(), () => runSupabaseStatus(spawn)),
			),
		).rejects.toMatchObject({
			errorKind: "supabase_cli_missing",
			message:
				"Could not run the Supabase CLI (`supabase`, or `npx supabase` as a fallback). Install it, or run this through your package manager, e.g. `pnpm exec mockatoo supabase init`.",
		});
	});
});

describe("supabaseInit", () => {
	it("posts each provider to the Auth admin API with the exact body, trimming the url", async () => {
		const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}, 201));
		await supabaseInit(
			{ origin: ORIGIN, url: HOSTED_URL, secretKey: "sk" },
			deps(fetchMock),
		);
		expect(fetchMock).toHaveBeenCalledTimes(3);
		const [requestUrl, requestInit] = fetchMock.mock.calls[0];
		expect(requestUrl).toBe(
			"https://proj.supabase.co/auth/v1/admin/custom-providers",
		);
		expect(requestInit?.method).toBe("POST");
		expect(requestInit?.headers).toEqual({
			apikey: "sk",
			Authorization: "Bearer sk",
			"Content-Type": "application/json",
		});
		expect(bodyOf(requestInit)).toEqual({
			identifier: "custom:mockatoo-google",
			name: "Mockatoo (Google)",
			provider_type: "oidc",
			client_id: "mockatoo",
			client_secret: "mockatoo-secret",
			issuer: `${ORIGIN}/google`,
			scopes: ["openid", "email", "profile"],
		});
		expect(bodyOf(fetchMock.mock.calls[1][1])).toEqual({
			identifier: "custom:mockatoo-microsoft",
			name: "Mockatoo (Microsoft)",
			provider_type: "oidc",
			client_id: "mockatoo",
			client_secret: "mockatoo-secret",
			issuer: `${ORIGIN}/login.microsoftonline.com/00000000-0000-4000-8000-000000000001/v2.0`,
			scopes: ["openid", "email", "profile"],
		});
		expect(bodyOf(fetchMock.mock.calls[2][1])).toEqual({
			identifier: "custom:mockatoo-apple",
			name: "Mockatoo (Apple)",
			provider_type: "oidc",
			client_id: "mockatoo",
			client_secret: "mockatoo-secret",
			issuer: `${ORIGIN}/apple`,
			scopes: ["openid", "email"],
			authorization_params: { response_mode: "form_post" },
		});
	});

	it("reports created, already exists, and Supabase's message, then throws supabase_failed", async () => {
		const fetchMock = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 201 }))
			.mockResolvedValueOnce(
				jsonResponse({ error_code: "conflict", msg: "exists" }, 400),
			)
			.mockResolvedValueOnce(
				jsonResponse({ msg: "provider limit reached" }, 422),
			);
		const d = deps(fetchMock);
		await expect(
			supabaseInit({ origin: ORIGIN, url: HOSTED_URL, secretKey: "sk" }, d),
		).rejects.toMatchObject({
			errorKind: "supabase_failed",
			message: "Some providers were not registered; see the errors above.",
		});
		expect(d.log).toHaveBeenCalledWith("created custom:mockatoo-google");
		expect(d.log).toHaveBeenCalledWith(
			"custom:mockatoo-microsoft already exists",
		);
		expect(d.error).toHaveBeenCalledWith(
			"custom:mockatoo-apple failed: HTTP 422: provider limit reached",
		);
	});

	it("treats a 400 that is not a conflict as a failure", async () => {
		const fetchMock = vi.fn<typeof fetch>(async () =>
			jsonResponse({ message: "Bad issuer" }, 400),
		);
		const d = deps(fetchMock);
		await expect(
			supabaseInit(
				{
					origin: ORIGIN,
					url: HOSTED_URL,
					secretKey: "sk",
					providers: "google",
				},
				d,
			),
		).rejects.toMatchObject({ errorKind: "supabase_failed" });
		expect(d.error).toHaveBeenCalledWith(
			"custom:mockatoo-google failed: HTTP 400: Bad issuer",
		);
	});

	it("reports a network error as a failure", async () => {
		const fetchMock = vi.fn<typeof fetch>(async () => {
			throw new Error("getaddrinfo EAI_AGAIN");
		});
		const d = deps(fetchMock);
		await expect(
			supabaseInit(
				{
					origin: ORIGIN,
					url: HOSTED_URL,
					secretKey: "sk",
					providers: "google",
				},
				d,
			),
		).rejects.toMatchObject({ errorKind: "supabase_failed" });
		expect(d.error).toHaveBeenCalledWith(
			"custom:mockatoo-google failed: getaddrinfo EAI_AGAIN",
		);
	});

	it("registers only the requested providers", async () => {
		const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}, 200));
		await supabaseInit(
			{
				origin: ORIGIN,
				url: HOSTED_URL,
				secretKey: "sk",
				providers: "google,apple",
			},
			deps(fetchMock),
		);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(bodyOf(fetchMock.mock.calls[0][1]).identifier).toBe(
			"custom:mockatoo-google",
		);
		expect(bodyOf(fetchMock.mock.calls[1][1]).identifier).toBe(
			"custom:mockatoo-apple",
		);
	});

	it("rejects an unknown provider before any request or status call", async () => {
		const fetchMock = vi.fn<typeof fetch>();
		const runStatus = vi.fn<() => RunResult>();
		await expect(
			supabaseInit(
				{ origin: ORIGIN, providers: "google,bogus" },
				{ fetch: fetchMock, runStatus, log: vi.fn(), error: vi.fn() },
			),
		).rejects.toThrow('Unknown provider "bogus"');
		expect(fetchMock).not.toHaveBeenCalled();
		expect(runStatus).not.toHaveBeenCalled();
	});

	it("reads the local stack's URL and keys, and prints them for the env file", async () => {
		const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}, 201));
		const d = deps(fetchMock);
		await supabaseInit({ origin: ORIGIN }, d);
		expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
			apikey: "sb_secret_local",
		});
		expect(d.log).toHaveBeenNthCalledWith(
			1,
			"Registering Mockatoo providers on http://127.0.0.1:54321",
		);
		expect(d.log).toHaveBeenNthCalledWith(
			5,
			"Supabase URL: http://127.0.0.1:54321",
		);
		expect(d.log).toHaveBeenNthCalledWith(
			6,
			"Publishable key: sb_publishable_local",
		);
	});

	it("falls back to SERVICE_ROLE_KEY and ANON_KEY", async () => {
		const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}, 201));
		const d = deps(fetchMock, () =>
			stackRun({
				SECRET_KEY: undefined,
				PUBLISHABLE_KEY: undefined,
				SERVICE_ROLE_KEY: "service-role",
				ANON_KEY: "anon",
			}),
		);
		await supabaseInit({ origin: ORIGIN }, d);
		expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
			apikey: "service-role",
		});
		expect(d.log).toHaveBeenCalledWith("Publishable key: anon");
	});

	it("reports a stack that is not running, including unparsable status output", async () => {
		const run = (result: RunResult) =>
			deps(vi.fn<typeof fetch>(), () => result);
		await expect(
			supabaseInit(
				{ origin: ORIGIN },
				run({ status: 1, stdout: "", stderr: "not running" }),
			),
		).rejects.toMatchObject({
			errorKind: "supabase_not_running",
			message:
				"No running local Supabase stack found. Start it with `supabase start`, or pass --url and --secret-key for a hosted project.",
		});
		await expect(
			supabaseInit(
				{ origin: ORIGIN },
				run({ status: 0, stdout: "no json here", stderr: "" }),
			),
		).rejects.toMatchObject({ errorKind: "supabase_not_running" });
	});

	it("reports a missing Supabase CLI", async () => {
		const runStatus = () => ({
			status: null,
			stdout: "",
			stderr: "",
			error: Object.assign(new Error("spawn supabase ENOENT"), {
				code: "ENOENT",
			}),
		});
		await expect(
			supabaseInit({ origin: ORIGIN }, deps(vi.fn<typeof fetch>(), runStatus)),
		).rejects.toMatchObject({ errorKind: "supabase_cli_missing" });
	});

	it("requires a secret key with --url and never runs supabase status", async () => {
		const fetchMock = vi.fn<typeof fetch>();
		const runStatus = vi.fn<() => RunResult>();
		await expect(
			supabaseInit(
				{ origin: ORIGIN, url: HOSTED_URL },
				{ fetch: fetchMock, runStatus, log: vi.fn(), error: vi.fn() },
			),
		).rejects.toThrow(
			"Pass --secret-key or set SUPABASE_SECRET_KEY with --url.",
		);
		expect(runStatus).not.toHaveBeenCalled();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("rejects --secret-key without --url", async () => {
		await expect(
			supabaseInit(
				{ origin: ORIGIN, secretKey: "sk" },
				deps(vi.fn<typeof fetch>()),
			),
		).rejects.toThrow(
			"--secret-key needs --url; without --url the local stack's key is used.",
		);
	});

	it("never prints the local URL and publishable key for a hosted project", async () => {
		const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}, 201));
		const d = deps(fetchMock, () => {
			throw new Error("runStatus must not be called for a hosted project");
		});
		await supabaseInit({ origin: ORIGIN, url: HOSTED_URL, secretKey: "sk" }, d);
		expect(d.log.mock.calls.map((call) => call[0])).toEqual([
			`Registering Mockatoo providers on ${HOSTED_URL}`,
			"created custom:mockatoo-google",
			"created custom:mockatoo-microsoft",
			"created custom:mockatoo-apple",
		]);
	});
});
