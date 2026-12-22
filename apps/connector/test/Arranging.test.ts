import * as FileSystem from "effect/FileSystem"
import { systemError } from "effect/PlatformError"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { ArrangeChange } from "@kira/wire/MachineApi"
import type { Arranged, Arrangement } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { execFileSync } from "node:child_process"
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { vi } from "vitest"
import { isAgreed, keepAgreed } from "../src/Agreed.ts"
import { makeArranging } from "../src/Arranging.ts"
import { makeGit } from "../src/Machine.ts"
import type { Git } from "../src/Places.ts"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { commandPath } from "../src/Command.ts"
import { foldersPath, folderOf } from "../src/Folders.ts"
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
	if (arranged._tag !== "Stands") {
		throw new Error(`Not standing: ${arranged._tag}`)
	}
	return arranged.arrangement
}

describe("A machine's setup", () => {
	it.effect(
		"reads only committed regular worktree defaults in the mapped repository",
		() =>
			Effect.gen(function* () {
				const { arranging, work } = yield* setUp()
				const cwd = join(work, "web")
				const git = (...args: Array<string>) =>
					execFileSync(
						"git",
						["-C", cwd, "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", ...args],
						{ encoding: "utf8" },
					).trim()
				const read = arranging.arrange({ _tag: "Defaults", project: "p1" }, null)
				const missing = { _tag: "Defaults", source: null } as const
				assert.deepStrictEqual(yield* read, missing)
				yield* arranging.arrange({ _tag: "Folder", project: "p1", path: cwd }, "web")
				mkdirSync(join(cwd, ".kira"))
				const file = join(cwd, ".kira/worktree.json")
				const scripts = { setup_script: "echo setup" }
				writeFileSync(file, JSON.stringify(scripts))
				assert.deepStrictEqual(yield* read, missing)
				const save = () => {
					git("add", "--", ".kira")
					git("commit", "-qm", "fixture")
					return git("rev-parse", "HEAD")
				}
				const revision = save()
				const plan = (script: string) => ({ _tag: "Setup", plan: { script, copy: null } }) as const
				yield* keepAgreed("p1", plan("echo old"))
				writeFileSync(file, "private uncommitted bytes")
				assert.deepStrictEqual(yield* read, {
					_tag: "Defaults",
					source: { folder: cwd, revision, scripts },
				})
				assert.isTrue(yield* isAgreed("p1", plan("echo old")))
				assert.isFalse(yield* isAgreed("p1", plan(scripts.setup_script)))
				for (const text of [
					"{",
					"{}",
					'{"archive_script":" "}',
					'{"setup_script":"x","run_script":"y"}',
					JSON.stringify({ setup_script: "a".repeat(65_537) }),
				]) {
					writeFileSync(file, text)
					save()
					assert.deepStrictEqual(yield* read, missing)
				}
				git("rm", "-q", ".kira/worktree.json")
				mkdirSync(join(cwd, ".kira"), { recursive: true })
				symlinkSync("../private", file)
				save()
				assert.deepStrictEqual(yield* read, missing)
			}).pipe(Effect.provide(NodeServices.layer)),
		30_000,
	)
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

	it.effect("distinguishes absent folders from unreadable mappings and rereads repairs", () =>
		Effect.gen(function* () {
			const { arranging, root, work } = yield* setUp()
			assert.isUndefined(yield* arranging.folderOf("p1"))
			mkdirSync(join(root, "config"))
			for (const broken of ["{", '{"p1":{"path":7}}']) {
				writeFileSync(foldersPath(), broken)
				const error = yield* Effect.flip(arranging.folderOf("p1"))
				assert.include(error.message, foldersPath())
				assert.strictEqual(readFileSync(foldersPath(), "utf8"), broken)
			}
			writeFileSync(foldersPath(), JSON.stringify({ p1: { title: "web", path: work } }))
			const denied = FileSystem.makeNoop({
				exists: () => Effect.succeed(true),
				readFileString: () =>
					Effect.fail(
						systemError({
							_tag: "PermissionDenied",
							module: "FileSystem",
							method: "readFileString",
						}),
					),
			})
			assert.include(
				(yield* folderOf("p1").pipe(
					Effect.provideService(FileSystem.FileSystem, denied),
					Effect.flip,
				)).message,
				foldersPath(),
			)
			assert.isUndefined(yield* arranging.folderOf("other"))
			assert.strictEqual(yield* arranging.folderOf("p1"), work)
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
		"is changed down the line, and the next session of that project starts in that folder",
		() =>
			Effect.gen(function* () {
				const { arranging, work } = yield* setUp()
				const { bridge } = yield* setUpWith({ arranging })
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
				assert.strictEqual(yield* arranging.folderOf("p1"), join(work, "web"))
				assert.strictEqual(yield* arranging.modelOf("codex"), "large")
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
})

/** A git that clones as asked of it, and is the real one for everything else. */
const cloning = (how: "ok" | "denied" | "fails") =>
	Effect.gen(function* () {
		const real = makeGit(yield* ChildProcessSpawner)
		const asked: Array<ReadonlyArray<string>> = []
		const run: Git = (cwd, args, env) => {
			if (args[0] !== "clone") {
				return real(cwd, args, env)
			}
			return Effect.sync(() => {
				asked.push(args)
				if (how === "ok") {
					const to = args.at(-1) ?? ""
					mkdirSync(dirname(to), { recursive: true })
					execFileSync("git", ["init", "-q", "-b", "main", to])
					execFileSync("git", ["-C", to, "remote", "add", "origin", args.at(-2) ?? ""])
					return { code: 0, out: "", err: "" }
				}
				return {
					code: 128,
					out: "",
					err:
						how === "denied"
							? "fatal: could not read Username for 'https://github.com': terminal prompts disabled"
							: "fatal: unable to access: the network is down",
				}
			})
		}
		return { run, asked }
	})

/** A repository on this machine whose origin is the address given. */
const repoWithOrigin = (path: string, origin: string | null) => {
	execFileSync("git", ["init", "-q", "-b", "main", path])
	if (origin !== null) {
		execFileSync("git", ["-C", path, "remote", "add", "origin", origin])
	}
}

const WEB = "https://github.com/acme/web"

describe("a workspace's folder on this machine", () => {
	it.effect("is cloned into ~/kira-code/<owner>/<repo> and kept as the workspace's folder", () =>
		Effect.gen(function* () {
			const { root, work } = yield* setUp()
			const { run, asked } = yield* cloning("ok")
			const arranging = yield* makeArranging({ start: work, usual: {}, run })
			const done = yield* arranging.arrange({ _tag: "Clone", project: "p1", repo: WEB }, "acme/web")
			const path = join(root, "kira-code", "acme", "web")
			assert.deepStrictEqual(stands(done).folders, [
				{ project: { id: "p1", title: "acme/web" }, path, fault: null },
			])
			assert.strictEqual(yield* arranging.folderOf("p1"), path)
			assert.deepStrictEqual(asked, [["clone", "--", WEB, path]])
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("keeps no folder for a clone that failed, and says why in a word", () =>
		Effect.gen(function* () {
			const { work } = yield* setUp()
			for (const [how, why] of [
				["denied", "no_access"],
				["fails", "clone_failed"],
			] as const) {
				const { run } = yield* cloning(how)
				const arranging = yield* makeArranging({ start: work, usual: {}, run })
				assert.deepStrictEqual(
					yield* arranging.arrange({ _tag: "Clone", project: "p1", repo: WEB }, "acme/web"),
					{ _tag: "Refused", why },
				)
				assert.isUndefined(yield* arranging.folderOf("p1"))
			}
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect(
		"is not cloned over a folder that is there: the right repository is kept, another is refused",
		() =>
			Effect.gen(function* () {
				const { root, work } = yield* setUp()
				const { run, asked } = yield* cloning("ok")
				const arranging = yield* makeArranging({ start: work, usual: {}, run })
				const path = join(root, "kira-code", "acme", "web")
				mkdirSync(dirname(path), { recursive: true })
				repoWithOrigin(path, "git@github.com:acme/web.git")
				assert.strictEqual(
					stands(yield* arranging.arrange({ _tag: "Clone", project: "p1", repo: WEB }, "acme/web"))
						.folders[0]?.path,
					path,
				)
				assert.deepStrictEqual(asked, [])
				rmSync(path, { recursive: true })
				repoWithOrigin(path, "https://github.com/acme/other")
				assert.deepStrictEqual(
					yield* arranging.arrange({ _tag: "Clone", project: "p2", repo: WEB }, "acme/web"),
					{ _tag: "Refused", why: "other_repo" },
				)
				assert.isUndefined(yield* arranging.folderOf("p2"))
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect(
		"that its person already has is kept only if its origin is the workspace's repository",
		() =>
			Effect.gen(function* () {
				const { work } = yield* setUp()
				const arranging = yield* makeArranging({ start: work, usual: {} })
				const have = (name: string, origin: string | null) => {
					repoWithOrigin(join(work, name), origin)
					return arranging.arrange(
						{ _tag: "Folder", project: "p1", path: join(work, name), repo: WEB },
						"acme/web",
					)
				}
				// the address however it is written: https, with .git, or over ssh
				for (const [name, origin] of [
					["a", "https://github.com/acme/web"],
					["b", "https://github.com/Acme/Web.git"],
					["c", "git@github.com:acme/web.git"],
				] as const) {
					assert.strictEqual((yield* have(name, origin))._tag, "Stands", origin)
				}
				// another repository's, or one with no origin at all, is not this workspace's
				for (const [name, origin] of [
					["d", "https://github.com/acme/api"],
					["e", null],
				] as const) {
					assert.deepStrictEqual(yield* have(name, origin), { _tag: "Refused", why: "other_repo" })
				}
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	// what a connector runs git on is a string the server sends: only a workspace's repository address
	it("takes no repository that is not a GitHub address: an option for git, or a name that leaves the clone folder", () => {
		const decoded = Schema.decodeUnknownOption(ArrangeChange)
		for (const repo of [
			"--upload-pack=touch /tmp/x",
			"https://github.com/acme/web.git",
			"https://github.com/acme/../x",
			"https://github.com/acme/web/..",
			"xxxxxxxxxxxxxxxxxxx../../x",
			"-c core.sshCommand=touch",
		]) {
			assert.isTrue(Option.isNone(decoded({ _tag: "Clone", project: "p1", repo })), repo)
			assert.isTrue(
				Option.isNone(decoded({ _tag: "Folder", project: "p1", path: "/x", repo })),
				repo,
			)
		}
		assert.isTrue(Option.isSome(decoded({ _tag: "Clone", project: "p1", repo: WEB })))
	})

	it.effect("never runs git for one that got past the wire: it is refused first", () =>
		Effect.gen(function* () {
			const { work } = yield* setUp()
			const { run, asked } = yield* cloning("ok")
			const arranging = yield* makeArranging({ start: work, usual: {}, run })
			for (const repo of [
				"--upload-pack=touch /tmp/x",
				"https://github.com/acme/../../x",
				"https://github.com/..",
			]) {
				assert.deepStrictEqual(
					yield* arranging.arrange({ _tag: "Clone", project: "p1", repo }, "x"),
					{ _tag: "Refused", why: "clone_failed" },
					repo,
				)
			}
			assert.deepStrictEqual(asked, [])
			assert.isUndefined(yield* arranging.folderOf("p1"))
		}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect(
		"asks git to clone with -- before the address, so no address is read as an option",
		() =>
			Effect.gen(function* () {
				const { root, work } = yield* setUp()
				const { run, asked } = yield* cloning("ok")
				const arranging = yield* makeArranging({ start: work, usual: {}, run })
				yield* arranging.arrange({ _tag: "Clone", project: "p1", repo: WEB }, "acme/web")
				assert.deepStrictEqual(asked, [
					["clone", "--", WEB, join(root, "kira-code", "acme", "web")],
				])
			}).pipe(Effect.provide(NodeServices.layer)),
	)
})
