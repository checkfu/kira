import { Result, Schema } from "effect"
import { stripVTControlCharacters } from "node:util"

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
	const safe = user.replace(/[^a-z0-9_-]+/giu, "-").replace(/^-+|-+$/gu, "")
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
	/** the agents' service, deployed on its own stage with its connection kept in a folder of Kira's own */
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
	/** the agents' service release Kira is tested against */
	readonly release: string
}

/** A run of continuous integration: nobody is signed in, and the agents' service is given. */
const isCi = (env: Environment) => given(env, "CI") === "true"

/** Whether the agents' service needs deploying: not when both of its settings are given, nor in CI. */
const needsAgentService = (env: Environment) =>
	!isCi(env) &&
	!(given(env, "CHECKFU_URL") !== undefined && given(env, "CHECKFU_API_KEY") !== undefined)

/** The folder Kira keeps its agents' service connection in, apart from the user's own Checkfu one. */
export const configDirOf = (home: string, stage: string): string =>
	`${home.replace(/\/+$/u, "")}/.config/kira/agents/${stage}`

/** The steps a deploy takes, or why it cannot. */
export const plan = (situation: Situation): Plan => {
	const { args, env, cloudflare } = situation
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
					"checkfu@latest",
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
	const decoded = Schema.decodeUnknownResult(Saved)(text)
	return Result.isSuccess(decoded)
		? Result.succeed({ url: decoded.success.url, apiKey: decoded.success.api_key })
		: Result.fail(`${file} is not a saved connection: it needs a url and an api_key.`)
}
