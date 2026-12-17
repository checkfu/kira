import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { join } from "node:path"
import { makePictures } from "../src/Pictures.ts"
import { setUp } from "./fakeBridge.ts"

// The pictures sent to a session's agent, as files on this machine, in a folder made for the test.

const PNG = { kind: "png", data: "aGk=" } as const

describe("the pictures sent to a session", () => {
	it.effect("are files of the session's own, readable by this person alone", () =>
		Effect.gen(function* () {
			const files = yield* FileSystem.FileSystem
			const root = join(yield* files.makeTempDirectoryScoped(), "pictures")
			const pictures = yield* makePictures(root)
			const [first = "", second = ""] = yield* pictures.keep("code_one", [
				PNG,
				{ kind: "jpg", data: "eW8=" },
			])
			const [again = ""] = yield* pictures.keep("code_one", [PNG])
			assert.strictEqual(yield* files.readFileString(first), "hi")
			assert.isTrue(first.startsWith(join(root, "code_one")))
			assert.isTrue(first.endsWith("picture-1.png"))
			assert.isTrue(second.endsWith("picture-2.jpg"))
			assert.notStrictEqual(again, first)
			assert.strictEqual((yield* files.stat(first)).mode & 0o77, 0)
			assert.strictEqual((yield* files.stat(join(root, "code_one"))).mode & 0o77, 0)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("are never put outside their folder", () =>
		Effect.gen(function* () {
			const files = yield* FileSystem.FileSystem
			const above = yield* files.makeTempDirectoryScoped()
			const pictures = yield* makePictures(join(above, "pictures"))
			const refused = yield* Effect.flip(pictures.keep("../elsewhere", [PNG]))
			assert.strictEqual(refused._tag, "PicturesError")
			assert.deepStrictEqual(yield* files.readDirectory(above), [])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect(
		"are beside the files given before it began, each by its own name and in its own place",
		() =>
			Effect.gen(function* () {
				const files = yield* FileSystem.FileSystem
				const root = join(yield* files.makeTempDirectoryScoped(), "pictures")
				const pictures = yield* makePictures(root)
				const bytes = new TextEncoder().encode("the spec")
				const own = join(root, "code_one")
				const given = yield* pictures.give("code_one", 0, "spec v2.pdf", bytes)
				assert.strictEqual(given, join(own, "given-1", "spec v2.pdf"))
				assert.strictEqual(yield* files.readFileString(given), "the spec")
				assert.strictEqual((yield* files.stat(given)).mode & 0o77, 0)
				// another of the same name has a place of its own; the same one again takes its own place
				assert.notStrictEqual(yield* pictures.give("code_one", 1, "spec v2.pdf", bytes), given)
				assert.strictEqual(yield* pictures.give("code_one", 0, "spec v2.pdf", bytes), given)
				// a name that is a way elsewhere, or a hidden file's, is not used
				for (const name of [
					"../../up.txt",
					"a/b.txt",
					"..",
					".bashrc",
					"",
					String.raw`a\b`,
					"a\nb",
				]) {
					assert.strictEqual(
						yield* pictures.give("code_one", 2, name, bytes),
						join(own, "given-3", "file-3"),
					)
				}
				const refused = yield* Effect.flip(pictures.give("../elsewhere", 0, "a.txt", bytes))
				assert.strictEqual(refused._tag, "PicturesError")
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("go with every session that is not among the ones named", () =>
		Effect.gen(function* () {
			const files = yield* FileSystem.FileSystem
			const root = join(yield* files.makeTempDirectoryScoped(), "pictures")
			const pictures = yield* makePictures(root)
			// nothing was kept yet: nothing to clear
			yield* pictures.clearBut(new Set())
			yield* pictures.keep("code_one", [PNG])
			const [kept = ""] = yield* pictures.keep("code_two", [PNG])
			yield* pictures.clearBut(new Set(["code_two"]))
			assert.deepStrictEqual(yield* files.readDirectory(root), ["code_two"])
			assert.isTrue(yield* files.exists(kept))
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("stay when their session ends, and go once it is archived", () =>
		Effect.gen(function* () {
			const { bridge, change, sessions, kept } = yield* setUp
			yield* kept.keep("s1", [PNG])
			change("s1", { state: "ended" })
			yield* bridge.reconcile
			assert.deepStrictEqual([...kept.of.keys()], ["s1"])
			// an archived session is no longer among the ones kira names
			sessions.length = 0
			yield* bridge.reconcile
			assert.deepStrictEqual([...kept.of.keys()], [])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
