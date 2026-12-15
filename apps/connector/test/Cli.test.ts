import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { tmpdir } from "node:os"
import { runCli } from "../src/Cli.ts"

const DOOR = "https://door.example.com"
const DIR = tmpdir()

/** What these words come to: what was asked for, and whether they were taken. */
const typed = (...words: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const asked: Array<unknown> = []
		const did = (...what: ReadonlyArray<unknown>) => Effect.sync(() => void asked.push(what))
		const exit = yield* Effect.exit(
			runCli({
				connect: (address, name, going) => did("connect", address, name, going),
				run: (going) => did("run", going),
				folder: (project, folder) => did("folder", project, folder),
				setup: did("setup"),
				update: did("update"),
			})(words),
		)
		return { asked, taken: Exit.isSuccess(exit) }
	}).pipe(Effect.provide(NodeServices.layer))

describe("what is typed after kira-connector", () => {
	it.effect("takes the flags before or after the address", () =>
		Effect.gen(function* () {
			const going = { dir: DIR, models: { "claude-code": "small", codex: "tiny" } }
			const flags = ["--dir", DIR, "--name", "Studio", "--claude-model", "small"]
			const wanted = { asked: [["connect", DOOR, "Studio", going]], taken: true }
			assert.deepStrictEqual(
				yield* typed("connect", DOOR, ...flags, "--codex-model", "tiny"),
				wanted,
			)
			assert.deepStrictEqual(yield* typed("connect", ...flags, "--codex-model=tiny", DOOR), wanted)
			assert.deepStrictEqual(yield* typed("run"), {
				asked: [["run", { dir: null, models: {} }]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("folder", "Web app", "~/code/web"), {
				asked: [["folder", "Web app", "~/code/web"]],
				taken: true,
			})
			assert.deepStrictEqual(yield* typed("setup"), { asked: [["setup"]], taken: true })
			assert.deepStrictEqual(yield* typed("update"), { asked: [["update"]], taken: true })
		}),
	)

	it.effect("does nothing for what is misspelled, missing or not there", () =>
		Effect.gen(function* () {
			for (const words of [
				["run", "--dri", DIR],
				["run", "--dir"],
				["run", "--dir", `${DIR}/not-here-at-all`],
				["connect", "--dir", DIR],
				["connect", DOOR, "--name", "--dir", DIR],
				["folder", "Web app"],
				["conect", DOOR],
			]) {
				const { asked, taken } = yield* typed(...words)
				assert.deepStrictEqual({ asked, taken }, { asked: [], taken: false }, words.join(" "))
			}
		}),
	)

	it.effect("says its help and its version, and does nothing else", () =>
		Effect.gen(function* () {
			for (const words of [["--help"], ["connect", "--help"], ["--version"]]) {
				assert.deepStrictEqual(yield* typed(...words), { asked: [], taken: true })
			}
		}),
	)
})
