#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import * as Clock from "effect/Clock"
import * as Console from "effect/Console"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Terminal from "effect/Terminal"
import { resolve } from "node:path"
import { isAgreed, isArchiveAgreed, keepAgreed, keepArchiveAgreed } from "./Agreed.ts"
import { allowing } from "./Allowing.ts"
import { makeArchiveScripts } from "./ArchiveScripts.ts"
import { makeArranging } from "./Arranging.ts"
import type { ArrangingOptions } from "./Arranging.ts"
import { makeBridge } from "./Bridge.ts"
import { connectCore } from "./Core.ts"
import { makeTyped } from "./Delivering.ts"
import { foldersPath, keepFolder } from "./Folders.ts"
import { makeLanding } from "./Landing.ts"
import { dial, kiraOf } from "./Line.ts"
import { makePictures, picturesPath } from "./Pictures.ts"
import { makePlaces } from "./Places.ts"
import { fresh, keptPath, readKept, signIn } from "./SignIn.ts"
import type { Kept } from "./SignIn.ts"

/**
 * The Kira connector: the small program a person runs on a computer to let
 * Kira show and steer the coding sessions there.
 *
 *   kira-connector connect <kira's door address> [--dir <folder>] [--name <name>] [models]
 *   kira-connector run [--dir <folder>] [models]
 *   kira-connector folder "<project name>" <folder>
 *   kira-connector setup
 *
 * `connect` signs this machine in, then runs. `run` uses the sign-in kept
 * from before. Sessions start in `--dir`, or the folder this was run from.
 * `folder` keeps a folder on this machine for one project: sessions filed
 * under it start there, and nowhere else if that folder is ever gone.
 * `setup` shows what a project would run and copy here before a session's agent
 * starts, and what it would run when one is archived, and asks whether it may. Nothing of it runs until it was allowed this way.
 * Where that folder is a git repository, each session works in a worktree and
 * on a branch of its own (see Places.ts); otherwise in the folder itself.
 * `--claude-model <model>` and `--codex-model <model>` start that tool on that
 * model here, a cheaper one say; left out, each tool picks its own.
 *
 * The coding agents run here, as the person, on the sign-ins already on
 * this machine. Kira is never given one. herdr-core keeps the terminals, so
 * sessions go on when this program, or the line to Kira, stops.
 */

const USAGE = `Usage:
  kira-connector connect <kira's door address> [--dir <folder>] [--name <name>] [--claude-model <model>] [--codex-model <model>]
  kira-connector run [--dir <folder>] [--claude-model <model>] [--codex-model <model>]
  kira-connector folder "<project name>" <folder>
  kira-connector setup`

const NOT_CONNECTED =
	"This machine is not connected yet. Run: kira-connector connect <kira's door address>"

const SIGNED_OUT =
	"This machine was disconnected from Kira, or its sign-in ended. To connect it again, run: connect <kira's door address>"

const flag = (args: ReadonlyArray<string>, name: string) => {
	const at = args.indexOf(name)
	return at === -1 ? undefined : args[at + 1]
}

const now = Clock.currentTimeMillis

/** Asks whoever sits at this terminal. One that closes instead has answered nothing. */
const asked = (line: string) =>
	Effect.gen(function* () {
		const terminal = yield* Terminal.Terminal
		yield* terminal.display(line)
		return yield* terminal.readLine
	}).pipe(
		Effect.orElseSucceed(() => ""),
		Effect.provide(NodeServices.layer),
	)

/** The models named when this was started, each used until its owner sets another (see Models.ts). */
const modelsOf = (args: ReadonlyArray<string>): ArrangingOptions["usual"] => {
	const claude = flag(args, "--claude-model")
	const codex = flag(args, "--codex-model")
	return {
		...(claude === undefined ? {} : { "claude-code": claude }),
		...(codex === undefined ? {} : { codex }),
	}
}

/** Holds the line to Kira, dialing again whenever it goes. */
const hold = (signedIn: Kept, cwd: string, usual: ArrangingOptions["usual"]) =>
	Effect.gen(function* () {
		const core = yield* connectCore()
		let kept = signedIn
		// over every line this program holds: a message cut off with one is not typed again over the next
		const typed = makeTyped()
		const scripts = yield* makeArchiveScripts((project, script) =>
			Effect.provide(isArchiveAgreed(project, script), NodeServices.layer),
		)
		/** Whether to dial again: not once the sign-in itself is over. */
		const once = Effect.gen(function* () {
			kept = yield* fresh(kept, now)
			// Kira answers 401 once this machine was disconnected there: dialing again cannot help
			const asked = yield* Effect.result(kiraOf(kept).sessions)
			if (Result.isFailure(asked) && asked.failure.status === 401) {
				yield* Console.error(SIGNED_OUT)
				return false
			}
			const shell = yield* Effect.orElseSucceed(Config.String("SHELL"), () => "/bin/sh")
			const arranging = yield* makeArranging({ start: cwd, usual })
			const places = makePlaces()
			const bridge = yield* makeBridge(core, kiraOf(kept), {
				cwd,
				// as a new window of their own terminal starts it: with their profile read
				shell: [shell, "-l"],
				arranging,
				places,
				landing: makeLanding(places),
				agreed: {
					is: (project, plan) => Effect.provide(isAgreed(project, plan), NodeServices.layer),
				},
				scripts,
				typed,
				pictures: yield* makePictures(picturesPath(kept.door)),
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
	const usual = modelsOf(args)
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
		return yield* hold(kept, cwd, usual)
	}
	if (command === "folder") {
		const [name, path] = args
		if (name === undefined || path === undefined || name.startsWith("--")) {
			return yield* Console.error(USAGE)
		}
		const kept = yield* readKept
		if (Option.isNone(kept)) {
			return yield* Console.error(NOT_CONNECTED)
		}
		const folder = resolve(path)
		const files = yield* FileSystem.FileSystem
		const info = yield* Effect.option(files.stat(folder))
		if (Option.isNone(info) || info.value.type !== "Directory") {
			return yield* Console.error(`${folder} is not a folder on this machine. Nothing was kept.`)
		}
		const found = yield* kiraOf(yield* fresh(kept.value, now)).projects(name)
		const [project, ...others] = found
		if (project === undefined) {
			return yield* Console.error(
				`Kira has no project named "${name}". Nothing was kept. Check the name on the project's page.`,
			)
		}
		if (others.length > 0) {
			return yield* Console.error(
				`Kira has ${found.length} projects named "${name}". Nothing was kept. Rename one in Kira first.`,
			)
		}
		yield* keepFolder(project, folder)
		return yield* Console.log(
			`Sessions filed under "${project.title}" start in ${folder} on this machine. Kept in ${foldersPath()}.`,
		)
	}
	if (command === "setup") {
		const kept = yield* readKept
		if (Option.isNone(kept)) {
			return yield* Console.error(NOT_CONNECTED)
		}
		// read and answered by a person: not by what is piped in
		if (!process.stdin.isTTY || !process.stdout.isTTY) {
			return yield* Console.error("Run this in a terminal: it shows what would run, and asks you.")
		}
		const kira = kiraOf(yield* fresh(kept.value, now))
		return yield* allowing({
			sessions: yield* kira.sessions,
			is: isAgreed,
			keep: keepAgreed,
			archiving: yield* kira.archiving ?? Effect.succeed([]),
			isArchive: isArchiveAgreed,
			keepArchive: keepArchiveAgreed,
			say: (line) => Console.log(line),
			ask: asked,
		})
	}
	if (command === "run") {
		const kept = yield* readKept
		if (Option.isNone(kept)) {
			return yield* Console.error(NOT_CONNECTED)
		}
		return yield* hold(kept.value, cwd, usual)
	}
	return yield* Console.error(USAGE)
}).pipe(
	Effect.tapError((error: { readonly message: string }) => Console.error(error.message)),
	Effect.ignore,
	Effect.provide([NodeServices.layer, FetchHttpClient.layer]),
)

NodeRuntime.runMain(main)
