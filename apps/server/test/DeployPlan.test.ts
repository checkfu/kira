import { assert, describe, it } from "vitest"
import { Result } from "effect"
import {
	LATEST_RELEASE_URL,
	cloudflareIn,
	commandOf,
	configDirOf,
	fetchCommands,
	loginInEnvironment,
	parseLatestRelease,
	plan,
	profileOf,
	profileShow,
	readConnection,
	relaunchCommand,
	sourceOf,
	stageOf,
} from "../../../tools/DeployPlan.ts"
import { AGENTS_SERVICE } from "../src/AgentsPin.ts"
import type { CloudflareLogin, Plan, Situation, Step } from "../../../tools/DeployPlan.ts"

const RELEASE = "v9.9.9"
const HOME = "/home/ada"

const situation = (over: Partial<Situation> = {}): Situation => ({
	args: [],
	env: { USER: "ada" },
	home: HOME,
	interactive: true,
	cloudflare: { _tag: "Connected" },
	release: RELEASE,
	...over,
})

const tags = (planned: Plan) =>
	planned._tag === "Run" ? planned.steps.map((step) => step._tag) : [planned._tag]

const stepOf = <T extends Step["_tag"]>(planned: Plan, tag: T) => {
	const found =
		planned._tag === "Run"
			? planned.steps.find((step): step is Extract<Step, { _tag: T }> => step._tag === tag)
			: undefined
	assert.isDefined(found)
	return found
}

describe("the stage and the profile", () => {
	it("reads --stage in both spellings, the last one winning", () => {
		assert.equal(stageOf(["--stage", "a"], {}), "a")
		assert.equal(stageOf(["--stage=b"], {}), "b")
		assert.equal(stageOf(["--stage", "a", "--stage=c", "--yes"], {}), "c")
	})

	it("falls back to $ALCHEMY_STAGE, then live_ and the user as Alchemy does", () => {
		assert.equal(stageOf([], { ALCHEMY_STAGE: "env", USER: "ada" }), "env")
		assert.equal(stageOf([], { ALCHEMY_STAGE: "", USER: "ada" }), "live_ada")
		assert.equal(stageOf(["--stage", "flag"], { ALCHEMY_STAGE: "env" }), "flag")
		assert.equal(stageOf([], { USER: "first.last" }), "live_first-last")
		assert.equal(stageOf([], { USERNAME: "grace" }), "live_grace")
		assert.equal(stageOf([], {}), "live_unknown")
	})

	it("reads the profile from --profile, $ALCHEMY_PROFILE, else default", () => {
		assert.equal(profileOf(["--profile", "work"], { ALCHEMY_PROFILE: "x" }), "work")
		assert.equal(profileOf([], { ALCHEMY_PROFILE: "x" }), "x")
		assert.equal(profileOf([], {}), "default")
	})
})

describe("reading what alchemy profile show printed", () => {
	it("is Missing for a profile with no provider", () => {
		assert.deepEqual(cloudflareIn("* default\n"), { _tag: "Missing" })
	})

	it("is Connected when Cloudflare says so", () => {
		const printed = "* default\n  Cloudflare (oauth) — connected\n    accountId: abc\n"
		assert.deepEqual(cloudflareIn(printed), { _tag: "Connected" })
	})

	it("reads it through colours", () => {
		assert.deepEqual(
			cloudflareIn("* default\n  \u001b[32mCloudflare (oauth) — connected\u001b[0m\n"),
			{
				_tag: "Connected",
			},
		)
	})

	it("is Broken when the login must be done again", () => {
		for (const status of ["needs-reauth", "needs-reconfigure", "invalid"]) {
			assert.deepEqual(cloudflareIn(`- default\n  Cloudflare (oauth) — ${status}\n    expired\n`), {
				_tag: "Broken",
				status,
			})
		}
	})

	it("is Unknown when the status could not be probed", () => {
		assert.deepEqual(cloudflareIn("* default\n  Cloudflare (oauth) — unavailable\n"), {
			_tag: "Unknown",
		})
	})

	it("ignores another provider's line", () => {
		assert.deepEqual(cloudflareIn("* default\n  Other (oauth) — connected\n"), { _tag: "Missing" })
	})

	it("sees a token and an account in the environment as a login", () => {
		assert.isTrue(loginInEnvironment({ CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "a" }))
		assert.isFalse(loginInEnvironment({ CLOUDFLARE_API_TOKEN: "t" }))
		assert.isFalse(loginInEnvironment({ CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: " " }))
	})
})

describe("choosing the steps", () => {
	it("on a connected machine deploys the agents' service, then the board", () => {
		assert.deepEqual(tags(plan(situation())), ["AgentService", "Deploy"])
	})

	it("signs in first when Cloudflare is missing, adding it", () => {
		const planned = plan(situation({ cloudflare: { _tag: "Missing" } }))
		assert.deepEqual(tags(planned), ["SignIn", "AgentService", "Deploy"])
		assert.deepEqual(stepOf(planned, "SignIn"), {
			_tag: "SignIn",
			profile: "default",
			connect: "add",
		})
	})

	it("signs in again to a broken login, in the profile asked for", () => {
		const planned = plan(
			situation({
				args: ["--profile", "work"],
				cloudflare: { _tag: "Broken", status: "needs-reauth" },
			}),
		)
		assert.deepEqual(stepOf(planned, "SignIn"), {
			_tag: "SignIn",
			profile: "work",
			connect: "reconfigure",
		})
	})

	it("never signs in when Cloudflare is in the environment or cannot be told", () => {
		for (const cloudflare of [{ _tag: "Environment" }, { _tag: "Unknown" }] as const) {
			assert.notInclude(tags(plan(situation({ cloudflare }))), "SignIn")
		}
	})

	it("refuses with one line when it must sign in and nobody is at a terminal", () => {
		for (const cloudflare of [
			{ _tag: "Missing" },
			{ _tag: "Broken", status: "invalid" },
		] as const satisfies ReadonlyArray<CloudflareLogin>) {
			const planned = plan(situation({ cloudflare, interactive: false }))
			assert.equal(planned._tag, "Refused")
			if (planned._tag === "Refused") {
				assert.notInclude(planned.message, "\n")
				assert.include(planned.message, "terminal")
			}
		}
	})

	it("leaves out the agents' service when both its settings are given", () => {
		const env = { USER: "ada", CHECKFU_URL: "https://x", CHECKFU_API_KEY: "k" }
		assert.deepEqual(tags(plan(situation({ env }))), ["Deploy"])
	})

	it("deploys it when only one of its settings is given", () => {
		assert.deepEqual(tags(plan(situation({ env: { CHECKFU_URL: "https://x" } }))), [
			"AgentService",
			"Deploy",
		])
		assert.deepEqual(tags(plan(situation({ env: { CHECKFU_API_KEY: "k" } }))), [
			"AgentService",
			"Deploy",
		])
	})

	it("leaves it out in CI, even with nothing given", () => {
		assert.deepEqual(tags(plan(situation({ env: { CI: "true" }, interactive: false }))), ["Deploy"])
	})

	it("keeps previews safe across checkout, release and older wrapper handoffs", () => {
		for (const args of [["--dry-run"], ["--dry-run=true"], ["--dry-run", "yes"], ["--dry-run=1"]]) {
			assert.deepEqual(tags(plan(situation({ args }))), ["Deploy"])
			assert.deepEqual(tags(plan(situation({ args, cloudflare: { _tag: "Missing" } }))), [
				"SignIn",
				"Deploy",
			])
			assert.deepEqual(
				tags(
					plan(
						situation({ args, env: { USER: "ada", CHECKFU_URL: "url", CHECKFU_API_KEY: "key" } }),
					),
				),
				["Deploy"],
			)
			for (const source of [[], ["--version", "main"], ["--from-checkout"]]) {
				const picked = sourceOf([...source, ...args], {})
				if (picked._tag === "Refused") {
					assert.fail(picked.message)
				}
				assert.deepEqual(picked.args, ["--dry-run"])
				assert.deepEqual(relaunchCommand("/tmp/k", picked.args, {}).args, [
					"tools/deploy.ts",
					"--dry-run",
				])
			}
		}
	})
	it("preserves explicit false and refuses ambiguous previews before choosing code", () => {
		for (const args of [[], ["--dry-run=false"], ["--dry-run", "off"], ["--no-dry-run"]]) {
			assert.deepEqual(tags(plan(situation({ args }))), ["AgentService", "Deploy"])
		}
		for (const args of [
			["--dry-run="],
			["--dry-run=maybe"],
			["--dry-run=true", "false"],
			["--", "--dry-run"],
			["--dry-run", "--dry-run=false"],
			["--no-dry-run", "--dry-run"],
		]) {
			assert.equal(sourceOf(args, {})._tag, "Refused")
			assert.equal(plan(situation({ args }))._tag, "Refused")
		}
	})

	it("only passes a question to Alchemy on", () => {
		for (const ask of ["--help", "-h", "--version"]) {
			const planned = plan(situation({ args: [ask], cloudflare: { _tag: "Missing" } }))
			assert.deepEqual(tags(planned), ["Deploy"])
		}
	})

	it("names the agents' stage and folder after the board's stage", () => {
		const planned = plan(situation({ args: ["--stage", "trial_one"] }))
		const step = stepOf(planned, "AgentService")
		assert.equal(step.stage, "agents_trial_one")
		assert.equal(step.release, RELEASE)
		assert.equal(step.configDir, `${HOME}/.config/kira/agents/trial_one`)
		assert.equal(configDirOf("/home/ada/", "s"), "/home/ada/.config/kira/agents/s")
	})

	it("uses Alchemy's default stage when none is given", () => {
		assert.equal(stepOf(plan(situation()), "AgentService").stage, "agents_live_ada")
	})

	it("refuses a stage no one can deploy to, before anything is run", () => {
		const planned = plan(situation({ args: ["--stage", "bad name!"] }))
		assert.equal(planned._tag, "Refused")
	})

	it("hands every argument to the deploy untouched", () => {
		const args = ["--stage", "s", "--yes", "--include", "App/**", "--profile=work"]
		assert.deepEqual(stepOf(plan(situation({ args })), "Deploy").args, args)
	})
})

describe("the programs", () => {
	const env = { USER: "ada", npm_execpath: "/bun", CHECKFU_URL: "https://mine", KEEP: "1" }

	it("signs in with Alchemy's own command", () => {
		const command = commandOf({ _tag: "SignIn", profile: "p", connect: "add" }, env, undefined)
		assert.equal(command.program, "node")
		assert.deepEqual(command.args, [
			"node_modules/alchemy/bin/cli.js",
			"profile",
			"edit",
			"--profile",
			"p",
			"--add",
			"Cloudflare",
		])
		assert.notProperty(command.env, "npm_execpath")
		assert.equal(command.env["KEEP"], "1")
	})

	it("deploys the agents' service into its own folder, never with the user's connection", () => {
		const step: Step = {
			_tag: "AgentService",
			release: RELEASE,
			stage: "agents_s",
			configDir: "/c/s",
			profile: "work",
		}
		const command = commandOf(step, { ...env, CHECKFU_API_KEY: "secret" }, undefined)
		assert.equal(command.program, "npx")
		assert.deepEqual(command.args, [
			"--yes",
			`checkfu@${AGENTS_SERVICE.cli}`,
			"deploy",
			"--release",
			RELEASE,
			"--stage",
			"agents_s",
			"--yes",
		])
		// it runs with the deployer's Cloudflare login, so it is one known program, never the newest
		assert.match(command.args[1] ?? "", /^checkfu@\d+\.\d+\.\d+$/u)
		assert.equal(command.env["CHECKFU_CONFIG_DIR"], "/c/s")
		assert.equal(command.env["ALCHEMY_PROFILE"], "work")
		assert.notProperty(command.env, "CHECKFU_URL")
		assert.notProperty(command.env, "CHECKFU_API_KEY")
		assert.notProperty(command.env, "npm_execpath")
	})

	it("deploys the board with the connection added to the environment", () => {
		const command = commandOf({ _tag: "Deploy", args: ["--stage", "s"] }, env, {
			url: "https://agents",
			apiKey: "k",
		})
		assert.deepEqual(command.args, ["node_modules/alchemy/bin/cli.js", "deploy", "--stage", "s"])
		assert.equal(command.env["CHECKFU_URL"], "https://agents")
		assert.equal(command.env["CHECKFU_API_KEY"], "k")
		assert.equal(command.env["KEEP"], "1")
		assert.notProperty(command.env, "npm_execpath")
	})

	it("deploys the board with the user's own settings when no service was deployed", () => {
		const command = commandOf({ _tag: "Deploy", args: [] }, env, undefined)
		assert.equal(command.env["CHECKFU_URL"], "https://mine")
	})

	it("asks a profile what it has connected", () => {
		assert.deepEqual(profileShow("p", env).args.slice(-4), ["profile", "show", "--profile", "p"])
	})
})

describe("the saved connection", () => {
	const FILE = "/c/s/config.json"

	it("reads a url and a key", () => {
		const read = readConnection(FILE, JSON.stringify({ url: "https://a", api_key: "k", more: 1 }))
		assert.deepEqual(Result.getOrUndefined(read), { url: "https://a", apiKey: "k" })
	})

	it("says plainly when there is no file", () => {
		const read = readConnection(FILE, undefined)
		assert.isTrue(Result.isFailure(read))
		assert.include(Result.isFailure(read) ? read.failure : "", FILE)
	})

	it("says plainly when the file is malformed or lacks a field", () => {
		for (const text of [
			"not json",
			"{}",
			JSON.stringify({ url: "https://a" }),
			'{"url":"","api_key":"k"}',
		]) {
			const read = readConnection(FILE, text)
			assert.isTrue(Result.isFailure(read), text)
			assert.include(Result.isFailure(read) ? read.failure : "", FILE)
		}
	})
})

describe("which kira a deploy ships", () => {
	const chosen = (args: ReadonlyArray<string>, env: Record<string, string> = {}) => {
		const picked = sourceOf(args, env)
		assert.equal(picked._tag, "Chosen")
		return picked._tag === "Chosen" ? picked : assert.fail("refused")
	}

	it("takes the latest release unless told otherwise, and passes every other argument on", () => {
		const picked = chosen(["--stage", "trial", "--yes"])
		assert.deepEqual(picked.source, { _tag: "Latest" })
		assert.deepEqual(picked.args, ["--stage", "trial", "--yes"])
	})

	it("deploys this checkout on --from-checkout, without passing the flag on", () => {
		const picked = chosen(["--yes", "--from-checkout"])
		assert.deepEqual(picked.source, { _tag: "Checkout" })
		assert.deepEqual(picked.args, ["--yes"])
	})

	it("names a release with --version in both spellings, and main as a branch", () => {
		assert.deepEqual(chosen(["--version", "v0.0.1"]).source, { _tag: "Ref", ref: "v0.0.1" })
		assert.deepEqual(chosen(["--version=v0.0.2", "--yes"]).args, ["--yes"])
		assert.deepEqual(chosen(["--version", "main"]).source, { _tag: "Ref", ref: "main" })
	})

	it("refuses both a release and the checkout, and a name git could read as an option", () => {
		assert.equal(sourceOf(["--from-checkout", "--version", "v0.0.1"], {})._tag, "Refused")
		assert.equal(sourceOf(["--version=v1;rm"], {})._tag, "Refused")
		assert.equal(sourceOf(["--version=-x"], {})._tag, "Refused")
		assert.equal(sourceOf(["--version="], {})._tag, "Refused")
	})

	it("leaves a question for Alchemy and the run a release made of itself on this checkout", () => {
		for (const ask of ["--help", "-h", "-v", "--version", "--completions"]) {
			assert.deepEqual(chosen([ask]).source, { _tag: "Checkout" }, ask)
			assert.deepEqual(chosen([ask]).args, [ask])
		}
		assert.deepEqual(chosen(["--yes"], { KIRA_DEPLOY_SOURCE: "checkout" }).source, {
			_tag: "Checkout",
		})
	})

	it("deploys what continuous integration checked out, unless a release is named", () => {
		assert.deepEqual(chosen(["--yes"], { CI: "true" }).source, { _tag: "Checkout" })
		assert.deepEqual(chosen(["--version", "v0.0.1"], { CI: "true" }).source, {
			_tag: "Ref",
			ref: "v0.0.1",
		})
	})
})

describe("the latest release", () => {
	it("is read from GitHub's public API", () => {
		assert.equal(LATEST_RELEASE_URL, "https://api.github.com/repos/checkfu/kira/releases/latest")
	})

	it("is the tag the answer names", () => {
		const read = parseLatestRelease(200, JSON.stringify({ tag_name: "v0.0.1", name: "x" }))
		assert.deepEqual(read, Result.succeed("v0.0.1"))
	})

	it("says what to do when there is no release, or the answer cannot be read", () => {
		const none = parseLatestRelease(404, "{}")
		assert.isTrue(Result.isFailure(none))
		assert.include(Result.isFailure(none) ? none.failure : "", "--from-checkout")
		assert.include(Result.isFailure(none) ? none.failure : "", "no release")
		for (const [status, text] of [
			[500, "oops"],
			[403, JSON.stringify({ message: "rate limit exceeded" })],
			[200, "not json"],
			[200, JSON.stringify({ tag_name: "" })],
			[200, JSON.stringify({ tag_name: "-bad" })],
		] as const) {
			const read = parseLatestRelease(status, text)
			assert.isTrue(Result.isFailure(read), `${status} ${text}`)
			assert.include(Result.isFailure(read) ? read.failure : "", "--version")
			assert.include(Result.isFailure(read) ? read.failure : "", "nothing was deployed")
		}
	})
})

describe("fetching a release", () => {
	it("clones the tag shallowly into the folder, and installs from the lockfile as it is", () => {
		const [clone, install] = fetchCommands("v0.0.1", "/tmp/k", { PATH: "/bin" })
		assert.deepEqual(clone?.args, [
			"clone",
			"--depth",
			"1",
			"--branch",
			"v0.0.1",
			"https://github.com/checkfu/kira.git",
			"/tmp/k",
		])
		assert.equal(clone?.program, "git")
		assert.equal(install?.program, "bun")
		assert.deepEqual(install?.args, ["install", "--frozen-lockfile"])
		assert.equal(install?.cwd, "/tmp/k")
	})

	it("runs the release's own deploy there, as a checkout, with the arguments given", () => {
		const command = relaunchCommand("/tmp/k", ["--stage", "t"], { PATH: "/bin", USER: "ada" })
		assert.equal(command.program, "bun")
		assert.deepEqual(command.args, ["tools/deploy.ts", "--stage", "t"])
		assert.equal(command.cwd, "/tmp/k")
		assert.equal(command.env["KIRA_DEPLOY_SOURCE"], "checkout")
		assert.equal(command.env["USER"], "ada")
	})
})
