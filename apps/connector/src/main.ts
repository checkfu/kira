#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import * as Clock from "effect/Clock"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import { resolve } from "node:path"
import { makeBridge } from "./Bridge.ts"
import { connectCore } from "./Core.ts"
import { dial, kiraOf } from "./Line.ts"
import { fresh, keptPath, readKept, signIn } from "./SignIn.ts"
import type { Kept } from "./SignIn.ts"

/**
 * The Kira connector: the small program a person runs on a computer to let
 * Kira show and steer the coding sessions there.
 *
 *   kira-connector connect <kira's door address> [--dir <folder>] [--name <name>]
 *   kira-connector run [--dir <folder>]
 *
 * `connect` signs this machine in, then runs. `run` uses the sign-in kept
 * from before. Sessions start in `--dir`, or the folder this was run from.
 *
 * The coding agents run here, as the person, on the sign-ins already on
 * this machine. Kira is never given one. herdr-core keeps the terminals, so
 * sessions go on when this program, or the line to Kira, stops.
 */

const USAGE = `Usage:
  kira-connector connect <kira's door address> [--dir <folder>] [--name <name>]
  kira-connector run [--dir <folder>]`

const SIGNED_OUT =
	"This machine was disconnected from Kira, or its sign-in ended. To connect it again, run: connect <kira's door address>"

const flag = (args: ReadonlyArray<string>, name: string) => {
	const at = args.indexOf(name)
	return at === -1 ? undefined : args[at + 1]
}

const now = Clock.currentTimeMillis

/** Holds the line to Kira, dialing again whenever it goes. */
const hold = (signedIn: Kept, cwd: string) =>
	Effect.gen(function* () {
		const core = yield* connectCore()
		let kept = signedIn
		/** Whether to dial again: not once the sign-in itself is over. */
		const once = Effect.gen(function* () {
			kept = yield* fresh(kept, now)
			// Kira answers 401 once this machine was disconnected there: dialing again cannot help
			const asked = yield* Effect.result(kiraOf(kept).sessions)
			if (Result.isFailure(asked) && asked.failure.status === 401) {
				yield* Console.error(SIGNED_OUT)
				return false
			}
			const bridge = yield* makeBridge(core, kiraOf(kept), {
				cwd,
				log: (line) => Console.log(line),
			})
			const { line, ended } = yield* dial(kept)
			yield* Console.log(`Connected to ${kept.door}. Sessions start in ${cwd}.`)
			yield* Effect.forkScoped(bridge.over(line))
			const { code, reason } = yield* Fiber.join(ended)
			yield* Console.log(`The line to Kira closed (${code}${reason === "" ? "" : `: ${reason}`}).`)
			return true
		}).pipe(
			Effect.scoped,
			Effect.catch((error: { readonly message: string; readonly ended?: boolean }) =>
				Effect.as(
					Console.error(error.ended === true ? SIGNED_OUT : error.message),
					error.ended !== true,
				),
			),
		)
		// a line that drops is dialed again; a sign-in that is over is not
		yield* Effect.repeat(once, { while: (again) => again, schedule: Schedule.spaced("5 seconds") })
	}).pipe(Effect.scoped)

const main = Effect.gen(function* () {
	const [command, ...args] = process.argv.slice(2)
	const cwd = resolve(flag(args, "--dir") ?? process.cwd())
	if (command === "connect") {
		const [address] = args
		if (address === undefined || address.startsWith("--")) {
			return yield* Console.error(USAGE)
		}
		const name = flag(args, "--name")
		const kept = yield* signIn(address, {
			now,
			say: (line) => Console.log(line),
			...(name === undefined ? {} : { name }),
		})
		yield* Console.log(`Signed in. Kept in ${keptPath()}.`)
		return yield* hold(kept, cwd)
	}
	if (command === "run") {
		const kept = yield* readKept
		if (Option.isNone(kept)) {
			return yield* Console.error(
				"This machine is not connected yet. Run: kira-connector connect <kira's door address>",
			)
		}
		return yield* hold(kept.value, cwd)
	}
	return yield* Console.error(USAGE)
}).pipe(
	Effect.tapError((error: { readonly message: string }) => Console.error(error.message)),
	Effect.ignore,
	Effect.provide([NodeServices.layer, FetchHttpClient.layer]),
)

NodeRuntime.runMain(main)
