import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { startLocalMock } from "./local";

const processes: ReturnType<typeof spawn>[] = [];
afterEach(() => {
	for (const process of processes) process.kill("SIGTERM");
});

describe("mockatoo local", () => {
	it("starts, serves a login page, and closes on SIGTERM", async () => {
		const child = spawn(
			process.execPath,
			[
				fileURLToPath(new URL("../dist/cli.mjs", import.meta.url)),
				"local",
				"--port",
				"0",
			],
			{ stdio: ["ignore", "pipe", "pipe"] },
		);
		processes.push(child);
		let output = "";
		for await (const chunk of child.stdout) {
			output += chunk;
			if (output.split("\n").length >= 3) break;
		}
		expect(output).toContain("Mockatoo local mock (GitHub, happy path only)");
		expect(output).toContain("MOCKATOO_TEST_PASSWORD=local");
		const url = output.match(/at (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
		expect(url).toBeTruthy();
		expect((await fetch(`${url}/github/login/oauth/authorize`)).status).toBe(
			200,
		);
		child.kill("SIGTERM");
		expect(
			await new Promise<number>((resolve) =>
				child.once("exit", (code) => resolve(code ?? -1)),
			),
		).toBe(0);
	});

	it("rejects a second server on a taken port", async () => {
		const occupied = await startLocalMock({ port: 0 });
		const port = new URL(occupied.url).port;
		const child = spawn(
			process.execPath,
			[
				fileURLToPath(new URL("../dist/cli.mjs", import.meta.url)),
				"local",
				"--port",
				port,
			],
			{ stdio: ["ignore", "pipe", "pipe"] },
		);
		processes.push(child);
		let error = "";
		for await (const chunk of child.stderr) error += chunk;
		const code = await new Promise<number>((resolve) =>
			child.once("exit", (value) => resolve(value ?? -1)),
		);
		await occupied.close();
		expect(code).toBe(1);
		expect(error).toContain(
			`Port ${port} is in use. Pass --port ${port} with a free port.`,
		);
	});
});
