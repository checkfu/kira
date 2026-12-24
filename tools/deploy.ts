// `bun run deploy [alchemy deploy's own arguments]`: the whole setup of a new person, after `git clone`
// and `bun install`. It signs in to Cloudflare when this machine is not, deploys the agents' service
// when none is given (CHECKFU_URL and CHECKFU_API_KEY, both), then runs Alchemy's deploy with
// every argument as given. Running it again updates both. By default it deploys the newest release
// of kira, fetched into a folder of its own; `--from-checkout` deploys this working copy and
// `--version <tag|main>` a named one. What it decides is in DeployPlan.ts, tested;
// this file only runs programs and reads one file, and is not unit tested.

import { fileURLToPath } from "node:url"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
import { Result } from "effect"
import { AGENTS_SERVICE, pinCheck, pinWords, revisionAt } from "../apps/server/src/AgentsPin.ts"
import {
	LATEST_RELEASE_URL,
	cloudflareIn,
	commandOf,
	fetchCommands,
	loginInEnvironment,
	parseLatestRelease,
	plan,
	profileOf,
	profileShow,
	readConnection,
	relaunchCommand,
	sourceOf,
} from "./DeployPlan.ts"
import type { Command, Connection, Step } from "./DeployPlan.ts"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const TAIL = 15

const say = (line: string) => process.stderr.write(`${line}\n`)
const stop = (line: string): never => {
	say(line)
	return process.exit(1)
}

/** The newest release's tag, from GitHub's public API; stops with what to do when it cannot be had. */
async function latestRelease(): Promise<{ readonly ref: string }> {
	const read = await fetch(LATEST_RELEASE_URL, {
		headers: { accept: "application/vnd.github+json", "user-agent": "kira-deploy" },
		signal: AbortSignal.timeout(15_000),
	}).then(
		async (answer) => parseLatestRelease(answer.status, await answer.text()),
		(error: unknown) => parseLatestRelease(0, error instanceof Error ? error.message : "no answer"),
	)
	return Result.isSuccess(read) ? { ref: read.success } : stop(read.failure)
}

const reportSpawnError = (command: Command, error: Error) =>
	say(`Cannot run ${command.program} in ${command.cwd ?? ROOT}: ${error.message}`)

/** Runs a command with the terminal as its own; the code it ended with. */
const runHere = (command: Command): Promise<number> =>
	new Promise((done) => {
		const child = spawn(command.program, [...command.args], {
			cwd: command.cwd ?? ROOT,
			env: command.env,
			stdio: "inherit",
		})
		child.on("error", (error) => {
			reportSpawnError(command, error)
			done(127)
		})
		child.on("close", (code) => done(code ?? 1))
	})

/** Runs a command that is shown as it goes and keeps its last lines; the code it ended with. */
const runShowing = (command: Command): Promise<{ code: number; tail: ReadonlyArray<string> }> =>
	new Promise((done) => {
		const lines: Array<string> = []
		const child = spawn(command.program, [...command.args], {
			cwd: command.cwd ?? ROOT,
			env: command.env,
			stdio: ["inherit", "pipe", "pipe"],
		})
		const forward = (out: NodeJS.WriteStream) => (chunk: Buffer) => {
			out.write(chunk)
			lines.push(
				...chunk
					.toString()
					.split("\n")
					.filter((line) => line.trim() !== ""),
			)
		}
		child.stdout.on("data", forward(process.stdout))
		child.stderr.on("data", forward(process.stderr))
		child.on("error", (error) => {
			reportSpawnError(command, error)
			done({ code: 127, tail: lines.slice(-TAIL) })
		})
		child.on("close", (code) => done({ code: code ?? 1, tail: lines.slice(-TAIL) }))
	})

/** What `alchemy profile show` printed, or nothing when it could not be run. */
const shown = (command: Command): string => {
	const run = spawnSync(command.program, [...command.args], {
		cwd: ROOT,
		env: command.env,
		encoding: "utf8",
	})
	return run.status === 0 ? run.stdout : ""
}

const given = process.argv.slice(2)
const env = process.env

// the newest release is the default: it is fetched beside, never over, this working copy, and its own deploy runs
const chosen = sourceOf(given, env)
if (chosen._tag === "Refused") {
	stop(chosen.message)
}
const args = chosen._tag === "Chosen" ? chosen.args : given
if (chosen._tag === "Chosen" && chosen.source._tag !== "Checkout") {
	const found =
		chosen.source._tag === "Ref"
			? { _tag: "Named" as const, ref: chosen.source.ref }
			: await latestRelease()
	say(
		`Deploying kira ${found.ref}${chosen.source._tag === "Latest" ? " (the latest release)" : ""}.`,
	)
	const folder = mkdtempSync(join(tmpdir(), "kira-deploy-"))
	const dir = join(folder, "kira")
	let failure: string | undefined
	let code = 1
	try {
		for (const command of fetchCommands(found.ref, dir, env)) {
			const fetched = await runShowing(command)
			if (fetched.code !== 0) {
				failure = [
					`Could not fetch kira ${found.ref} (${command.program} ended with ${fetched.code}); nothing was deployed.`,
					"Check that the release exists and the network works, or deploy this checkout with --from-checkout.",
					...fetched.tail.map((line) => `  ${line}`),
				].join("\n")
				break
			}
		}
		if (failure === undefined) {
			code = await runHere(relaunchCommand(dir, args, env))
		}
	} finally {
		rmSync(folder, { recursive: true, force: true })
	}
	if (failure !== undefined) {
		stop(failure)
	}
	say(
		code === 0
			? `Deployed kira ${found.ref}.`
			: `The deploy of kira ${found.ref} ended with ${code}.`,
	)
	process.exit(code)
}
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) && env["CI"] !== "true"

// no output at all (it could not be run) is not "Cloudflare is missing": that is Unknown
const cloudflare = loginInEnvironment(env)
	? ({ _tag: "Environment" } as const)
	: (() => {
			const printed = shown(profileShow(profileOf(args, env), env))
			return printed.trim() === "" ? ({ _tag: "Unknown" } as const) : cloudflareIn(printed)
		})()

const planned = plan({
	args,
	env,
	home: homedir(),
	interactive,
	cloudflare,
	release: AGENTS_SERVICE.release,
})
if (planned._tag === "Refused") {
	say(planned.message)
	process.exit(1)
}

const agentsConnection = async (
	step: Extract<Step, { _tag: "AgentService" }>,
): Promise<Connection> => {
	say(
		`Deploying the agents' service (${step.release}) to its own stage ${step.stage}, about two minutes.`,
	)
	const { code, tail } = await runShowing(commandOf(step, env, undefined))
	if (code !== 0) {
		stop(
			[
				`The agents' service did not deploy (it ended with ${code}); kira was not deployed.`,
				...tail.map((line) => `  ${line}`),
			].join("\n"),
		)
	}
	const file = `${step.configDir}/config.json`
	const read = readConnection(file, existsSync(file) ? readFileSync(file, "utf8") : undefined)
	return Result.isSuccess(read) ? read.success : stop(read.failure)
}

// a service of one's own may be newer than the one kira is tested against: said, and deployed onto
const own = planned.steps.some((step) => step._tag === "AgentService")
	? undefined
	: env["CHECKFU_URL"]
if (own !== undefined && own.trim() !== "") {
	const reported = await revisionAt(own.trim(), (url) =>
		fetch(url, { signal: AbortSignal.timeout(10_000) }),
	)
	const unpinned = pinWords(pinCheck(reported))
	if (unpinned !== undefined) {
		say(`Warning: ${unpinned}`)
	}
}

let connection: Connection | undefined
for (const step of planned.steps) {
	switch (step._tag) {
		case "SignIn": {
			say(`Cloudflare is not connected to the Alchemy profile "${step.profile}": signing in.`)
			const code = await runHere(commandOf(step, env, undefined))
			if (code !== 0) {
				stop(`The Cloudflare sign-in did not finish (it ended with ${code}); nothing was deployed.`)
			}
			break
		}
		case "AgentService":
			connection = await agentsConnection(step)
			break
		case "Deploy":
			process.exit(await runHere(commandOf(step, env, connection)))
	}
}
