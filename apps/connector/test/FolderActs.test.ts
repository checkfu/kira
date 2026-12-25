import { NodeServices } from "@effect/platform-node"
import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import type { FolderAct } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { makeFolderActs } from "../src/FolderActs.ts"
import { dropFolder, keepFolder } from "../src/Folders.ts"
import { botCommands } from "../src/Switches.ts"

// What a bot may do in a folder its person kept for a project here, over real files and a real shell
// in a folder of the test's own.

afterEach(() => {
	vi.unstubAllEnvs()
})

/** A folder kept for a project, a file beside it that is no bot's to touch, and a way to act there. */
const setUp = Effect.gen(function* () {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-folder-acts-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	const folder = join(root, "app")
	mkdirSync(join(folder, "src"), { recursive: true })
	mkdirSync(join(folder, ".git"))
	writeFileSync(join(folder, "readme.md"), "one\ntwo\n")
	writeFileSync(join(folder, ".env"), "KEY=mine\n")
	writeFileSync(join(root, "beside.txt"), "not yours\n")
	yield* keepFolder({ id: "project_app", title: "App" }, folder)
	const acts = yield* makeFolderActs("2 seconds")
	const act = (did: FolderAct, id = "act_1", project = "project_app") =>
		acts({ id, project, act: did })
	const read = (path: string, from = 1) => act({ _tag: "Read", path, from })
	const write = (path: string, text: string, id?: string) => act({ _tag: "Write", path, text }, id)
	const putBack = (of: string) => act({ _tag: "PutBack", of }, "act_back")
	const at = (path: string) => join(folder, path)
	return { root, act, read, write, putBack, at }
}).pipe(Effect.provide(NodeServices.layer))
const DONE = { _tag: "Done", said: "" } as const

describe("a bot in a folder of its person's", () => {
	it.effect("reads files and folders inside it", () =>
		Effect.gen(function* () {
			const { read } = yield* setUp
			assert.deepStrictEqual(yield* read("readme.md"), { _tag: "Done", said: "one\ntwo\n" })
			assert.deepStrictEqual(yield* read("/readme.md", 2), { _tag: "Done", said: "two\n" })
			assert.deepStrictEqual(yield* read(""), {
				_tag: "Done",
				said: "src/\nreadme.md\n[1 more that may hold secrets]",
			})
		}),
	)

	it.effect("says where a long file goes on", () =>
		Effect.gen(function* () {
			const { read, at } = yield* setUp
			writeFileSync(at("long.txt"), `${"x".repeat(999)}\n`.repeat(100))
			const first = yield* read("long.txt")
			assert.isTrue(first._tag === "Done" && first.said.endsWith("\n[cut: read on from line 61]"))
			const rest = yield* read("long.txt", 61)
			assert.strictEqual(rest._tag === "Done" ? rest.said.length : null, 40_000)
		}),
	)

	it.effect("reaches nothing outside it, by a path or by a link", () =>
		Effect.gen(function* () {
			const { root, read, write, at } = yield* setUp
			symlinkSync(join(root, "beside.txt"), at("link.txt"))
			symlinkSync(root, at("up"))
			// a link to nothing: a write through it would make a file outside
			symlinkSync(join(root, "new.txt"), at("dangling.txt"))
			for (const path of ["../beside.txt", "link.txt", "up/beside.txt"]) {
				assert.strictEqual((yield* read(path))._tag, "Refused", path)
				assert.strictEqual((yield* write(path, "mine now"))._tag, "Refused", path)
			}
			for (const path of ["../made.txt", "up/made.txt", "dangling.txt", ""]) {
				assert.strictEqual((yield* write(path, "mine now"))._tag, "Refused", path)
			}
			assert.strictEqual(readFileSync(join(root, "beside.txt"), "utf8"), "not yours\n")
			assert.isFalse(existsSync(join(root, "made.txt")))
			assert.isFalse(existsSync(join(root, "new.txt")))
		}),
	)

	it.effect("writes no other file than the one that was asked for", () =>
		Effect.gen(function* () {
			const { write, at } = yield* setUp
			mkdirSync(at("docs"))
			mkdirSync(at("tools"))
			writeFileSync(at("tools/start"), "mine\n")
			symlinkSync("../tools/start", at("docs/notes.md"))
			symlinkSync("tools", at("notes"))
			for (const path of ["docs/notes.md", "notes/start", "notes/new"]) {
				const told = yield* write(path, "theirs\n")
				assert.isTrue(told._tag === "Refused" && told.why.includes("tools/"), path)
			}
			assert.strictEqual(readFileSync(at("tools/start"), "utf8"), "mine\n")
			assert.isFalse(existsSync(at("tools/new")))
			assert.deepStrictEqual(yield* write("tools/start", "asked\n"), DONE)
		}),
	)

	it.effect(
		"neither reads nor writes what holds secrets, git's own folder or the connector's",
		() =>
			Effect.gen(function* () {
				const { root, act, read, write, at } = yield* setUp
				for (const path of [".env", ".git/config", ".g\u200Cit/config", "deploy.pem"]) {
					assert.strictEqual((yield* read(path))._tag, "Refused", path)
					assert.strictEqual((yield* write(path, "x"))._tag, "Refused", path)
				}
				assert.strictEqual(readFileSync(at(".env"), "utf8"), "KEY=mine\n")
				// a folder that holds what the connector keeps
				yield* Effect.provide(keepFolder({ id: "all", title: "All" }, root), NodeServices.layer)
				for (const did of [
					{ _tag: "Read", path: "config/folders.json", from: 1 },
					{ _tag: "Write", path: "config/folders.json", text: "{}" },
					// on many a computer this is the same folder; elsewhere there is none by this name
					{ _tag: "Write", path: "CONFIG/folders.json", text: "{}" },
				] as const) {
					assert.strictEqual((yield* act(did, "act_1", "all"))._tag, "Refused")
				}
			}),
	)

	it.effect("does nothing for a project with no folder here, or one let go of", () =>
		Effect.gen(function* () {
			const { act, read } = yield* setUp
			const other = yield* act({ _tag: "Run", command: "touch ran" }, "act_1", "project_other")
			assert.strictEqual(other._tag, "Refused")
			yield* Effect.provide(dropFolder("project_app"), NodeServices.layer)
			assert.strictEqual((yield* read("readme.md"))._tag, "Refused")
		}),
	)

	it.effect("writes a file, and puts back the one that was there", () =>
		Effect.gen(function* () {
			const { write, putBack, at } = yield* setUp
			assert.deepStrictEqual(yield* write("readme.md", "new\n", "act_a"), DONE)
			assert.strictEqual(readFileSync(at("readme.md"), "utf8"), "new\n")
			assert.deepStrictEqual(yield* putBack("act_a"), DONE)
			assert.strictEqual(readFileSync(at("readme.md"), "utf8"), "one\ntwo\n")
			// asked again, there is nothing more to do
			assert.deepStrictEqual(yield* putBack("act_a"), DONE)
		}),
	)

	it.effect(
		"keeps the first copy when a write is asked again, and never writes over a change",
		() =>
			Effect.gen(function* () {
				const { write, putBack, at } = yield* setUp
				assert.deepStrictEqual(yield* write("readme.md", "new\n", "act_a"), DONE)
				// its answer was lost: it is done, and what was there before it is still kept
				assert.deepStrictEqual(yield* write("readme.md", "new\n", "act_a"), DONE)
				assert.deepStrictEqual(yield* putBack("act_a"), DONE)
				assert.strictEqual(readFileSync(at("readme.md"), "utf8"), "one\ntwo\n")
				// kept, but cut off before it was written: it is written now
				assert.deepStrictEqual(yield* write("readme.md", "new\n", "act_a"), DONE)
				assert.strictEqual(readFileSync(at("readme.md"), "utf8"), "new\n")
				writeFileSync(at("readme.md"), "by hand\n")
				assert.strictEqual((yield* write("readme.md", "new\n", "act_a"))._tag, "Refused")
				assert.strictEqual(readFileSync(at("readme.md"), "utf8"), "by hand\n")
				// another write under the same id is not this one
				assert.strictEqual((yield* write("other.md", "new\n", "act_a"))._tag, "Refused")
				assert.isFalse(existsSync(at("other.md")))
			}),
	)

	it.effect("takes away a file that was new, with its folders made on the way", () =>
		Effect.gen(function* () {
			const { write, putBack, at } = yield* setUp
			assert.deepStrictEqual(yield* write("docs/deep/a.md", "a\n", "act_a"), DONE)
			assert.strictEqual(readFileSync(at("docs/deep/a.md"), "utf8"), "a\n")
			assert.deepStrictEqual(yield* putBack("act_a"), DONE)
			assert.isFalse(existsSync(at("docs/deep/a.md")))
		}),
	)

	it.effect("leaves a file that was changed since as it is", () =>
		Effect.gen(function* () {
			const { write, putBack, at } = yield* setUp
			yield* write("readme.md", "new\n", "act_a")
			writeFileSync(at("readme.md"), "by hand\n")
			assert.strictEqual((yield* putBack("act_a"))._tag, "Refused")
			assert.strictEqual(readFileSync(at("readme.md"), "utf8"), "by hand\n")
			assert.strictEqual((yield* putBack("act_never"))._tag, "Refused")
			assert.strictEqual((yield* putBack("../folders"))._tag, "Refused")
		}),
	)

	it.live(
		"runs a command there once its person said so here, and stops one that takes too long",
		() =>
			Effect.gen(function* () {
				const { act, at } = yield* setUp
				assert.strictEqual((yield* act({ _tag: "Run", command: "touch early" }))._tag, "Refused")
				assert.isFalse(existsSync(at("early")))
				yield* Effect.provide(
					botCommands.asking({ say: () => Effect.void, ask: () => Effect.succeed("on") }),
					NodeServices.layer,
				)
				const ran = yield* act({ _tag: "Run", command: "pwd; echo TOKEN=abc; exit 3" })
				assert.deepStrictEqual(ran, {
					_tag: "Done",
					said: `[exit code 3]\n${at(".")}\nTOKEN=[hidden]\n`,
				})
				const long = yield* act({ _tag: "Run", command: "echo begun; sleep 5; touch ended" })
				assert.isTrue(long._tag === "Done" && long.said.startsWith("[stopped"))
				assert.isFalse(existsSync(at("ended")))
			}),
	)
})
