export type ErrorKind =
	| "invalid_code"
	| "missing_env_dir"
	| "missing_package_json"
	| "unknown_framework"
	| "ambiguous_framework"
	| "framework_not_detected"
	| "install_failed"
	| "unknown_command"
	| "invalid_args"
	| "supabase_cli_missing"
	| "supabase_not_running"
	| "supabase_failed";

/** A failure the CLI can name: message for the person, errorKind for telemetry. */
export class CliError extends Error {
	constructor(
		message: string,
		readonly errorKind: ErrorKind,
		readonly exitCode = 1,
	) {
		super(message);
	}
}
