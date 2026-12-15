#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { CONNECTOR, UPDATE_CONNECTOR } from "@kira/wire/ConnectorInstall"
import * as Clock from "effect/Clock"
import { CliError } from "effect/cli"
import * as Console from "effect/Console"
import { Digest, SecureRandom } from "effect/crypto"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import type { HttpClient } from "effect/http/HttpClient"
import * as Option from "effect/Option"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Terminal from "effect/Terminal"
import { resolve } from "node:path"
import { isAgreed, isArchiveAgreed, keepAgreed, keepArchiveAgreed } from "./Agreed.ts"
import { allowing } from "./Allowing.ts"
import { makeArchiveScripts } from "./ArchiveScripts.ts"
import { makeArranging } from "./Arranging.ts"
import { makeBridge } from "./Bridge.ts"
import { runCli } from "./Cli.ts"
import type { Going } from "./Cli.ts"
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
 *   kira-connector update
 *
 * Each takes `--help`; what may be typed is declared in Cli.ts.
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

const NOT_CONNECTED =
	"This machine is not connected yet. Run: kira-connector connect <kira's door address>"

const SIGNED_OUT =
	"This machine was disconnected from Kira, or its sign-in ended. To connect it again, run: connect <kira's door address>"

const now = Clock.currentTimeMillis

/** Asks whoever sits at this terminal. One that closes instead has answered nothing. */
const asking = (terminal: Terminal.Terminal) => (line: string) =>
	Effect.andThen(terminal.display(line), terminal.readLine).pipe(Effect.orElseSucceed(() => ""))

/** Why a command did nothing. The command line says it to whoever ran it, and ends with 1. */
const notDone = (message: string) => Effect.fail(new CliError.UserError({ cause: message }))
const saying = Effect.mapError(
	(error: { readonly message: string }) => new CliError.UserError({ cause: error.message }),
)

/** The sign-in kept from before. */
const signedIn = Effect.flatMap(
	readKept,
	Option.match({ onNone: () => notDone(NOT_CONNECTED), onSome: Effect.succeed }),
)

/** Holds the line to Kira, dialing again whenever it goes. */
const hold = (signed: Kept, { dir, models: usual }: Going) =>
	Effect.gen(function* () {
		const cwd = resolve(dir ?? ".")
		const files = yield* Effect.context<FileSystem.FileSystem>()
		const core = yield* connectCore()
		let kept = signed
		// over every line this program holds: a message cut off with one is not typed again over the next
		const typed = makeTyped()
		const scripts = yield* makeArchiveScripts((project, script) =>
			Effect.provideContext(isArchiveAgreed(project, script), files),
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
			const places = yield* makePlaces()
			const bridge = yield* makeBridge(core, kiraOf(kept), {
				cwd,
				// as a new window of their own terminal starts it: with their profile read
				shell: [shell, "-l"],
				arranging,
				places,
				landing: yield* makeLanding(places),
				agreed: {
					is: (project, plan) => Effect.provideContext(isAgreed(project, plan), files),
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

const cli = runCli<
	CliError.UserError,
	BunServices.BunServices | HttpClient | SecureRandom.SecureRandom | Digest.Digest
>({
	connect: (address, name, going) =>
		Effect.gen(function* () {
			const kept = yield* signIn(address, {
				now,
				say: (line) => Console.log(line),
				...(name === null ? {} : { name }),
			})
			yield* Console.log(`Signed in. Kept in ${keptPath()}.`)
			yield* hold(kept, going)
		}).pipe(saying),
	run: (going) => Effect.flatMap(signedIn, (kept) => hold(kept, going)).pipe(saying),
	folder: (name, path) =>
		Effect.gen(function* () {
			const kept = yield* signedIn
			const folder = resolve(path)
			const files = yield* FileSystem.FileSystem
			const info = yield* Effect.option(files.stat(folder))
			if (Option.isNone(info) || info.value.type !== "Directory") {
				return yield* notDone(`${folder} is not a folder on this machine. Nothing was kept.`)
			}
			const found = yield* kiraOf(yield* fresh(kept, now)).projects(name)
			const [project, ...others] = found
			if (project === undefined) {
				return yield* notDone(
					`Kira has no project named "${name}". Nothing was kept. Check the name on the project's page.`,
				)
			}
			if (others.length > 0) {
				return yield* notDone(
					`Kira has ${found.length} projects named "${name}". Nothing was kept. Rename one in Kira first.`,
				)
			}
			yield* keepFolder(project, folder)
			return yield* Console.log(
				`Sessions filed under "${project.title}" start in ${folder} on this machine. Kept in ${foldersPath()}.`,
			)
		}).pipe(saying),
	setup: Effect.gen(function* () {
		const kept = yield* signedIn
		// read and answered by a person: not by what is piped in
		if (!process.stdin.isTTY || !process.stdout.isTTY) {
			return yield* notDone("Run this in a terminal: it shows what would run, and asks you.")
		}
		const kira = kiraOf(yield* fresh(kept, now))
		return yield* allowing({
			sessions: yield* kira.sessions,
			is: isAgreed,
			keep: keepAgreed,
			archiving: yield* kira.archiving ?? Effect.succeed([]),
			isArchive: isArchiveAgreed,
			keepArchive: keepArchiveAgreed,
			say: (line) => Console.log(line),
			ask: asking(yield* Terminal.Terminal),
		})
	}).pipe(saying),
	update: Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner
		const code = yield* spawner.exitCode(
			ChildProcess.make("sh", ["-c", UPDATE_CONNECTOR], { stdout: "inherit", stderr: "inherit" }),
		)
		if (code !== 0) {
			return yield* notDone("It was not updated: the one that was here still is.")
		}
		return yield* Console.log(
			`A connector that is running goes on as it was until you stop it and run: ${CONNECTOR} run`,
		)
	}).pipe(saying),
})

BunRuntime.runMain(
	cli(process.argv.slice(2)).pipe(
		Effect.provide([
			BunServices.layer,
			FetchHttpClient.layer,
			SecureRandom.layerWebCrypto,
			Digest.layerWebCrypto,
		]),
	),
)
