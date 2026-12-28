import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { LOGIN_CODE_PREFIX } from "./login-code";

const cli = fileURLToPath(new URL("../dist/cli.mjs", import.meta.url));
let cwd: string;
beforeEach(() => {
	cwd = mkdtempSync(join(tmpdir(), "mockatoo-login-"));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const login = (...args: string[]) =>
	spawnSync(process.execPath, [cli, "login", ...args], {
		cwd,
		encoding: "utf8",
		env: { ...process.env, CI: "1", MOCKATOO_TELEMETRY_DISABLED: "1" },
	});

it("explains why the code is safe to share before asking for it", () => {
	const { status, stdout } = login();
	expect(status).toBe(0);
	expect(stdout).toContain("paste the code shown on that page into the chat");
	expect(stdout).toContain("meant to be shared with your coding agent");
	expect(stdout).toContain("https://mockatoo.globalunderdog.com/docs/safety");
});

it("explains the saved password without printing it", () => {
	const code = `${LOGIN_CODE_PREFIX}${Buffer.from(
		JSON.stringify({ email: "you@example.com", password: "test-pass-123" }),
	).toString("base64url")}`;
	const { status, stdout, stderr } = login(code);
	expect(status).toBe(0);
	expect(readFileSync(join(cwd, ".env.local"), "utf8")).toContain(
		"test-pass-123",
	);
	expect(stdout).toContain("https://mockatoo.globalunderdog.com/docs/safety");
	expect(stdout + stderr).not.toContain("test-pass-123");
});
