import { assert, describe, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"

import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { FILES_FOUND_MOST, FOLDER_PAGE, MACHINE_FILE_MOST } from "@kira/wire/MachineApi"
import type { FilesWant } from "@kira/wire/MachineApi"
import { makeSessionPlaces } from "../src/SessionPlaces.ts"
import { here } from "./machine.ts"

const AS = {
	PATH: process.env["PATH"],
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "t",
	GIT_AUTHOR_EMAIL: "t@example.com",
	GIT_COMMITTER_NAME: "t",
	GIT_COMMITTER_EMAIL: "t@example.com",
}
const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: AS, stdio: "pipe" })
const put = (root: string, path: string, text: string | Uint8Array) => {
	mkdirSync(dirname(join(root, path)), { recursive: true })
	writeFileSync(join(root, path), text)
}

/** A session in a worktree of its own, and a file beside it that is not its to read. */
const going = Effect.gen(function* () {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-files-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	const repo = join(root, "repo")
	mkdirSync(repo)
	sh(repo, "init", "-q", "-b", "main")
	put(repo, "readme.md", "needle one\n")
	put(repo, "src/app.ts", "const a = 1\nconst needle = 2\n")
	put(repo, ".gitignore", "built\n")
	sh(repo, "add", ".")
	sh(repo, "commit", "-q", "-m", "first")
	put(root, "outside/secret.txt", "needle outside\n")
	const places = makeSessionPlaces(here)
	const { cwd } = yield* places.house("code_a", repo)
	const ask = (want: FilesWant) => places.files("code_a", want)
	const file = (path: string) => ask({ _tag: "File", path })
	const folder = (path: string, page: string | null = null) => ask({ _tag: "Folder", path, page })
	const find = (query: string) => ask({ _tag: "Find", query })
	const save = (path: string, was: string, text: string) =>
		ask({ _tag: "Write", path, was: createHash("sha256").update(was).digest("hex"), text })
	return { root, places, cwd, file, folder, find, save }
})
const OUTSIDE = { _tag: "Not", why: "That is not in its worktree." } as const

describe("a session's files, read for its owner", () => {
	it.effect("lists a folder, folders first, without git's own and without secrets", () =>
		Effect.gen(function* () {
			const { cwd, folder } = yield* going
			put(cwd, ".env", "KEY=mine\n")
			put(cwd, "cert.pem", "mine\n")
			const top = yield* folder("/")
			assert.deepStrictEqual(top, {
				_tag: "Folder",
				read: {
					entries: [
						{ kind: "folder", name: "src", path: "/src", size: null },
						{ kind: "file", name: ".gitignore", path: "/.gitignore", size: 6 },
						{ kind: "file", name: "readme.md", path: "/readme.md", size: 11 },
					],
					next: null,
					hidden: 2,
					saved: true,
				},
			})
			const gone = yield* folder("/nowhere")
			assert.isFalse(gone._tag === "Folder" && gone.read.saved)
		}),
	)

	it.effect("gives a long folder a page at a time", () =>
		Effect.gen(function* () {
			const { cwd, folder } = yield* going
			for (let at = 0; at < FOLDER_PAGE + 3; at += 1) {
				put(cwd, `many/${String(at).padStart(4, "0")}.txt`, "x")
			}
			const first = yield* folder("/many")
			const next = first._tag === "Folder" ? first.read.next : null
			assert.isNotNull(next)
			const rest = yield* folder("/many", next)
			assert.deepStrictEqual(
				rest._tag === "Folder" ? [rest.read.entries.length, rest.read.next] : rest,
				[3, null],
			)
		}),
	)

	it.effect("reads one file, or says why not", () =>
		Effect.gen(function* () {
			const { cwd, file } = yield* going
			put(cwd, ".env", "KEY=mine\n")
			put(cwd, "picture", Uint8Array.from([1, 0, 2]))
			put(cwd, "big.txt", "x".repeat(MACHINE_FILE_MOST + 1))
			symlinkSync(".env", join(cwd, "plain.txt"))
			const read = (path: string) =>
				Effect.map(file(path), (told) => (told._tag === "File" ? told.read : told))
			assert.deepStrictEqual(yield* read("/readme.md"), {
				_tag: "Text",
				path: "/readme.md",
				size: 11,
				text: "needle one\n",
				version: createHash("sha256").update("needle one\n").digest("hex"),
			})
			assert.strictEqual((yield* read("/picture"))._tag, "Binary")
			assert.deepStrictEqual(yield* read("/big.txt"), {
				_tag: "TooLarge",
				path: "/big.txt",
				most: MACHINE_FILE_MOST,
			})
			assert.strictEqual((yield* read("/.env"))._tag, "Hidden")
			assert.strictEqual((yield* read("/plain.txt"))._tag, "Hidden")
			assert.strictEqual((yield* read("/gone.txt"))._tag, "Gone")
			assert.strictEqual((yield* read("/src"))._tag, "Gone")
		}),
	)

	it.effect("never leaves the worktree: not by a path, not by a link, not into git's own", () =>
		Effect.gen(function* () {
			const { root, places, cwd, file, folder, find } = yield* going
			symlinkSync(join(root, "outside"), join(cwd, "way"))
			symlinkSync(join(root, "outside/secret.txt"), join(cwd, "linked.txt"))
			for (const path of [
				"/../outside/secret.txt",
				"/src/../../outside/secret.txt",
				"/way/secret.txt",
				"/linked.txt",
				"/.git",
				"/.GIT/config",
			]) {
				assert.deepStrictEqual(yield* file(path), OUTSIDE, path)
			}
			for (const path of ["/..", "/way", "/.git", "/src/../.."]) {
				assert.deepStrictEqual(yield* folder(path), OUTSIDE, path)
			}
			// an absolute path is read from the worktree's top
			const absolute = yield* file(join(root, "outside/secret.txt"))
			assert.strictEqual(absolute._tag === "File" ? absolute.read._tag : absolute._tag, "Gone")
			const found = yield* find("needle outside")
			assert.deepStrictEqual(found, { _tag: "Find", found: { matches: [], truncated: false } })
			assert.strictEqual(
				(yield* places.files("code_nobody", { _tag: "File", path: "/readme.md" }))._tag,
				"Not",
			)
		}),
	)

	it.effect(
		"finds lines in what git tracks and in new files, never in secrets or ignored ones",
		() =>
			Effect.gen(function* () {
				const { cwd, find } = yield* going
				put(cwd, "new.txt", "a needle here\n")
				put(cwd, ".env", "needle=mine\n")
				put(cwd, "built/out.txt", "needle\n")
				const found = yield* find("needle")
				assert.deepStrictEqual(
					found._tag === "Find"
						? found.found.matches
								.map(({ path, line, text }) => `${path}:${line} ${text}`)
								.toSorted()
						: found,
					["/new.txt:1 a needle here", "/readme.md:1 needle one", "/src/app.ts:2 const needle = 2"],
				)
				// words that look like an option, or a pattern, are only words
				assert.deepStrictEqual(yield* find("--open-files-in-pager=x"), {
					_tag: "Find",
					found: { matches: [], truncated: false },
				})
				assert.deepStrictEqual(yield* find("needle.*"), {
					_tag: "Find",
					found: { matches: [], truncated: false },
				})
				put(cwd, "lots.txt", "needle\n".repeat(FILES_FOUND_MOST * 2))
				const lots = yield* find("needle")
				assert.deepStrictEqual(
					lots._tag === "Find" ? [lots.found.matches.length, lots.found.truncated] : lots,
					[FILES_FOUND_MOST, true],
				)
			}),
	)
})

describe("a session's file, changed by its owner", () => {
	it.effect("is written over what they began from, and stays the same file", () =>
		Effect.gen(function* () {
			const { cwd, file, places, save } = yield* going
			const run = join(cwd, "src/app.ts")
			chmodSync(run, 0o755)
			const was = readFileSync(run, "utf8")
			const saved = yield* save("/src/app.ts", was, "const a = 2\r\n")
			const read = yield* file("/src/app.ts")
			assert.strictEqual(readFileSync(run, "utf8"), "const a = 2\r\n")
			assert.strictEqual(statSync(run).mode & 0o777, 0o755)
			assert.deepStrictEqual(
				saved._tag === "Write" && saved.saved._tag === "Saved" ? saved.saved.version : saved,
				read._tag === "File" && read.read._tag === "Text" ? read.read.version : read,
			)
			// its answer was lost: asked again, it is saved as it was
			assert.deepStrictEqual(yield* save("/src/app.ts", was, "const a = 2\r\n"), saved)
			// its agent is told once
			assert.include((yield* places.turnBegins("code_a", 1)).join(""), '"src/app.ts"')
			assert.deepStrictEqual(yield* places.turnBegins("code_a", 2), [])
		}),
	)

	it.effect("is never written over what the agent wrote meanwhile, or made again once gone", () =>
		Effect.gen(function* () {
			const { cwd, file, places, save } = yield* going
			put(cwd, "readme.md", "the agent's\n")
			const now = yield* file("/readme.md")
			assert.deepStrictEqual(yield* save("/readme.md", "needle one\n", "mine\n"), {
				_tag: "Write",
				saved: {
					_tag: "Changed",
					read: now._tag === "File" ? now.read : assert.fail("not read"),
				},
			})
			assert.strictEqual(readFileSync(join(cwd, "readme.md"), "utf8"), "the agent's\n")
			assert.deepStrictEqual(yield* save("/new.md", "", "mine\n"), {
				_tag: "Write",
				saved: { _tag: "Changed", read: { _tag: "Gone", path: "/new.md" } },
			})
			assert.deepStrictEqual(yield* places.turnBegins("code_a", 1), [])
		}),
	)

	it.effect("is not one outside its worktree, git's own, a secret, or too large", () =>
		Effect.gen(function* () {
			const { root, cwd, save } = yield* going
			const outside = join(root, "outside/secret.txt")
			symlinkSync(outside, join(cwd, "linked.txt"))
			put(cwd, ".env", "KEY=mine\n")
			symlinkSync(".env", join(cwd, "plain.txt"))
			for (const path of ["/../outside/secret.txt", "/linked.txt", "/.git"]) {
				assert.deepStrictEqual(yield* save(path, "needle outside\n", "x"), OUTSIDE, path)
			}
			for (const path of ["/.env", "/plain.txt"]) {
				assert.deepStrictEqual(yield* save(path, "KEY=mine\n", "KEY=yours\n"), {
					_tag: "Write",
					saved: { _tag: "Changed", read: { _tag: "Hidden", path } },
				})
			}
			const large = yield* save("/readme.md", "needle one\n", "é".repeat(MACHINE_FILE_MOST - 1))
			assert.strictEqual(large._tag, "Not")
			assert.strictEqual(readFileSync(outside, "utf8"), "needle outside\n")
			assert.strictEqual(readFileSync(join(cwd, ".env"), "utf8"), "KEY=mine\n")
			assert.strictEqual(readFileSync(join(cwd, "readme.md"), "utf8"), "needle one\n")
		}),
	)
})
