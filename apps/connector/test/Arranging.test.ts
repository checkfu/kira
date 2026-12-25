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
	existsSync,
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
import { fileURLToPath } from "node:url"
import { vi } from "vitest"
import { isAgreed, keepAgreed } from "../src/Agreed.ts"
import { readAgents, writeAgents } from "../src/Agents.ts"
import { makeArranging } from "../src/Arranging.ts"
import { makeGit } from "../src/Machine.ts"
import type { Git } from "../src/Places.ts"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { foldersPath, folderOf } from "../src/Folders.ts"
import { saying, setUpWith } from "./fakeBridge.ts"

// How a machine is set up, over its own files and git itself.

/** A folder of two repositories and one that is none, with this machine's kept things beside it. */
const setUp = () =>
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
		const arranging = yield* makeArranging({ start: work })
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
					'{"setup_script":"x","other_script":"y"}',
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
	it.effect("never writes over a file it can't read", () =>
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
				assert.strictEqual(yield* arranging.folderOf("p1"), join(work, "web"))
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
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

describe("an agent with something set for it on this machine", () => {
	it.effect(
		"is tried with it, is taken out and put back with it, and kira is never told what it is",
		() =>
			Effect.gen(function* () {
				const { arranging } = yield* setUp()
				// one command for two accounts: which mode the agent is in is all that is set for the second
				const command = `bun ${fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))}`
				const plain = { id: "one", name: "One", command }
				const env = { FAKE_ACP_MODE: "refuse", MADE_UP_KEY: "made-up-value" }
				const kept = [plain, { id: "two", name: "Two", command, env }]
				yield* writeAgents(kept)
				const read = arranging.arrange(null, null)
				const shown = stands(yield* read).agents
				assert.deepStrictEqual(shown, [
					plain,
					{ id: "two", name: "Two", command, variables: ["FAKE_ACP_MODE", "MADE_UP_KEY"] },
				])
				assert.notInclude(JSON.stringify(yield* read), "made-up-value")

				yield* arranging.arrange({ _tag: "Agents", agents: [plain] }, null)
				assert.deepStrictEqual(yield* readAgents, [plain])
				yield* arranging.arrange({ _tag: "Agents", agents: shown }, null)
				assert.deepStrictEqual(yield* readAgents, kept)

				// a command of kira's own, under that agent's name, has none of it
				const prints = `printenv MADE_UP_KEY >&2; exit 1`
				for (const asked of [
					{ _tag: "TestAgent", command: prints, agent: "two" },
					{ _tag: "TestAgent", command: prints },
				] as const) {
					assert.notInclude(JSON.stringify(yield* arranging.arrange(asked, null)), "made-up-value")
				}
				// and its own command that says it again is not passed on
				yield* writeAgents([{ id: "says", name: "Says", command: prints, env }])
				const said = yield* arranging.arrange(
					{ _tag: "TestAgent", command: prints, agent: "says" },
					null,
				)
				assert.notInclude(JSON.stringify(said), "made-up-value")
				assert.include(JSON.stringify(said), "[hidden]")
			}).pipe(Effect.provide(NodeServices.layer)),
		60_000,
	)
})

describe("a project's folder on this machine", () => {
	it.effect("is cloned into ~/kira-code/<owner>/<repo> and kept as the project's folder", () =>
		Effect.gen(function* () {
			const { root, work } = yield* setUp()
			const { run, asked } = yield* cloning("ok")
			const arranging = yield* makeArranging({ start: work, run })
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
				const arranging = yield* makeArranging({ start: work, run })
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
				const arranging = yield* makeArranging({ start: work, run })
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
		"that its person already has is kept only if its origin is the project's repository",
		() =>
			Effect.gen(function* () {
				const { work } = yield* setUp()
				const arranging = yield* makeArranging({ start: work })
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
				// another repository's, or one with no origin at all, is not this project's
				for (const [name, origin] of [
					["d", "https://github.com/acme/api"],
					["e", null],
				] as const) {
					assert.deepStrictEqual(yield* have(name, origin), { _tag: "Refused", why: "other_repo" })
				}
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	// what a connector runs git on is a string the server sends: only a project's repository address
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

	it.effect(
		"lists the folder of each bot that worked here, and deletes the one its person says",
		() =>
			Effect.gen(function* () {
				const { arranging, root } = yield* setUp()
				assert.deepStrictEqual(stands(yield* arranging.arrange(null, null)).botFolders, [])
				const [max, scout] = [`agent_${"a".repeat(32)}`, `agent_${"b".repeat(32)}`]
				const at = join(root, "config", "bots")
				const kept = join(root, "work", "letters")
				for (const name of [max, scout, "notes"]) {
					mkdirSync(join(at, name, "src"), { recursive: true })
					writeFileSync(join(at, name, "src", "made.txt"), "made")
				}
				// what the bot pointed to is not its folder's
				symlinkSync(kept, join(at, max, "letters"))
				const listed = stands(yield* arranging.arrange(null, null)).botFolders
				assert.deepStrictEqual(listed, [
					{ bot: max, path: join(at, max) },
					{ bot: scout, path: join(at, scout) },
				])
				const gone = { _tag: "DeleteBotFolder", bot: max } as const
				// said again after a lost answer, it is as gone
				for (const change of [gone, gone]) {
					assert.deepStrictEqual(stands(yield* arranging.arrange(change, null)).botFolders, [
						{ bot: scout, path: join(at, scout) },
					])
				}
				assert.isFalse(existsSync(join(at, max)))
				assert.isTrue(existsSync(join(at, "notes", "src", "made.txt")))
				assert.isTrue(existsSync(join(kept, "diary.txt")))
				const decoded = Schema.decodeUnknownOption(ArrangeChange)
				for (const bot of ["..", "notes", `${max}/..`, ""]) {
					assert.isTrue(Option.isNone(decoded({ _tag: "DeleteBotFolder", bot })), bot)
				}
			}).pipe(Effect.provide(NodeServices.layer)),
	)

	it.effect("never runs git for one that got past the wire: it is refused first", () =>
		Effect.gen(function* () {
			const { work } = yield* setUp()
			const { run, asked } = yield* cloning("ok")
			const arranging = yield* makeArranging({ start: work, run })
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
				const arranging = yield* makeArranging({ start: work, run })
				yield* arranging.arrange({ _tag: "Clone", project: "p1", repo: WEB }, "acme/web")
				assert.deepStrictEqual(asked, [
					["clone", "--", WEB, join(root, "kira-code", "acme", "web")],
				])
			}).pipe(Effect.provide(NodeServices.layer)),
	)
})

describe("The branches a session can start from", () => {
	const REPO = "https://github.com/acme/web"
	const NAMED = ["-c", "user.name=fixture", "-c", "user.email=fixture@example.com"]
	const git = (cwd: string, ...args: Array<string>) =>
		execFileSync("git", ["-C", cwd, ...NAMED, ...args], { encoding: "utf8", stdio: "pipe" }).trim()
	/** A commit on a branch of its own, made at a time. */
	const commit = (cwd: string, branch: string, at: number) => {
		const date = `${at} +0000`
		git(cwd, "checkout", "-q", "-B", branch)
		execFileSync("git", ["-C", cwd, ...NAMED, "commit", "-q", "--allow-empty", "-m", branch], {
			env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
		})
	}
	/** A person's clone of a repository whose address is the project's, answered by a folder here. */
	const cloned = Effect.gen(function* () {
		const { root, work } = yield* setUp()
		const origin = join(root, "origin")
		execFileSync("git", ["init", "-q", "-b", "main", origin])
		commit(origin, "main", 1_700_000_000)
		commit(origin, "release/2.1", 1_700_000_300)
		commit(origin, "gone-soon", 1_700_000_100)
		const web = join(work, "web")
		git(web, "remote", "add", "origin", REPO)
		// the address is the project's, and only a fetch is sent to the folder that stands for it
		const nearby = ["-c", `url.${origin}.insteadOf=${REPO}`]
		git(web, ...nearby, "fetch", "-q", "origin")
		const real = makeGit(yield* ChildProcessSpawner)
		const run: Git = (cwd, args, env) =>
			real(cwd, args[0] === "fetch" ? [...nearby, ...args] : args, env)
		const arranging = yield* makeArranging({ start: work, run })
		yield* arranging.arrange({ _tag: "Folder", project: "p1", path: web }, "web")
		return { arranging, origin, web }
	})

	it.effect(
		"are origin's as they stand now and the person's own, last committed to first",
		() =>
			Effect.gen(function* () {
				const { arranging, origin, web } = yield* cloned
				commit(origin, "new-work", 1_700_000_400)
				git(origin, "branch", "-D", "gone-soon")
				commit(web, "mine", 1_700_000_200)
				// a session's own branch, only here, is no place to start another
				commit(web, "kira/code_1", 1_700_000_500)
				const before = [git(web, "rev-parse", "FETCH_HEAD"), git(web, "branch", "-r")]
				assert.deepStrictEqual(yield* arranging.branches("p1", REPO), {
					_tag: "Listed",
					branches: [
						{ name: "new-work", at: 1_700_000_400, here: false },
						{ name: "release/2.1", at: 1_700_000_300, here: false },
						{ name: "mine", at: 1_700_000_200, here: true },
						{ name: "main", at: 1_700_000_000, here: false },
					],
					fresh: true,
				})
				// what the person's git knew of origin is as it was
				assert.deepStrictEqual(
					[git(web, "rev-parse", "FETCH_HEAD"), git(web, "branch", "-r")],
					before,
				)
			}).pipe(Effect.provide(NodeServices.layer)),
		60_000,
	)

	it.effect(
		"are as last heard, and said to be, when origin does not answer",
		() =>
			Effect.gen(function* () {
				const { arranging, origin } = yield* cloned
				rmSync(origin, { recursive: true })
				const told = yield* arranging.branches("p1", REPO)
				assert.deepStrictEqual(
					told._tag === "Listed" && [told.fresh, told.branches.map(({ name }) => name)],
					[false, ["release/2.1", "gone-soon", "main"]],
				)
			}).pipe(Effect.provide(NodeServices.layer)),
		60_000,
	)

	it.effect(
		"names the files git tracks in the project's folder, and none of another repository's",
		() =>
			Effect.gen(function* () {
				const { arranging, web } = yield* cloned
				mkdirSync(join(web, "app"))
				writeFileSync(join(web, "app/login.ts"), "")
				writeFileSync(join(web, "app/login-draft.ts"), "")
				git(web, "add", "app/login.ts")
				assert.deepStrictEqual(yield* arranging.names("p1", REPO, "LOGIN"), ["app/login.ts"])
				assert.deepStrictEqual(yield* arranging.names("p2", REPO, "login"), [])
				assert.deepStrictEqual(
					yield* arranging.names("p1", "https://github.com/acme/other", "login"),
					[],
				)
			}).pipe(Effect.provide(NodeServices.layer)),
		60_000,
	)

	it.effect(
		"are none where the project has no folder, or the folder is another project's",
		() =>
			Effect.gen(function* () {
				const { arranging } = yield* cloned
				const none = { _tag: "NoFolder" }
				assert.deepStrictEqual(yield* arranging.branches("p2", REPO), none)
				assert.deepStrictEqual(
					yield* arranging.branches("p1", "https://github.com/acme/other"),
					none,
				)
			}).pipe(Effect.provide(NodeServices.layer)),
		60_000,
	)

	it.effect(
		"are beside the conversations its owner had there with an agent that can say them",
		() =>
			Effect.gen(function* () {
				const { arranging, web } = yield* cloned
				const fake = fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))
				const agent = (id: string, mode: string) => ({
					id,
					name: id,
					command: `FAKE_ACP_MODE=${mode} bun ${fake}`,
				})
				yield* writeAgents([agent("lists", "load-history"), agent("loads", "load")])
				assert.deepStrictEqual(yield* arranging.conversations("p1", REPO, "lists"), {
					_tag: "Listed",
					folder: web,
					// last spoken in first, and none of another folder
					conversations: [
						{ id: "two", title: null, at: 1_797_847_200_000 },
						{ id: "one", title: "Fix the login", at: 1_797_760_800_000 },
					],
				})
				assert.deepStrictEqual(yield* arranging.conversations("p1", REPO, "loads"), {
					_tag: "CantList",
				})
				assert.strictEqual((yield* arranging.conversations("p1", REPO, "nosuch"))._tag, "Failed")
				assert.deepStrictEqual(yield* arranging.conversations("p2", REPO, "lists"), {
					_tag: "NoFolder",
				})
			}).pipe(Effect.provide(NodeServices.layer)),
		60_000,
	)
})
