// `bun run deploy [alchemy deploy's own arguments]`: the whole setup of a new person, after `git clone`
// and `bun install`. It signs in to Cloudflare when this machine is not, deploys the agents' service
// when none is given (CHECKFU_URL and CHECKFU_API_KEY, both), then runs Alchemy's deploy with
// every argument as given. Running it again updates both. What it decides is in DeployPlan.ts, tested;
// this file only runs programs and reads one file, and is not unit tested.

import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import process from "node:process"
import { Result } from "effect"
import { AGENTS_SERVICE } from "../apps/server/src/AgentsPin.ts"
import {
	cloudflareIn,
	commandOf,
	loginInEnvironment,
	plan,
	profileOf,
	profileShow,
	readConnection,
} from "./DeployPlan.ts"
import type { Command, Connection, Step } from "./DeployPlan.ts"

const ROOT = new URL("..", import.meta.url).pathname
const TAIL = 15

const say = (line: string) => process.stderr.write(`${line}\n`)
const stop = (line: string): never => {
	say(line)
	return process.exit(1)
}

/** Runs a command with the terminal as its own; the code it ended with. */
const runHere = (command: Command): Promise<number> =>
	new Promise((done) => {
		const child = spawn(command.program, [...command.args], {
			cwd: ROOT,
			env: command.env,
			stdio: "inherit",
		})
		child.on("error", () => done(127))
		child.on("close", (code) => done(code ?? 1))
	})

/** Runs a command that is shown as it goes and keeps its last lines; the code it ended with. */
const runShowing = (command: Command): Promise<{ code: number; tail: ReadonlyArray<string> }> =>
	new Promise((done) => {
		const lines: Array<string> = []
		const child = spawn(command.program, [...command.args], {
			cwd: ROOT,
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
		child.on("error", () => done({ code: 127, tail: lines.slice(-TAIL) }))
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

const args = process.argv.slice(2)
const env = process.env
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
				`The agents' service did not deploy (it ended with ${code}); Kira was not deployed.`,
				...tail.map((line) => `  ${line}`),
			].join("\n"),
		)
	}
	const file = `${step.configDir}/config.json`
	const read = readConnection(file, existsSync(file) ? readFileSync(file, "utf8") : undefined)
	return Result.isSuccess(read) ? read.success : stop(read.failure)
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
