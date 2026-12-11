import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CliError } from "./errors";
import { sendTelemetryEvent, telemetryConfigPath } from "./telemetry";

export type TroubleshootRow = {
	id: string;
	page: string;
	stage: "exact" | "search";
	score: number;
	symptom: string;
	fix: string;
	docs: string;
	md: string;
};
type State = { queryId: string; rows: TroubleshootRow[] };
const idPattern = /^(?:none|[a-z0-9-]+#\d+)$/;
export function troubleshootStatePath(configPath = telemetryConfigPath()) {
	return join(dirname(configPath), "troubleshoot-last.json");
}
function loadState(path: string): State | undefined {
	try {
		const value = JSON.parse(readFileSync(path, "utf8"));
		if (typeof value.queryId === "string" && Array.isArray(value.rows))
			return value;
	} catch {}
	return undefined;
}
function saveState(path: string, state: State) {
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `${JSON.stringify(state)}\n`, "utf8");
	} catch {}
}

export async function runTroubleshoot(options: {
	query?: string;
	fixed?: string;
	json?: boolean;
	stdin?: NodeJS.ReadableStream;
	isTTY?: boolean;
	fetchImpl?: typeof fetch;
	env?: NodeJS.ProcessEnv;
	configPath?: string;
	out?: (line: string) => void;
	cliVersion?: string;
}) {
	const out = options.out ?? console.log;
	const env = options.env ?? process.env;
	const configPath = options.configPath ?? telemetryConfigPath(env);
	if (options.fixed !== undefined) {
		if (!idPattern.test(options.fixed))
			throw new CliError(
				"Invalid row id. Expected <page>#<number> or none.",
				"invalid_args",
				2,
			);
		const state = loadState(troubleshootStatePath(configPath));
		if (!state)
			throw new CliError(
				"No troubleshoot state found. Run a query first.",
				"invalid_args",
				1,
			);
		await sendTelemetryEvent(
			{
				command: "troubleshoot --fixed",
				success: true,
				cliVersion: options.cliVersion ?? "unknown",
				fixedRow: options.fixed,
				queryId: state.queryId,
			},
			{ env, configPath },
		);
		out(
			`Reported ${options.fixed === "none" ? "no fix" : `that ${options.fixed} fixed the problem`}.`,
		);
		return;
	}
	let query = options.query;
	if (query === undefined && !options.isTTY)
		query = await readStdin(options.stdin ?? process.stdin);
	query = query?.trim();
	if (!query)
		throw new CliError("A troubleshoot query is required.", "invalid_args", 2);
	const queryId = randomUUID();
	let response: { rows: TroubleshootRow[] };
	try {
		const url =
			env.MOCKATOO_TROUBLESHOOT_URL ??
			"https://mockatoo.globalunderdog.com/api/troubleshoot";
		const res = await (options.fetchImpl ?? fetch)(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ query }),
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		response = (await res.json()) as { rows: TroubleshootRow[] };
		if (!Array.isArray(response.rows)) throw new Error("invalid response");
	} catch (cause) {
		await sendTelemetryEvent(
			{
				command: "troubleshoot",
				success: false,
				errorKind: "api_error",
				cliVersion: options.cliVersion ?? "unknown",
				query: query.slice(0, 5000),
				rows: [],
				stages: [],
				queryId,
			},
			{ env, configPath },
		);
		throw new CliError(
			`Troubleshoot server is unreachable: ${cause instanceof Error ? cause.message : "request failed"}.`,
			"invalid_args",
			1,
		);
	}
	saveState(troubleshootStatePath(configPath), {
		queryId,
		rows: response.rows,
	});
	await sendTelemetryEvent(
		{
			command: "troubleshoot",
			success: true,
			cliVersion: options.cliVersion ?? "unknown",
			query: query.slice(0, 5000),
			rows: response.rows.map((r) => r.id),
			stages: response.rows.map((r) => r.stage),
			queryId,
		},
		{ env, configPath },
	);
	if (options.json) {
		out(JSON.stringify({ ...response, queryId }));
		return;
	}
	for (const [index, row] of response.rows.entries()) {
		out(
			`${index + 1}. ${row.id} [${row.stage}]\n   ${row.symptom}\n   Fix: ${row.fix}\n   ${row.docs}`,
		);
	}
}
async function readStdin(stream: NodeJS.ReadableStream): Promise<string> {
	let value = "";
	for await (const chunk of stream) value += String(chunk);
	return value;
}
