import { Result, Schema } from "effect"
import { stripVTControlCharacters } from "node:util"
import { AGENTS_SERVICE } from "../apps/server/src/AgentsPin.ts"

// What `bun run deploy` decides, with nothing run: tools/deploy.ts is the thin part that runs it.
// A new person's whole setup is `git clone`, `bun install`, `bun run deploy`; so before Alchemy's own
// deploy this signs in to Cloudflare when the machine is not, and deploys the agents' service when
// none is given.

/** The variables a program is run with. */
export type Environment = Readonly<Record<string, string | undefined>>

/** A value that is set: an empty variable is the same as none. */
const given = (env: Environment, name: string): string | undefined => {
	const value = env[name]
	return value === undefined || value.trim() === "" ? undefined : value
}

/** Every value a flag was given, in order: `--name value` and `--name=value`. */
const flagValues = (args: ReadonlyArray<string>, name: string): ReadonlyArray<string> =>
	args.flatMap((arg, at) => {
		if (arg.startsWith(`${name}=`)) {
			return [arg.slice(name.length + 1)]
		}
		const next = args[at + 1]
		return arg === name && next !== undefined ? [next] : []
	})

/** What Alchemy names a stage when none is said: `live_` and the user, made safe for a stage name. */
const ownStage = (env: Environment): string => {
	const user = given(env, "USER") ?? given(env, "USERNAME") ?? "unknown"
	const safe = user.replaceAll(/[^a-z0-9_-]+/giu, "-").replaceAll(/^-+|-+$/gu, "")
	return `live_${safe === "" ? "unknown" : safe}`
}

/** The stage a deploy goes to, as Alchemy reads it: `--stage`, else $ALCHEMY_STAGE, else `live_$USER`. */
export const stageOf = (args: ReadonlyArray<string>, env: Environment): string =>
	flagValues(args, "--stage").at(-1) ?? given(env, "ALCHEMY_STAGE") ?? ownStage(env)

/** The Alchemy profile a deploy signs in with: `--profile`, else $ALCHEMY_PROFILE, else `default`. */
export const profileOf = (args: ReadonlyArray<string>, env: Environment): string =>
	flagValues(args, "--profile").at(-1) ?? given(env, "ALCHEMY_PROFILE") ?? "default"

/** The names Alchemy and Checkfu both take for a stage. */
const STAGE_NAME = /^[a-z0-9]+[-_a-z0-9]*$/iu

/** Where the agents' service of a stage is deployed to: its own stage, named after the board's. */
export const agentStageOf = (stage: string): string => `agents_${stage}`

/** Flags that only ask Alchemy to say something: nothing is signed in to or deployed for them. */
const ASKS = new Set(["--help", "-h", "--version", "-v", "--completions"])

// ---- the Cloudflare sign-in ------------------------------------------------------------------

/** How Cloudflare stands on this machine, in the profile a deploy uses. */
export type CloudflareLogin =
	/** a token and an account in the environment (a CI run): no profile is read */
	| { readonly _tag: "Environment" }
	| { readonly _tag: "Connected" }
	/** the profile has no Cloudflare */
	| { readonly _tag: "Missing" }
	/** Cloudflare is there but its login ended or is unusable: it is signed in to again */
	| { readonly _tag: "Broken"; readonly status: string }
	/** the profile could not be read or cannot be told: the deploy goes on and says what it finds */
	| { readonly _tag: "Unknown" }

/** Whether the environment carries a Cloudflare token and account, so no one needs to sign in. */
export const loginInEnvironment = (env: Environment): boolean =>
	given(env, "CLOUDFLARE_API_TOKEN") !== undefined &&
	given(env, "CLOUDFLARE_ACCOUNT_ID") !== undefined

/** The line `alchemy profile show` prints for a provider: `  Cloudflare (oauth) — connected`. */
const PROVIDER_LINE = /^\s*Cloudflare \([^)]*\) — (\S+)/mu

/** Reads what `alchemy profile show` printed: one line for each connected provider, and its status. */
export const cloudflareIn = (printed: string): CloudflareLogin => {
	const status = PROVIDER_LINE.exec(stripVTControlCharacters(printed))?.[1]
	switch (status) {
		case undefined:
			return { _tag: "Missing" }
		case "connected":
			return { _tag: "Connected" }
		case "needs-reauth":
		case "needs-reconfigure":
		case "invalid":
			return { _tag: "Broken", status }
		default:
			// `unavailable`: the status could not be probed, as when offline
			return { _tag: "Unknown" }
	}
}

// ---- what to run -----------------------------------------------------------------------------

/** One thing a deploy does, in the order of the list that holds it. */
export type Step =
	/** Alchemy's own sign-in: connects Cloudflare to the profile, or signs in to it again */
	| { readonly _tag: "SignIn"; readonly profile: string; readonly connect: "add" | "reconfigure" }
	/** the agents' service, deployed on its own stage with its connection kept in a folder of kira's own */
	| {
			readonly _tag: "AgentService"
			readonly release: string
			readonly stage: string
			readonly configDir: string
			readonly profile: string | undefined
	  }
	/** Alchemy's deploy, every argument as it was given */
	| { readonly _tag: "Deploy"; readonly args: ReadonlyArray<string> }

export type Plan =
	| { readonly _tag: "Run"; readonly steps: ReadonlyArray<Step> }
	| { readonly _tag: "Refused"; readonly message: string }

export interface Situation {
	readonly args: ReadonlyArray<string>
	readonly env: Environment
	/** the user's home folder */
	readonly home: string
	/** a person is at a terminal, so a browser sign-in can be done */
	readonly interactive: boolean
	readonly cloudflare: CloudflareLogin
	/** the agents' service release kira is tested against */
	readonly release: string
}

/** A run of continuous integration: nobody is signed in, and the agents' service is given. */
const isCi = (env: Environment) => given(env, "CI") === "true"

/** Whether the agents' service needs deploying: not when both of its settings are given, nor in CI. */
const needsAgentService = (env: Environment) =>
	!isCi(env) &&
	!(given(env, "CHECKFU_URL") !== undefined && given(env, "CHECKFU_API_KEY") !== undefined)

/** The folder kira keeps its agents' service connection in, apart from the user's own Checkfu one. */
export const configDirOf = (home: string, stage: string): string =>
	`${home.replace(/\/+$/u, "")}/.config/kira/agents/${stage}`

const yes = Schema.is(Schema.Literals(["true", "yes", "on", "1", "y"]))
const no = Schema.is(Schema.Literals(["false", "no", "off", "0", "n"]))
const invalidPreview = {
	_tag: "Refused",
	message: "Give --dry-run once, with true or false, or omit it.",
} as const

// Older releases recognize only the bare flag when deciding whether to deploy the agents' service.
const previewArgs = (args: ReadonlyArray<string>): ReadonlyArray<string> | undefined => {
	const out: Array<string> = []
	let preview: boolean | undefined
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index] ?? ""
		const negative = arg === "--no-dry-run"
		if (!negative && arg !== "--dry-run" && !arg.startsWith("--dry-run=")) {
			if (arg.startsWith("--no-dry-run=")) {
				return undefined
			}
			out.push(arg)
			continue
		}
		if (preview !== undefined || out.includes("--")) {
			return undefined
		}
		const next = args[index + 1]
		let value = arg === "--dry-run" ? "true" : arg.slice("--dry-run=".length)
		if (negative) {
			if (yes(next) || no(next)) {
				return undefined
			}
			value = "false"
		} else if (arg === "--dry-run" && (yes(next) || no(next))) {
			value = next
			index += 1
		}
		if (!yes(value) && !no(value)) {
			return undefined
		}
		preview = yes(value)
		if (yes(args[index + 1]) || no(args[index + 1])) {
			return undefined
		}
	}
	if (preview !== undefined) {
		const end = out.indexOf("--")
		out.splice(end === -1 ? out.length : end, 0, preview ? "--dry-run" : "--dry-run=false")
	}
	return out
}

/** The steps a deploy takes, or why it cannot. */
export const plan = (situation: Situation): Plan => {
	const { env, cloudflare } = situation
	const args = previewArgs(situation.args)
	if (args === undefined) {
		return invalidPreview
	}
	if (args.some((arg) => ASKS.has(arg))) {
		return { _tag: "Run", steps: [{ _tag: "Deploy", args }] }
	}
	const stage = stageOf(args, env)
	if (!STAGE_NAME.test(stage)) {
		return {
			_tag: "Refused",
			message: `The stage "${stage}" is not a name that can be deployed: use letters, digits, - and _.`,
		}
	}
	const profile = profileOf(args, env)
	const steps: Array<Step> = []
	switch (cloudflare._tag) {
		case "Environment":
		case "Connected":
		case "Unknown":
			break
		case "Missing":
		case "Broken": {
			if (!situation.interactive) {
				return {
					_tag: "Refused",
					message: `Cloudflare is not signed in on this machine: run "bun run deploy" in a terminal to sign in.`,
				}
			}
			steps.push({
				_tag: "SignIn",
				profile,
				connect: cloudflare._tag === "Missing" ? "add" : "reconfigure",
			})
			break
		}
	}
	// a dry run changes nothing, and the agents' service is a change
	if (needsAgentService(env) && !args.includes("--dry-run")) {
		steps.push({
			_tag: "AgentService",
			release: situation.release,
			stage: agentStageOf(stage),
			configDir: configDirOf(situation.home, stage),
			profile: flagValues(args, "--profile").at(-1),
		})
	}
	steps.push({ _tag: "Deploy", args })
	return { _tag: "Run", steps }
}

// ---- the programs to run ---------------------------------------------------------------------

/** A program, what it is given, and the environment it runs in (all of it, not what differs). */
export interface Command {
	readonly program: string
	readonly args: ReadonlyArray<string>
	readonly env: Readonly<Record<string, string>>
	/** the folder it runs in; the repository's root when left out */
	readonly cwd?: string
}

/** Alchemy's own program, run from the repository's root. */
const ALCHEMY = ["node_modules/alchemy/bin/cli.js"]

/** The environment without the named variables, and without what only the package manager sets. */
const without = (env: Environment, names: ReadonlyArray<string>): Record<string, string> =>
	Object.fromEntries(
		Object.entries(env).flatMap(([name, value]) =>
			value === undefined || name === "npm_execpath" || names.includes(name) ? [] : [[name, value]],
		),
	)

/** The saved connection of the agents' service. */
export interface Connection {
	readonly url: string
	readonly apiKey: string
}

/** The program a step runs. A deploy is given the agents' service connection when one was made. */
export const commandOf = (
	step: Step,
	env: Environment,
	connection: Connection | undefined,
): Command => {
	switch (step._tag) {
		case "SignIn":
			return {
				program: "node",
				args: [
					...ALCHEMY,
					"profile",
					"edit",
					"--profile",
					step.profile,
					step.connect === "add" ? "--add" : "--reconfigure",
					"Cloudflare",
				],
				env: without(env, []),
			}
		case "AgentService":
			return {
				program: "npx",
				args: [
					"--yes",
					`checkfu@${AGENTS_SERVICE.cli}`,
					"deploy",
					"--release",
					step.release,
					"--stage",
					step.stage,
					"--yes",
				],
				env: {
					// never the one that is deployed for, nor the user's own Checkfu connection
					...without(env, ["CHECKFU_URL", "CHECKFU_API_KEY"]),
					CHECKFU_CONFIG_DIR: step.configDir,
					...(step.profile === undefined ? {} : { ALCHEMY_PROFILE: step.profile }),
				},
			}
		case "Deploy":
			return {
				program: "node",
				args: [...ALCHEMY, "deploy", ...step.args],
				env:
					connection === undefined
						? without(env, [])
						: {
								...without(env, ["CHECKFU_URL", "CHECKFU_API_KEY"]),
								CHECKFU_URL: connection.url,
								CHECKFU_API_KEY: connection.apiKey,
							},
			}
	}
}

/** The command that says which providers a profile has connected, and in what state. */
export const profileShow = (profile: string, env: Environment): Command => ({
	program: "node",
	args: [...ALCHEMY, "profile", "show", "--profile", profile],
	env: without(env, []),
})

// ---- the saved connection --------------------------------------------------------------------

/** What `checkfu deploy` saves: where the service is, and the key to it. */
const Saved = Schema.fromJsonString(
	Schema.Struct({
		url: Schema.String.check(Schema.isMinLength(1)),
		api_key: Schema.String.check(Schema.isMinLength(1)),
	}),
)

/** The connection in the file a deploy of the agents' service saved; `text` is undefined when there is no file. */
export const readConnection = (
	file: string,
	text: string | undefined,
): Result.Result<Connection, string> => {
	if (text === undefined) {
		return Result.fail(`The agents' service saved no connection: ${file} is not there.`)
	}
	const decoded = Schema.decodeResult(Saved)(text)
	return Result.isSuccess(decoded)
		? Result.succeed({ url: decoded.success.url, apiKey: decoded.success.api_key })
		: Result.fail(`${file} is not a saved connection: it needs a url and an api_key.`)
}

// ---- which kira is deployed ------------------------------------------------------------------

/** Where a deploy takes kira's code from. */
export type Source =
	/** the working copy this command runs in */
	| { readonly _tag: "Checkout" }
	/** the newest release of kira on GitHub */
	| { readonly _tag: "Latest" }
	/** a named release tag, or the branch `main` */
	| { readonly _tag: "Ref"; readonly ref: string }

export type SourceChoice =
	| { readonly _tag: "Chosen"; readonly source: Source; readonly args: ReadonlyArray<string> }
	| { readonly _tag: "Refused"; readonly message: string }

/** Where kira's releases are published, and what asks for the newest. */
const REPOSITORY = "checkfu/kira"
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${REPOSITORY}/releases/latest`
const REPOSITORY_URL = `https://github.com/${REPOSITORY}.git`

/** A tag or branch name git takes as a name: never one that starts like an option. */
const REF_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/u

/** Set on the run a release makes of itself, so that it deploys the folder it is in. */
export const SOURCE_VARIABLE = "KIRA_DEPLOY_SOURCE"

/**
 * Which code a deploy ships: the newest release unless `--from-checkout` (this working copy) or
 * `--version <tag>` (a named release, or `main`) says otherwise. Both flags are kept from Alchemy,
 * so `args` is what is left to give it. A question for Alchemy, a run of continuous integration (it
 * has checked out what it means to deploy) and the run a release makes of itself deploy the checkout.
 */
export const sourceOf = (givenArgs: ReadonlyArray<string>, env: Environment): SourceChoice => {
	const args = previewArgs(givenArgs)
	if (args === undefined) {
		return invalidPreview
	}
	const rest: Array<string> = []
	let version: string | undefined
	let checkout = false
	for (let at = 0; at < args.length; at += 1) {
		const arg = args[at] ?? ""
		if (arg === "--from-checkout") {
			checkout = true
		} else if (arg.startsWith("--version=")) {
			version = arg.slice("--version=".length)
		} else if (arg === "--version" && !noNameFollows(args[at + 1])) {
			version = args[at + 1] ?? ""
			at += 1
		} else {
			rest.push(arg)
		}
	}
	if (version !== undefined && checkout) {
		return {
			_tag: "Refused",
			message: "--from-checkout and --version name different code: give one of them.",
		}
	}
	if (version !== undefined) {
		return REF_NAME.test(version)
			? { _tag: "Chosen", source: { _tag: "Ref", ref: version }, args: rest }
			: {
					_tag: "Refused",
					message: `"${version}" is not a release tag: give --version a tag such as v0.0.1, or main.`,
				}
	}
	const asks = rest.some((arg) => ASKS.has(arg))
	return {
		_tag: "Chosen",
		source:
			checkout || asks || isCi(env) || given(env, SOURCE_VARIABLE) === "checkout"
				? { _tag: "Checkout" }
				: { _tag: "Latest" },
		args: rest,
	}
}

/** A bare `--version` (nothing after it, or another flag) is Alchemy's question, not a release name. */
const noNameFollows = (next: string | undefined): boolean =>
	next === undefined || next.startsWith("-")

/** The tag of the newest release, from the answer GitHub gave; or what to do instead. */
export const parseLatestRelease = (status: number, text: string): Result.Result<string, string> => {
	const instead =
		"Nothing was deployed. Name a release with --version <tag> (or main), or deploy this checkout with --from-checkout."
	if (status === 404) {
		return Result.fail(`kira has published no release yet. ${instead}`)
	}
	const decoded = Schema.decodeResult(Schema.fromJsonString(LatestRelease))(text)
	if (status !== 200 || Result.isFailure(decoded) || !REF_NAME.test(decoded.success.tag_name)) {
		return Result.fail(
			`GitHub did not name the latest release (it answered ${status}), so nothing was deployed. ` +
				`Check the network and try again, name a release with --version <tag> (or main), or deploy this checkout with --from-checkout.`,
		)
	}
	return Result.succeed(decoded.success.tag_name)
}

const LatestRelease = Schema.Struct({ tag_name: Schema.String })

/** The commands that bring a release into an empty folder: clone its tag, then install from the lockfile as it is. */
export const fetchCommands = (
	ref: string,
	dir: string,
	env: Environment,
): ReadonlyArray<Command> => [
	{
		program: "git",
		args: ["clone", "--depth", "1", "--branch", ref, REPOSITORY_URL, dir],
		env: without(env, []),
	},
	{ program: "bun", args: ["install", "--frozen-lockfile"], env: without(env, []), cwd: dir },
]

/** The release's own deploy, run in its folder as a checkout with the arguments the person gave. */
export const relaunchCommand = (
	dir: string,
	args: ReadonlyArray<string>,
	env: Environment,
): Command => ({
	program: "bun",
	args: ["tools/deploy.ts", ...args],
	env: { ...without(env, []), [SOURCE_VARIABLE]: "checkout" },
	cwd: dir,
})
