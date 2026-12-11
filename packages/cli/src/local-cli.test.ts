import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { startLocalMock } from "./local";

const processes: ReturnType<typeof spawn>[] = [];
const cli = () => fileURLToPath(new URL("../dist/cli.mjs", import.meta.url));
afterEach(() => {
	for (const process of processes) process.kill("SIGTERM");
});
async function exitCode(child: ReturnType<typeof spawn>): Promise<number> {
	return new Promise((resolve) =>
		child.once("exit", (code) => resolve(code ?? -1)),
	);
}

describe("mockatoo local", () => {
	it("starts, serves a login page, and closes on SIGTERM", async () => {
		const child = spawn(process.execPath, [cli(), "local", "--port", "0"], {
			stdio: ["ignore", "pipe", "pipe"],
		});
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
		expect(await exitCode(child)).toBe(0);
	});

	it("handles SIGTERM sent immediately after readiness", async () => {
		const child = spawn(process.execPath, [cli(), "local", "--port", "0"], {
			stdio: ["ignore", "pipe", "pipe"],
		});
		processes.push(child);
		let lines = 0;
		for await (const chunk of child.stdout) {
			lines += String(chunk).split("\n").length - 1;
			if (lines >= 2) break;
		}
		const exited = exitCode(child);
		child.kill("SIGTERM");
		expect(await exited).toBe(0);
	});

	it("rejects a second server on a taken port with only the exact message", async () => {
		const occupied = await startLocalMock({ port: 0 });
		try {
			const port = new URL(occupied.url).port;
			const child = spawn(process.execPath, [cli(), "local", "--port", port], {
				stdio: ["ignore", "pipe", "pipe"],
			});
			processes.push(child);
			const exited = exitCode(child);
			let error = "";
			for await (const chunk of child.stderr) error += chunk;
			expect(await exited).toBe(1);
			expect(error.trim()).toBe(
				`Port ${port} is in use. Pass --port ${port} with a free port.`,
			);
		} finally {
			await occupied.close();
		}
	});

	it.each(["", "abc", "-1", "65536"])(
		"rejects invalid port %j",
		async (port) => {
			const args = [`--port=${port}`];
			const child = spawn(process.execPath, [cli(), "local", ...args], {
				stdio: ["ignore", "pipe", "pipe"],
			});
			processes.push(child);
			const exited = exitCode(child);
			let error = "";
			for await (const chunk of child.stderr) error += chunk;
			expect(await exited).toBe(1);
			expect(error).toContain(`Invalid port "${port}".`);
		},
	);

	it("closes after an aborted request on one signal", async () => {
		const child = spawn(process.execPath, [cli(), "local", "--port", "0"], {
			stdio: ["ignore", "pipe", "pipe"],
		});
		processes.push(child);
		let output = "";
		for await (const chunk of child.stdout) {
			output += chunk;
			if (output.split("\n").length >= 3) break;
		}
		const url = output.match(/at (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
		const socket = createConnection(
			Number(new URL(url ?? "").port),
			"127.0.0.1",
		);
		try {
			socket.on("error", () => {});
			await new Promise<void>((resolve) => socket.once("connect", resolve));
			socket.write(
				"POST /github/login/oauth/authorize HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100\r\n\r\n",
			);
			const exited = exitCode(child);
			socket.destroy();
			child.kill("SIGTERM");
			expect(await exited).toBe(0);
		} finally {
			socket.destroy();
		}
	});

	it("force-exits on a second signal while close is stalled", async () => {
		const child = spawn(process.execPath, [cli(), "local", "--port", "0"], {
			stdio: ["ignore", "pipe", "pipe"],
		});
		processes.push(child);
		let output = "";
		for await (const chunk of child.stdout) {
			output += chunk;
			if (output.split("\n").length >= 3) break;
		}
		const url = output.match(/at (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
		expect(url).toBeTruthy();
		const socket = createConnection(
			Number(new URL(url ?? "").port),
			"127.0.0.1",
		);
		try {
			socket.on("error", () => {});
			await new Promise<void>((resolve) => socket.once("connect", resolve));
			socket.write(
				"POST /github/login/oauth/authorize HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100\r\n\r\n",
			);
			const exited = exitCode(child);
			child.kill("SIGTERM");
			await new Promise((resolve) => setTimeout(resolve, 50));
			child.kill("SIGINT");
			expect(
				await Promise.race([
					exited,
					new Promise<number>((resolve) => setTimeout(() => resolve(-2), 1000)),
				]),
			).toBe(1);
		} finally {
			socket.destroy();
		}
	});
});
