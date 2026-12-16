import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import type { Arranged, Arrangement } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { vi } from "vitest"
import { makeArranging } from "../src/Arranging.ts"
import { commandPath } from "../src/Command.ts"
import { foldersPath } from "../src/Folders.ts"
import { modelsPath } from "../src/Models.ts"
import { saying, setUpWith } from "./fakeBridge.ts"

// How a machine is set up, over its own files and git itself.

/** A folder of two repositories and one that is none, with this machine's kept things beside it. */
const setUp = (usual: { readonly codex?: string } = {}) =>
	Effect.gen(function* () {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-arrange-")))
		vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
		vi.stubEnv("HOME", root)
		const work = join(root, "work")
		for (const name of ["api", "web"]) {
			execFileSync("git", ["init", "-q", "-b", "main", join(work, name)])
		}
		mkdirSync(join(work, "letters"))
		writeFileSync(join(work, "letters", "diary.txt"), "dear")
		const bin = join(root, "bin")
		mkdirSync(bin)
		writeFileSync(join(bin, "codex"), "")
		const arranging = yield* makeArranging({ start: work, usual, path: bin })
		return { arranging, root, work }
	})

const stands = (arranged: Arranged): Arrangement => {
	if (arranged._tag === "Refused") {
		throw new Error(`Refused: ${arranged.why}`)
	}
	return arranged.arrangement
}

describe("A machine's setup", () => {
	it.effect("offers the repositories where sessions start, and says nothing of other folders", () =>
		Effect.gen(function* () {
			const { arranging, work } = yield* setUp()
			const read = yield* arranging.arrange(null, null)
			assert.deepStrictEqual(stands(read).offered, [join(work, "api"), join(work, "web")])
			assert.notInclude(JSON.stringify(read), "letters")
			assert.notInclude(JSON.stringify(read), "diary")
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("keeps a project's folder in its own file, says when it goes, and drops it", () =>
		Effect.gen(function* () {
			const { arranging, root, work } = yield* setUp()
			const set = yield* arranging.arrange(
				{ _tag: "Folder", project: "p1", path: "~/work/web/" },
				"Launch",
			)
			const path = join(root, "work", "web")
			assert.deepStrictEqual(stands(set).folders, [
				{ project: { id: "p1", title: "Launch" }, path, fault: null },
			])
			assert.strictEqual(yield* arranging.folderOf("p1"), path)
			rmSync(join(work, "web"), { recursive: true })
			assert.strictEqual(stands(yield* arranging.arrange(null, null)).folders[0]?.fault, "missing")
			yield* arranging.arrange({ _tag: "Folder", project: "p1", path: null }, null)
			assert.isUndefined(yield* arranging.folderOf("p1"))
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("keeps no folder that is not there, is a file, or is in no repository", () =>
		Effect.gen(function* () {
			const { arranging, work } = yield* setUp()
			const set = (path: string) =>
				arranging.arrange({ _tag: "Folder", project: "p1", path }, "Launch")
			assert.deepStrictEqual(yield* set(join(work, "gone")), { _tag: "Refused", why: "missing" })
			assert.deepStrictEqual(yield* set(join(work, "letters/diary.txt")), {
				_tag: "Refused",
				why: "missing",
			})
			assert.deepStrictEqual(yield* set(join(work, "letters")), {
				_tag: "Refused",
				why: "no_repository",
			})
			assert.isUndefined(yield* arranging.folderOf("p1"))
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("starts a tool on the model set here, else on the one it was started with", () =>
		Effect.gen(function* () {
			const { arranging } = yield* setUp({ codex: "small" })
			assert.deepStrictEqual(stands(yield* arranging.arrange(null, null)).tools, [
				{ tool: "claude-code", installed: false, model: null, usual: null, command: null },
				{ tool: "codex", installed: true, model: null, usual: "small", command: null },
				{ tool: "other", installed: false, model: null, usual: null, command: null },
			])
			assert.strictEqual(yield* arranging.modelOf("codex"), "small")
			yield* arranging.arrange({ _tag: "Model", tool: "codex", model: "large" }, null)
			assert.strictEqual(yield* arranging.modelOf("codex"), "large")
			assert.isUndefined(yield* arranging.modelOf("claude-code"))
			yield* arranging.arrange({ _tag: "Model", tool: "codex", model: null }, null)
			assert.strictEqual(yield* arranging.modelOf("codex"), "small")
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("never writes over a file it can't read, nor takes an option for a model", () =>
		Effect.gen(function* () {
			const { arranging, root, work } = yield* setUp()
			mkdirSync(join(root, "config"))
			writeFileSync(foldersPath(), "{ half")
			assert.deepStrictEqual(
				yield* arranging.arrange(
					{ _tag: "Folder", project: "p1", path: join(work, "web") },
					"Launch",
				),
				{ _tag: "Refused", why: "not_kept" },
			)
			assert.strictEqual(readFileSync(foldersPath(), "utf8"), "{ half")
			writeFileSync(modelsPath(), JSON.stringify({ codex: "--yolo" }))
			assert.isUndefined(yield* arranging.modelOf("codex"))
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.live(
		"is changed down the line, and the next session starts in that folder on that model",
		() =>
			Effect.gen(function* () {
				const { arranging, work } = yield* setUp()
				const { bridge, runs, sessions } = yield* setUpWith({ arranging })
				const answer = yield* saying(bridge, {
					_tag: "arrange",
					ask: 1,
					change: { _tag: "Folder", project: "p1", path: join(work, "web") },
					title: "Launch",
				})
				assert.strictEqual(
					answer._tag === "arranged" ? answer.arranged._tag : answer._tag,
					"Stands",
				)
				yield* saying(bridge, {
					_tag: "arrange",
					ask: 2,
					change: { _tag: "Model", tool: "codex", model: "large" },
					title: null,
				})
				sessions.push({
					id: "s2",
					title: "Try",
					harness: "codex",
					terminal: null,
					state: null,
					project: { id: "p1", title: "Launch" },
				})
				yield* bridge.reconcile
				const run = runs.at(-1)
				assert.deepStrictEqual(
					[run?.argv, run?.cwd],
					[["codex", "--no-daemon", "--model", "large"], join(work, "web")],
				)
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect(
		"keeps the command line of a tool of its owner's own in a file of its own, and offers the tool once it is set",
		() =>
			Effect.gen(function* () {
				const { arranging } = yield* setUp()
				const before = stands(yield* arranging.arrange(null, null)).tools.find(
					({ tool }) => tool === "other",
				)
				assert.deepStrictEqual(before, {
					tool: "other",
					installed: false,
					model: null,
					usual: null,
					command: null,
				})
				assert.isNull(yield* arranging.commandOf)
				const set = yield* arranging.arrange(
					{ _tag: "Command", command: 'aider --message "$KIRA_PROMPT"' },
					null,
				)
				assert.strictEqual(stands(set).tools.find(({ tool }) => tool === "other")?.installed, true)
				assert.strictEqual(yield* arranging.commandOf, 'aider --message "$KIRA_PROMPT"')
				yield* arranging.arrange({ _tag: "Command", command: null }, null)
				assert.isNull(yield* arranging.commandOf)
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect(
		"never writes over a command file it can't read, nor runs a line with a control character in it",
		() =>
			Effect.gen(function* () {
				const { arranging, root } = yield* setUp()
				mkdirSync(join(root, "config"))
				writeFileSync(commandPath(), "{ half")
				assert.deepStrictEqual(
					yield* arranging.arrange({ _tag: "Command", command: "tool" }, null),
					{ _tag: "Refused", why: "not_kept" },
				)
				assert.strictEqual(readFileSync(commandPath(), "utf8"), "{ half")
				writeFileSync(commandPath(), JSON.stringify({ command: "run\u0007it" }))
				assert.isNull(yield* arranging.commandOf)
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.live(
		"starts a session of the tool of its owner's own with their command line, the first words in its environment",
		() =>
			Effect.gen(function* () {
				const { arranging, work } = yield* setUp()
				const { bridge, runs, sessions } = yield* setUpWith({ arranging })
				yield* arranging.arrange(
					{ _tag: "Folder", project: "p1", path: join(work, "web") },
					"Launch",
				)
				sessions.push({
					id: "s3",
					title: "Try",
					harness: "other",
					terminal: null,
					state: null,
					project: { id: "p1", title: "Launch" },
					prompt: "fix the list",
				})
				// its owner has not set a command line: nothing is started for it
				yield* bridge.reconcile
				const before = runs.length
				yield* arranging.arrange(
					{ _tag: "Command", command: 'aider --message "$KIRA_PROMPT"' },
					null,
				)
				yield* bridge.reconcile
				assert.strictEqual(runs.length, before + 1)
				const run = runs.at(-1)
				assert.deepStrictEqual(
					[run?.argv, run?.env, run?.cwd],
					[
						["sh", "-c", 'aider --message "$KIRA_PROMPT"'],
						{ KIRA_PROMPT: "fix the list" },
						join(work, "web"),
					],
				)
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
