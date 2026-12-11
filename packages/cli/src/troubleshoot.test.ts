import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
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
