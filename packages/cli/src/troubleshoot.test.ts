import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CliError } from "./errors";
import { runTroubleshoot, troubleshootStatePath } from "./troubleshoot";

const rows = [
	{
		id: "supabase#1",
		page: "supabase",
		stage: "exact" as const,
		score: 1,
		symptom: "Invalid origin",
		fix: "Set the origin.",
		docs: "https://docs",
		md: "https://md",
	},
];
function setup() {
	const configPath = join(
		mkdtempSync(join(tmpdir(), "mockatoo-troubleshoot-")),
		"telemetry.json",
	);
	return { configPath, env: { MOCKATOO_URL: "http://localhost:3000" } };
}

describe("troubleshoot CLI", () => {
	it("rejects a missing TTY query and reads non-TTY stdin", async () => {
		await expect(runTroubleshoot({ isTTY: true })).rejects.toMatchObject({
			exitCode: 2,
		});
		const stdin = new PassThrough();
		stdin.end("piped error");
		const output: string[] = [];
		const setupOptions = setup();
		await runTroubleshoot({
			...setupOptions,
			stdin,
			isTTY: false,
			out: (line) => output.push(line),
			fetchImpl: async () => Response.json({ rows }),
		});
		expect(output[0]).toContain("supabase#1");
	});

	it("round-trips state without persisting the query text", async () => {
		const options = setup();
		await runTroubleshoot({
			...options,
			query: "secret query",
			fetchImpl: async () => Response.json({ rows }),
		});
		const state = readFileSync(
			troubleshootStatePath(options.configPath),
			"utf8",
		);
		expect(state).toContain("queryId");
		expect(state).not.toContain("secret query");
		await expect(
			runTroubleshoot({ ...options, fixed: "bad" }),
		).rejects.toMatchObject({ exitCode: 2 });
		await expect(
			runTroubleshoot({ ...options, fixed: "none" }),
		).resolves.toBeUndefined();
	});

	it("prints --json with the queryId and rejects --fixed without state", async () => {
		const options = setup();
		const output: string[] = [];
		await runTroubleshoot({
			...options,
			query: "x",
			json: true,
			out: (line) => output.push(line),
			fetchImpl: async () => Response.json({ rows }),
		});
		const parsed = JSON.parse(output[0]) as {
			rows: unknown[];
			queryId: string;
		};
		expect(parsed.rows).toEqual(rows);
		expect(parsed.queryId).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
		);
		await expect(
			runTroubleshoot({ ...setup(), fixed: "none" }),
		).rejects.toMatchObject({
			exitCode: 1,
			message: expect.stringContaining("Run a query first"),
		});
	});

	it("reports unreachable servers as exit 1", async () => {
		const options = setup();
		try {
			await runTroubleshoot({
				...options,
				query: "error",
				fetchImpl: async () => {
					throw new Error("offline");
				},
			});
			throw new Error("expected failure");
		} catch (error) {
			expect(error).toBeInstanceOf(CliError);
			expect((error as CliError).exitCode).toBe(1);
		}
	});
});

describe("troubleshoot telemetry", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	function posthogBodies(fetchMock: ReturnType<typeof vi.fn>) {
		return fetchMock.mock.calls
			.filter(([url]) => String(url).includes("posthog.com"))
			.map(([, init]) => JSON.parse(String(init?.body)));
	}

	it("sends query and feedback events when telemetry is enabled", async () => {
		const fetchMock = vi.fn(async () => new Response("{}"));
		vi.stubGlobal("fetch", fetchMock);
		const configPath = join(
			mkdtempSync(join(tmpdir(), "mockatoo-troubleshoot-")),
			"telemetry.json",
		);
		const env = { MOCKATOO_TELEMETRY: "1" };
		await runTroubleshoot({
			env,
			configPath,
			query: "boom",
			fetchImpl: async () => Response.json({ rows }),
		});
		const queryEvent = posthogBodies(fetchMock).at(-1);
		expect(queryEvent).toMatchObject({
			event: "cli_command_run",
			properties: {
				command: "troubleshoot",
				query: "boom",
				rows: ["supabase#1"],
				stages: ["exact"],
			},
		});
		expect(queryEvent.properties.query_id).toBeTruthy();
		await runTroubleshoot({ env, configPath, fixed: "supabase#1" });
		const feedbackEvent = posthogBodies(fetchMock).at(-1);
		expect(feedbackEvent).toMatchObject({
			event: "cli_command_run",
			properties: {
				command: "troubleshoot --fixed",
				fixed_row: "supabase#1",
				query_id: queryEvent.properties.query_id,
			},
		});
	});

	it("caps the logged query at 5000 characters", async () => {
		const fetchMock = vi.fn(async () => new Response("{}"));
		vi.stubGlobal("fetch", fetchMock);
		await runTroubleshoot({
			env: { MOCKATOO_TELEMETRY: "1" },
			configPath: join(
				mkdtempSync(join(tmpdir(), "mockatoo-troubleshoot-")),
				"telemetry.json",
			),
			query: "x".repeat(9000),
			fetchImpl: async () => Response.json({ rows }),
		});
		const sent = posthogBodies(fetchMock).at(-1);
		expect(sent.properties.query).toHaveLength(5000);
	});

	it("sends no telemetry when MOCKATOO_URL disables it", async () => {
		const fetchMock = vi.fn(async () => new Response("{}"));
		vi.stubGlobal("fetch", fetchMock);
		const options = setup();
		await runTroubleshoot({
			...options,
			query: "x",
			fetchImpl: async () => Response.json({ rows }),
		});
		await runTroubleshoot({ ...options, fixed: "none" });
		expect(posthogBodies(fetchMock)).toEqual([]);
	});
});
