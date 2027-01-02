import { NodeServices } from "@effect/platform-node"
import { describe, expect, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { makeLanding, NOT_THERE, runHere, saidBy } from "../src/Landing.ts"
import type { Ran, Run } from "../src/Landing.ts"
import type { ReviewOutcome } from "@kira/wire/Machine"
import { makePlaces, worktreesPath } from "../src/Places.ts"
import { makeSessionPlaces } from "../src/SessionPlaces.ts"
import { here } from "./machine.ts"
import { saying, setUpWith } from "./fakeBridge.ts"

// git itself, against a bare repository beside it as the remote; only `gh`, which would reach the
// code host, is a stand-in that keeps what it was asked.

const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	}).trim()

const DONE: Ran = { code: 0, out: "", err: "" }
const URL = "https://github.com/acme/web/pull/7"
const HEAD = "b".repeat(40)
/** A program that ran out of time. */
const UNSEEN: Ran = { code: -1, out: "", err: "" }
/** Where a pull request's branch is, as `gh` says it. */
const headIn = (owner: string, name: string) => ({
	headRepository: { name },
	headRepositoryOwner: { login: owner },
})
const HERE = headIn("acme", "web")
/** From a branch of the same name in a stranger's fork. */
const STRANGERS = headIn("someone", "web")
const listed = (...pulls: ReadonlyArray<Schema.JsonObject>): Ran => ({
	...DONE,
	out: JSON.stringify(pulls),
})
const seenAs = (told: Readonly<Record<string, Schema.Json>>): Ran => ({
	...DONE,
	out: JSON.stringify({ headRefName: "kira/code_a", ...HERE, ...told }),
})

/** A session's worktree in a repository whose `origin` is a bare one, and a `gh` that answers as told. */
const scratch = (
	/** `after`: the pull requests listed once one was to be made; `state`: how it stands once it was to be merged */
	answers: Partial<
		Record<"auth" | "repo" | "list" | "create" | "after" | "view" | "merge" | "state", Ran>
	> = {},
	/** the session starts from pull request 7, whose branch is `fix/login` (or `main`), from a fork or not */
	pull?: { readonly fork: boolean; readonly branch?: string },
	/** the connection is lost after a push arrived: git fails, and the branch is there */
	lost?: "arrives",
) =>
	Effect.gen(function* () {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-landing-")))
		vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
		const remote = join(root, "remote.git")
		const repo = join(root, "repo")
		mkdirSync(remote)
		mkdirSync(repo)
		sh(remote, "init", "-q", "--bare", "-b", "main")
		sh(repo, "init", "-q", "-b", "main")
		writeFileSync(join(repo, "a.txt"), "one\n")
		sh(repo, "add", ".")
		sh(repo, "commit", "-q", "-m", "first")
		sh(repo, "remote", "add", "origin", remote)
		sh(repo, "push", "-q", "-u", "origin", "main")
		const places = makePlaces(here)
		const named = pull?.branch ?? "fix/login"
		if (pull !== undefined) {
			// the host keeps the pull request's head under its own name, and the branch it is from
			sh(repo, "checkout", "-q", "-b", "theirs")
			writeFileSync(join(repo, "theirs.txt"), "theirs\n")
			sh(repo, "add", ".")
			sh(repo, "commit", "-q", "-m", "theirs")
			const theirs = sh(repo, "rev-parse", "HEAD")
			sh(repo, "push", "-q", "origin", `${theirs}:refs/pull/7/head`)
			if (named !== "main") {
				sh(repo, "push", "-q", "origin", `${theirs}:refs/heads/${named}`)
			}
			sh(repo, "checkout", "-q", "main")
			sh(repo, "branch", "-q", "-D", "theirs")
		}
		const { cwd } = yield* places.house(
			"code_a",
			repo,
			pull === undefined
				? undefined
				: {
						base: { kind: "pull", number: 7, branch: named, fork: pull.fork },
						baseBranch: null,
					},
		)
		const asked: Array<ReadonlyArray<string>> = []
		const landing = makeLanding(makeSessionPlaces(here), (program, at, args) =>
			program === "git"
				? Effect.map(Effect.provide(runHere(program, at, args), NodeServices.layer), (ran) =>
						lost !== undefined && args[0] === "push" ? { ...ran, code: 1 } : ran,
					)
				: Effect.sync(() => {
						asked.push(args)
						const [first, second] = args
						if (first === "repo") {
							return answers.repo ?? { ...DONE, out: "acme/web\n" }
						}
						const of = first === "auth" ? "auth" : second
						return of === "auth"
							? (answers.auth ?? DONE)
							: of === "list"
								? ((asked.some((each) => each[1] === "create") ? answers.after : answers.list) ?? {
										...DONE,
										out: "[]\n",
									})
								: of === "create"
									? (answers.create ?? { ...DONE, out: `${URL}\n` })
									: of === "view"
										? args.some((arg) => arg.startsWith("state"))
											? (answers.state ?? { ...DONE, out: "OPEN\n" })
											: (answers.view ?? seenAs({}))
										: (answers.merge ?? DONE)
					}),
		)
		const commit = (name: string, words: string) => {
			writeFileSync(join(cwd, name), `${name}\n`)
			sh(cwd, "add", ".")
			sh(cwd, "commit", "-q", "-m", words)
		}
		/** The branches the remote has, each with its commit. */
		const there = () => sh(remote, "for-each-ref", "--format=%(refname:short)", "refs/heads")
		return { asked, commit, cwd, landing, places, remote, repo, there }
	})

describe("local commits", () => {
	it.effect(
		"commits only selected paths with hooks, preserves unrelated staging and recovers a lost reply",
		() =>
			Effect.gen(function* () {
				const { cwd, repo, places, landing, there, commit } = yield* scratch()
				sh(repo, "config", "user.name", "fixture")
				sh(repo, "config", "user.email", "fixture@example.com")
				commit("delete", "before")
				sh(cwd, "rm", "delete")
				writeFileSync(join(cwd, "a.txt"), "mine")
				writeFileSync(join(cwd, "other"), "staged")
				sh(cwd, "add", "other")
				writeFileSync(join(cwd, "other"), "working")
				writeFileSync(join(cwd, "new"), "new")
				yield* places.settle("code_a")
				const review = yield* landing.review("code_a")
				if (review._tag !== "Reviewed") {
					throw new Error("no review")
				}
				const request = {
					snapshot: review.snapshot,
					paths: ["a.txt", "delete", "new"],
					message: "only selected",
				}
				const before = sh(cwd, "rev-parse", "HEAD")
				expect(yield* landing.commit("code_a", { ...request, paths: ["other"] })).toMatchObject({
					_tag: "Rejected",
				})
				const hook = join(repo, ".git", "hooks", "pre-commit")
				writeFileSync(hook, "#!/bin/sh\necho denied >&2; exit 1\n", { mode: 0o755 })
				expect(yield* landing.commit("code_a", request)).toMatchObject({
					_tag: "Rejected",
					reason: expect.stringContaining("denied"),
				})
				expect(sh(cwd, "rev-parse", "HEAD")).toBe(before)
				writeFileSync(hook, "#!/bin/sh\ngit add other\n")
				expect(yield* landing.commit("code_a", request)).toMatchObject({ _tag: "Rejected" })
				writeFileSync(hook, "#!/bin/sh\necho edited > a.txt\n")
				expect(yield* landing.commit("code_a", request)).toMatchObject({ _tag: "Rejected" })
				expect(sh(cwd, "rev-parse", "HEAD")).toBe(before)
				writeFileSync(join(cwd, "a.txt"), "mine")
				writeFileSync(hook, "#!/bin/sh\nexit 0\n")
				const blocked = { ...request, message: "blocked ref" }
				const lock = join(repo, ".git", sh(cwd, "symbolic-ref", "HEAD") + ".lock")
				writeFileSync(lock, "", { flag: "wx" })
				expect(yield* landing.commit("code_a", blocked)).toMatchObject({
					_tag: "Rejected",
					reason: expect.stringContaining("Check the local branch"),
				})
				unlinkSync(lock)
				expect(yield* landing.commit("code_a", blocked)).toMatchObject({
					_tag: "Rejected",
					reason: expect.stringContaining("Check the local branch"),
				})
				expect(sh(cwd, "rev-parse", "HEAD")).toBe(before)
				const answer = yield* landing.commit("code_a", request)
				expect(answer).toEqual({ _tag: "Committed", head: sh(cwd, "rev-parse", "HEAD") })
				expect(yield* landing.commit("code_a", request)).toEqual(answer)
				expect(sh(cwd, "rev-parse", "HEAD^")).toBe(before)
				expect(sh(cwd, "diff", "--name-only", "HEAD^", "HEAD")).toBe("a.txt\ndelete\nnew")
				expect(sh(cwd, "show", ":other")).toBe("staged")
				expect(sh(cwd, "status", "--porcelain")).toBe("AM other")
				expect(there()).toBe("main")
			}),
		90_000,
	)
})

describe("pushing a session's branch and opening its pull request", () => {
	it.effect(
		"reviews committed files separately from their pending reversals without updating Git",
		() =>
			Effect.gen(function* () {
				const { landing, cwd, remote, there } = yield* scratch()
				writeFileSync(join(cwd, "a.txt"), "committed\n")
				sh(cwd, "commit", "-am", "outgoing")
				writeFileSync(join(cwd, "a.txt"), "one\n")
				expect(sh(cwd, "diff", "main")).toBe("")
				writeFileSync(join(cwd, "new.txt"), "pending\n")
				writeFileSync(join(cwd, ".env"), "SECRET=yes")
				const before = sh(cwd, "write-tree")
				const answer = yield* landing.review("code_a")
				if (answer._tag !== "Reviewed") {
					throw new Error(JSON.stringify(answer))
				}
				expect(answer.files.map(({ side, path }) => [side, path])).toEqual([
					["Committed", "a.txt"],
					["Unstaged", "a.txt"],
					["Untracked", ".env"],
					["Untracked", "new.txt"],
				])
				expect(answer.files[0]?.patch).toContain("+committed")
				expect(answer.files[1]?.patch).toContain("-committed")
				expect(JSON.stringify(answer)).not.toContain("SECRET=yes")
				expect(answer.remote).toBe(sh(remote, "rev-parse", "main"))
				expect(sh(cwd, "write-tree")).toBe(before)
				sh(cwd, "add", "a.txt")
				expect(yield* landing.push("code_a", null, answer.snapshot)).toMatchObject({
					_tag: "Refused",
				})
				expect(there()).toBe("main")
				const next = yield* landing.review("code_a")
				if (next._tag !== "Reviewed") {
					throw new Error(JSON.stringify(next))
				}
				expect(next.files[1]?.side).toBe("Staged")
				expect(yield* landing.push("code_a", null, next.snapshot)).toMatchObject({ _tag: "Opened" })
			}),
		60_000,
	)

	it.effect(
		"compares against the pull branch and refuses its old review after it moves",
		() =>
			Effect.gen(function* () {
				const { landing, cwd, repo, remote, commit } = yield* scratch({}, { fork: false })
				commit("change.txt", "next")
				writeFileSync(join(cwd, "asset"), new Uint8Array([0, 1, 2]))
				const first = yield* landing.review("code_a")
				if (first._tag !== "Reviewed") {
					throw new Error(JSON.stringify(first))
				}
				expect(first.target).toBe("fix/login")
				expect(first.files[1]?.omitted).toBe("Binary file")
				sh(remote, "update-ref", "refs/heads/fix/login", sh(repo, "rev-parse", "main"))
				expect(yield* landing.pushTo("code_a", 7, "fix/login", first.snapshot)).toMatchObject({
					_tag: "Refused",
				})
				sh(repo, "worktree", "move", cwd, cwd + "-moved")
				expect(yield* landing.review("code_a")).toMatchObject({ why: "no_worktree" })
			}),
		60_000,
	)

	it.effect("pushes its own branch alone, and opens one that names its issue", () =>
		Effect.gen(function* () {
			const { asked, commit, cwd, landing, remote, there } = yield* scratch()
			commit("b.txt", "Fix the login\n\nIt looped.")
			writeFileSync(join(cwd, "left.txt"), "not committed\n")
			expect(yield* landing.push("code_a", "KIR-12")).toEqual({ _tag: "Opened", url: URL, left: 1 })
			expect(there()).toBe("kira/code_a\nmain")
			expect(sh(remote, "rev-parse", "kira/code_a")).toBe(sh(cwd, "rev-parse", "HEAD"))
			expect(asked.at(-1)).toEqual([
				"pr",
				"create",
				"--head",
				"kira/code_a",
				"--title",
				"Fix the login",
				"--body",
				"It looped.\n\nFixes KIR-12",
			])
		}),
	)

	it.effect("opens one in its person's own words, a draft where they said so", () =>
		Effect.gen(function* () {
			const { asked, commit, landing } = yield* scratch()
			commit("b.txt", "Fix the login")
			yield* landing.push("code_a", "KIR-12", undefined, {
				title: "Stop the login loop",
				body: "It looped.\n",
				draft: true,
			})
			expect(asked.at(-1)?.slice(4)).toEqual([
				"--draft",
				"--title",
				"Stop the login loop",
				"--body",
				"It looped.\n\nFixes KIR-12",
			])
			yield* landing.push("code_a", "KIR-12", undefined, { body: "Fixes KIR-12, for now." })
			expect(asked.at(-1)?.slice(4)).toEqual([
				"--title",
				"Fix the login",
				"--body",
				"Fixes KIR-12, for now.",
			])
		}),
	)

	it.effect("answers with the one that is open already", () =>
		Effect.gen(function* () {
			const { asked, commit, landing } = yield* scratch({
				list: listed({ url: URL, body: "", ...HERE }),
			})
			commit("b.txt", "Fix the login")
			expect(yield* landing.push("code_a", null)).toEqual({ _tag: "Opened", url: URL, left: 0 })
			expect(asked.some((args) => args[1] === "create")).toBe(false)
		}),
	)

	it.effect("finds the one that was opened though gh never said so, and opens no second", () =>
		Effect.gen(function* () {
			for (const create of [UNSEEN, { ...DONE, code: 1, err: "connection reset" }]) {
				const { asked, commit, landing } = yield* scratch({
					create,
					after: listed({ url: URL, body: "", ...HERE }),
				})
				commit("b.txt", "Fix the login")
				expect(yield* landing.push("code_a", null)).toEqual({ _tag: "Opened", url: URL, left: 0 })
				expect(asked.filter((args) => args[1] === "create")).toHaveLength(1)
			}
		}),
	)

	it.effect("says it is not known where neither gh nor the code host could say", () =>
		Effect.gen(function* () {
			const lost = yield* scratch({ create: UNSEEN, after: UNSEEN })
			lost.commit("b.txt", "Fix the login")
			expect(yield* lost.landing.push("code_a", null)).toMatchObject({ why: "not_known" })
			const none = yield* scratch({ create: { ...DONE, code: 1, err: "no such scope" } })
			none.commit("b.txt", "Fix the login")
			expect(yield* none.landing.push("code_a", null)).toMatchObject({
				why: "pull_failed",
				said: "no such scope",
			})
		}),
	)

	it.effect("goes on from a push that arrived though git said it failed", () =>
		Effect.gen(function* () {
			const { commit, landing, cwd, remote } = yield* scratch({}, undefined, "arrives")
			commit("b.txt", "Fix the login")
			expect(yield* landing.push("code_a", null)).toEqual({ _tag: "Opened", url: URL, left: 0 })
			expect(sh(remote, "rev-parse", "kira/code_a")).toBe(sh(cwd, "rev-parse", "HEAD"))
		}),
	)

	it.effect("opens its own beside a stranger's from a branch of the same name", () =>
		Effect.gen(function* () {
			const theirs = "https://github.com/acme/web/pull/6"
			const { asked, commit, landing } = yield* scratch({
				list: listed({ url: theirs, body: "", ...STRANGERS }),
			})
			commit("b.txt", "Fix the login")
			expect(yield* landing.push("code_a", null)).toEqual({ _tag: "Opened", url: URL, left: 0 })
			expect(asked.some((args) => args[1] === "create")).toBe(true)
		}),
	)

	it.effect("answers with the one from its person's own fork, which it pushes to", () =>
		Effect.gen(function* () {
			const { asked, commit, landing } = yield* scratch({
				repo: { ...DONE, out: "ada/web\n" },
				list: listed({ url: URL, body: "", ...headIn("Ada", "web") }),
			})
			commit("b.txt", "Fix the login")
			expect(yield* landing.push("code_a", null)).toMatchObject({ url: URL })
			expect(asked.some((args) => args[1] === "create")).toBe(false)
		}),
	)

	it.effect("never forces: a remote branch that went another way is left as it is", () =>
		Effect.gen(function* () {
			const { commit, landing, remote, repo } = yield* scratch()
			commit("b.txt", "Mine")
			sh(repo, "checkout", "-q", "-b", "theirs")
			writeFileSync(join(repo, "c.txt"), "theirs\n")
			sh(repo, "add", ".")
			sh(repo, "commit", "-q", "-m", "Theirs")
			sh(repo, "push", "-q", "origin", "theirs:kira/code_a")
			const before = sh(remote, "rev-parse", "kira/code_a")
			const answer = yield* landing.push("code_a", null)
			expect(answer).toMatchObject({ _tag: "Refused", why: "push_failed" })
			expect(sh(remote, "rev-parse", "kira/code_a")).toBe(before)
		}),
	)

	it.effect("never pushes the default branch, though it is the session's own", () =>
		Effect.gen(function* () {
			const { commit, landing, remote, there } = yield* scratch()
			commit("b.txt", "Mine")
			sh(remote, "branch", "kira/code_a", "main")
			sh(remote, "symbolic-ref", "HEAD", "refs/heads/kira/code_a")
			const before = sh(remote, "rev-parse", "kira/code_a")
			expect(yield* landing.push("code_a", null)).toMatchObject({ why: "default_branch" })
			expect(sh(remote, "rev-parse", "kira/code_a")).toBe(before)
			expect(there()).toBe("kira/code_a\nmain")
		}),
	)

	it.effect("pushes nothing with nothing committed, no remote, or no gh to open it with", () =>
		Effect.gen(function* () {
			const bare = yield* scratch()
			writeFileSync(join(bare.cwd, "b.txt"), "not committed\n")
			expect(yield* bare.landing.push("code_a", null)).toMatchObject({ why: "nothing_committed" })
			expect(yield* bare.landing.push("code_b", null)).toMatchObject({ why: "no_worktree" })
			for (const [code, why] of [
				[NOT_THERE, "no_gh"],
				[1, "signed_out"],
			] as const) {
				const { commit, landing, repo, there } = yield* scratch({ auth: { ...DONE, code } })
				commit("b.txt", "Mine")
				expect(yield* landing.push("code_a", null)).toMatchObject({ why })
				expect(there()).toBe("main")
				sh(repo, "remote", "remove", "origin")
				expect(yield* landing.push("code_a", null)).toMatchObject({ why: "no_remote" })
			}
		}),
	)

	it.effect("pushes nothing of one that is archived: it is restored first", () =>
		Effect.gen(function* () {
			const { commit, landing, places, there } = yield* scratch()
			commit("b.txt", "Mine")
			yield* places.settle("code_a")
			yield* places.putAway("code_a")
			expect(yield* landing.push("code_a", null)).toMatchObject({ why: "no_worktree" })
			expect(there()).toBe("main")
		}),
	)

	it("passes on what was said without any sign-in in it", () => {
		expect(
			saidBy({ out: "", err: "fatal: https://me:secret@github.com/a/b.git: ghp_abc123 no\n" }),
		).toBe("fatal: https://github.com/a/b.git: … no")
	})
})

describe("pushing a session's work to the pull request it started from", () => {
	it.effect("pushes its commits onto that pull request's own branch, never a new one", () =>
		Effect.gen(function* () {
			const { asked, commit, cwd, landing, remote, there } = yield* scratch({}, { fork: false })
			commit("b.txt", "Fix the login")
			expect(yield* landing.pushTo("code_a", 7, "fix/login")).toEqual({ _tag: "Pushed", left: 0 })
			expect(sh(remote, "rev-parse", "fix/login")).toBe(sh(cwd, "rev-parse", "HEAD"))
			expect(there()).toBe("fix/login\nmain")
			// no pull request is opened or listed: it is the one already there
			expect(asked).toEqual([])
		}),
	)

	it.effect("refuses a pull request from a fork, whatever kira says, and pushes nothing", () =>
		Effect.gen(function* () {
			const { commit, landing, there } = yield* scratch({}, { fork: true })
			commit("b.txt", "Fix the login")
			expect(yield* landing.pushTo("code_a", 7, "fix/login")).toMatchObject({
				_tag: "Refused",
				why: "not_its_pull",
			})
			expect(there()).toBe("fix/login\nmain")
		}),
	)

	it.effect(
		"refuses a branch or a number that is not the one it started from, and a name git would read as an option",
		() =>
			Effect.gen(function* () {
				const { commit, landing, there } = yield* scratch({}, { fork: false })
				commit("b.txt", "Fix the login")
				for (const [number, branch] of [
					[7, "main"],
					[7, "other"],
					[8, "fix/login"],
					[7, "--force"],
					[7, "fix/login --force"],
					[7, "fix/../main"],
				] as const) {
					expect(yield* landing.pushTo("code_a", number, branch)).toMatchObject({
						_tag: "Refused",
						why: "not_its_pull",
					})
				}
				expect(there()).toBe("fix/login\nmain")
			}),
	)

	it.effect("refuses a session that did not start from a pull request", () =>
		Effect.gen(function* () {
			const { commit, landing, there } = yield* scratch()
			commit("b.txt", "Fix the login")
			expect(yield* landing.pushTo("code_a", 7, "main")).toMatchObject({
				_tag: "Refused",
				why: "not_its_pull",
			})
			expect(there()).toBe("main")
		}),
	)

	it.effect("never pushes the default branch, even when the pull request is from it", () =>
		Effect.gen(function* () {
			const { commit, landing, remote } = yield* scratch({}, { fork: false, branch: "main" })
			commit("b.txt", "Fix the login")
			const before = sh(remote, "rev-parse", "main")
			expect(yield* landing.pushTo("code_a", 7, "main")).toMatchObject({
				_tag: "Refused",
				why: "default_branch",
			})
			expect(sh(remote, "rev-parse", "main")).toBe(before)
		}),
	)

	it.effect("never forces: a pull request's branch that moved on is left as it is", () =>
		Effect.gen(function* () {
			const { commit, landing, repo, remote } = yield* scratch({}, { fork: false })
			commit("b.txt", "Mine")
			// someone else pushed to the branch since it started
			sh(repo, "checkout", "-q", "-b", "moved", "origin/main")
			writeFileSync(join(repo, "moved.txt"), "moved\n")
			sh(repo, "add", ".")
			sh(repo, "commit", "-q", "-m", "moved")
			sh(repo, "push", "-q", "-f", "origin", "moved:fix/login")
			const there = sh(remote, "rev-parse", "fix/login")
			expect(yield* landing.pushTo("code_a", 7, "fix/login")).toMatchObject({
				_tag: "Refused",
				why: "push_failed",
			})
			expect(sh(remote, "rev-parse", "fix/login")).toBe(there)
		}),
	)

	it.effect("pushes nothing with nothing committed on it", () =>
		Effect.gen(function* () {
			const { landing, there } = yield* scratch({}, { fork: false })
			expect(yield* landing.pushTo("code_a", 7, "fix/login")).toMatchObject({
				_tag: "Refused",
				why: "nothing_committed",
			})
			expect(there()).toBe("fix/login\nmain")
		}),
	)
})

describe("merging a session's pull request", () => {
	const PULL = { repo: "acme/web", number: 7, method: "squash", head: HEAD } as const

	it.effect("at the commit its owner was shown, by the host's own rules", () =>
		Effect.gen(function* () {
			const { asked, landing } = yield* scratch()
			expect(yield* landing.merge("code_a", PULL)).toEqual({ _tag: "Taken" })
			expect(asked.at(-1)).toEqual([
				"pr",
				"merge",
				"7",
				"--repo",
				"acme/web",
				"--squash",
				"--match-head-commit",
				HEAD,
			])
		}),
	)

	it.effect("leaves it to the host once its checks pass, and never where that merges at once", () =>
		Effect.gen(function* () {
			const held = yield* scratch({ view: seenAs({ mergeStateStatus: "BLOCKED" }) })
			expect(yield* held.landing.merge("code_a", { ...PULL, later: true })).toEqual({
				_tag: "Taken",
			})
			expect(held.asked.at(-1)).toEqual([
				"pr",
				"merge",
				"7",
				"--repo",
				"acme/web",
				"--squash",
				"--auto",
				"--match-head-commit",
				HEAD,
			])
			const free = yield* scratch({ view: seenAs({ mergeStateStatus: "UNSTABLE" }) })
			expect(yield* free.landing.merge("code_a", { ...PULL, later: true })).toMatchObject({
				why: "not_waited",
			})
			expect(free.asked.some((args) => args[1] === "merge")).toBe(false)
			// gh never said, and the host says it waits: that is what was asked, unless it was to merge now
			const waits = { merge: UNSEEN, state: { ...DONE, out: "WAITS\n" } }
			const lost = yield* scratch(waits)
			expect(yield* lost.landing.merge("code_a", { ...PULL, later: true })).toEqual({
				_tag: "Taken",
			})
			const now = yield* scratch(waits)
			expect(yield* now.landing.merge("code_a", PULL)).toMatchObject({ why: "merge_failed" })
		}),
	)

	it.effect("merges no pull request that is not from the session's own branch", () =>
		Effect.gen(function* () {
			const { asked, landing } = yield* scratch({ view: seenAs({ headRefName: "release" }) })
			expect(yield* landing.merge("code_a", PULL)).toMatchObject({ why: "not_its_pull" })
			expect(asked.some((args) => args[1] === "merge")).toBe(false)
		}),
	)

	it.effect("merges none from a stranger's fork, or in another repository", () =>
		Effect.gen(function* () {
			for (const told of [STRANGERS, headIn("acme", "docs"), { headRepository: null }]) {
				const { asked, landing } = yield* scratch({ view: seenAs(told) })
				expect(yield* landing.merge("code_a", PULL)).toMatchObject({ why: "not_its_pull" })
				expect(asked.some((args) => args[1] === "merge")).toBe(false)
			}
		}),
	)

	it.effect("says what gh said when the host refuses it", () =>
		Effect.gen(function* () {
			const { landing } = yield* scratch({
				merge: {
					code: 1,
					out: "",
					err: "Head branch was modified. Review and try the merge again.\n",
				},
			})
			expect(yield* landing.merge("code_a", PULL)).toEqual({
				_tag: "Refused",
				why: "merge_failed",
				said: "Head branch was modified. Review and try the merge again.",
			})
		}),
	)

	it.effect("asks how it stands where gh never said, and says so where that can't be told", () =>
		Effect.gen(function* () {
			const { asked, landing } = yield* scratch({
				merge: UNSEEN,
				state: { ...DONE, out: "MERGED\n" },
			})
			expect(yield* landing.merge("code_a", PULL)).toEqual({ _tag: "Taken" })
			expect(asked.filter((args) => args[1] === "merge")).toHaveLength(1)
			const lost = yield* scratch({ merge: UNSEEN, state: UNSEEN })
			expect(yield* lost.landing.merge("code_a", PULL)).toMatchObject({ why: "not_known" })
			const open = yield* scratch({ merge: UNSEEN })
			expect(yield* open.landing.merge("code_a", PULL)).toMatchObject({ why: "merge_failed" })
		}),
	)
})

describe("landing each of a session's several repositories", () => {
	/** A session in `api` and `web`, each with its own remote, and a `gh` that keeps the pull requests it opens. */
	const several = Effect.gen(function* () {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-landing-")))
		vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
		const start = { base: null, baseBranch: null }
		const repos = ["api", "web"].map((name) => {
			const remote = join(root, `${name}.git`)
			const folder = join(root, name)
			mkdirSync(remote)
			mkdirSync(folder)
			sh(remote, "init", "-q", "--bare", "-b", "main")
			sh(folder, "init", "-q", "-b", "main")
			sh(folder, "config", "user.name", "fixture")
			sh(folder, "config", "user.email", "fixture@example.com")
			writeFileSync(join(folder, "a.txt"), "one\n")
			sh(folder, "add", ".")
			sh(folder, "commit", "-q", "-m", "first")
			sh(folder, "remote", "add", "origin", remote)
			sh(folder, "push", "-q", "-u", "origin", "main")
			return { name, folder, remote, start }
		})
		const places = makeSessionPlaces(here)
		const made = yield* places.houseEach("code_a", repos)
		expect(made._tag).toBe("Made")
		const cwd = join(worktreesPath(), "code_a")
		/** by the repository's name: what its pull request says */
		const pulls = new Map<string, string>()
		const refusing = new Set<string>()
		const strangers = new Set<string>()
		/** the branches it was asked the open pull requests of */
		const heads: Array<string> = []
		const run: Run = (program, at, args) =>
			program === "git"
				? Effect.provide(runHere(program, at, args), NodeServices.layer)
				: Effect.sync(() => {
						const name = at.split("/").at(-1) ?? ""
						const url = `https://github.com/acme/${name}/pull/7`
						const body = args[args.indexOf("--body") + 1] ?? ""
						if (args[0] === "api") {
							const [, of = ""] = /^repos\/acme\/(\w+)\/pulls\/7$/u.exec(args[3] ?? "") ?? []
							pulls.set(of, args.at(-1)?.replace(/^body=/u, "") ?? "")
							return DONE
						}
						switch (args[1]) {
							case "list": {
								heads.push(args[args.indexOf("--head") + 1] ?? "")
								const said = pulls.get(name)
								const from = headIn(strangers.has(name) ? "someone" : "acme", name)
								return said === undefined ? listed() : listed({ url, body: said, ...from })
							}
							case "create": {
								if (refusing.has(name)) {
									return { code: 1, out: "", err: "no" }
								}
								pulls.set(name, body)
								return { ...DONE, out: `${url}\n` }
							}
							case "view": {
								if (args[0] === "repo") {
									return { ...DONE, out: `acme/${name}\n` }
								}
								const [owner = "", of = ""] = args[args.indexOf("--repo") + 1]?.split("/") ?? []
								return seenAs(headIn(owner, of))
							}
							default: {
								return DONE
							}
						}
					})
		const landing = makeLanding(places, run)
		const commit = (name: string, words: string) => {
			writeFileSync(join(cwd, name, "new.txt"), `${words}\n`)
			sh(join(cwd, name), "add", ".")
			sh(join(cwd, name), "commit", "-q", "-m", words)
		}
		const there = (at: number) =>
			sh(repos[at]?.remote ?? "", "for-each-ref", "--format=%(refname:short)", "refs/heads")
		return { commit, cwd, heads, landing, places, pulls, refusing, run, strangers, there }
	})
	const snapshotOf = (seen: ReviewOutcome) => (seen._tag === "Reviewed" ? seen.snapshot : undefined)

	it.effect("opens a pull request in each, and each names the other once", () =>
		Effect.gen(function* () {
			const { commit, landing, pulls, there } = yield* several
			commit("api", "Answer faster")
			commit("web", "Show it sooner")
			const push = (repo: string) =>
				Effect.flatMap(landing.review("code_a", repo), (seen) =>
					landing.push("code_a", "KIR-12", snapshotOf(seen), {}, repo),
				)
			expect(yield* push("api")).toMatchObject({ url: "https://github.com/acme/api/pull/7" })
			expect(there(1)).toBe("main")
			expect(pulls.get("api")).toBe("Fixes KIR-12")
			expect(yield* push("web")).toMatchObject({ url: "https://github.com/acme/web/pull/7" })
			const linked = {
				api: "Fixes KIR-12\n\nGoes with https://github.com/acme/web/pull/7",
				web: "Fixes KIR-12\n\nGoes with https://github.com/acme/api/pull/7",
			}
			expect(Object.fromEntries(pulls)).toEqual(linked)
			// asked again, the one that is open is answered, and nothing is said twice
			expect(yield* push("api")).toMatchObject({ _tag: "Opened" })
			expect(Object.fromEntries(pulls)).toEqual(linked)
		}),
	)

	it.effect("tries again the one that failed, with the other left as it was", () =>
		Effect.gen(function* () {
			const { commit, landing, pulls, refusing } = yield* several
			commit("api", "Answer faster")
			commit("web", "Show it sooner")
			refusing.add("web")
			expect(yield* landing.push("code_a", null, undefined, {}, "api")).toMatchObject({
				_tag: "Opened",
			})
			expect(yield* landing.push("code_a", null, undefined, {}, "web")).toMatchObject({
				why: "pull_failed",
			})
			expect([...pulls.keys()]).toEqual(["api"])
			refusing.clear()
			expect(yield* landing.push("code_a", null, undefined, {}, "web")).toMatchObject({
				_tag: "Opened",
			})
			expect(pulls.get("api")).toContain("https://github.com/acme/web/pull/7")
		}),
	)

	it.effect("reviews and commits in the one that is named", () =>
		Effect.gen(function* () {
			const { cwd, landing } = yield* several
			writeFileSync(join(cwd, "api", "a.txt"), "two\n")
			writeFileSync(join(cwd, "web", "a.txt"), "two\n")
			const seen = yield* landing.review("code_a", "web")
			const request = { snapshot: snapshotOf(seen) ?? "", message: "Second", paths: ["a.txt"] }
			// what was shown of one is no yes to the other
			expect(yield* landing.commit("code_a", request, "api")).toMatchObject({ _tag: "Rejected" })
			expect(yield* landing.commit("code_a", request, "web")).toMatchObject({ _tag: "Committed" })
			expect(sh(join(cwd, "web"), "log", "-1", "--format=%s")).toBe("Second")
			expect(sh(join(cwd, "api"), "log", "-1", "--format=%s")).toBe("first")
			expect(yield* landing.review("code_a", "docs")).toMatchObject({ why: "no_worktree" })
		}),
	)

	it.effect("leaves a stranger's pull request in the other as it is, and names it nowhere", () =>
		Effect.gen(function* () {
			const { commit, landing, pulls, strangers } = yield* several
			pulls.set("web", "Theirs")
			strangers.add("web")
			commit("api", "Answer faster")
			expect(yield* landing.push("code_a", "KIR-12", undefined, {}, "api")).toMatchObject({
				_tag: "Opened",
			})
			expect(Object.fromEntries(pulls)).toEqual({ api: "Fixes KIR-12", web: "Theirs" })
		}),
	)

	it.effect("names the pull request its first repository started from, and leaves its words", () =>
		Effect.gen(function* () {
			const { commit, heads, places, pulls, run } = yield* several
			const from = { number: 7, branch: "fix/login", fork: false }
			const started = Effect.fnUntraced(function* (session: string) {
				const each = yield* places.landings(session)
				return each.map((at, index) => (index === 0 ? { ...at, pull: from } : at))
			})
			pulls.set("api", "Someone's words")
			commit("web", "Show it sooner")
			const landing = makeLanding({ ...places, landings: started }, run)
			expect(yield* landing.push("code_a", null, undefined, {}, "web")).toMatchObject({
				_tag: "Opened",
			})
			expect(heads).toContain("fix/login")
			expect(pulls.get("web")).toContain("Goes with https://github.com/acme/api/pull/7")
			expect(pulls.get("api")).toBe("Someone's words")
		}),
	)

	it.effect("merges the second's once the first is put away", () =>
		Effect.gen(function* () {
			const { places, run } = yield* several
			const left = (session: string) =>
				Effect.map(places.landings(session), (each) => each.slice(1))
			const landing = makeLanding({ ...places, landings: left }, run)
			const pull = { repo: "acme/web", number: 7, method: "squash", head: HEAD } as const
			expect(yield* landing.merge("code_a", pull)).toEqual({ _tag: "Taken" })
		}),
	)

	it.effect("merges the pull request of any of them, and none in another repository", () =>
		Effect.gen(function* () {
			const { landing } = yield* several
			const pull = { repo: "acme/web", number: 7, method: "squash", head: HEAD } as const
			expect(yield* landing.merge("code_a", pull)).toEqual({ _tag: "Taken" })
			expect(yield* landing.merge("code_a", { ...pull, repo: "acme/docs" })).toMatchObject({
				why: "not_its_pull",
			})
		}),
	)
})

describe("the bridge, asked to land a session's work", () => {
	const PULL = { repo: "acme/web", number: 7, method: "squash", head: HEAD } as const

	it.live("pushes and merges as asked, and answers under the number it was asked with", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			const { bridge } = yield* setUpWith({
				landing: {
					commit: () => Effect.die("not requested"),
					review: () => Effect.die("not requested"),
					push: (session, fixes) =>
						Effect.sync(() => {
							asked.push(`push ${session} ${fixes}`)
							return { _tag: "Opened", url: URL, left: 0 } as const
						}),
					pushTo: (session, number, branch) =>
						Effect.sync(() => {
							asked.push(`pushTo ${session} ${number} ${branch}`)
							return { _tag: "Pushed", left: 2 } as const
						}),
					merge: (session, { number, head }) =>
						Effect.sync(() => {
							asked.push(`merge ${session} ${number} ${head}`)
							return { _tag: "Refused", why: "merge_failed", said: "no" } as const
						}),
				},
			})
			expect(
				yield* saying(bridge, {
					_tag: "push",
					ask: 3,
					session: "s1",
					fixes: "KIR-12",
					snapshot: "a".repeat(64),
				}),
			).toEqual({ _tag: "pushed", ask: 3, outcome: { _tag: "Opened", url: URL, left: 0 } })
			expect(
				yield* saying(bridge, {
					_tag: "pushTo",
					snapshot: "a".repeat(64),
					ask: 5,
					session: "s1",
					number: 7,
					branch: "fix/login",
				}),
			).toEqual({ _tag: "pushedTo", ask: 5, outcome: { _tag: "Pushed", left: 2 } })
			expect(yield* saying(bridge, { _tag: "merge", ask: 4, session: "s1", pull: PULL })).toEqual({
				_tag: "merged",
				ask: 4,
				outcome: { _tag: "Refused", why: "merge_failed", said: "no" },
			})
			expect(asked).toEqual(["push s1 KIR-12", "pushTo s1 7 fix/login", `merge s1 7 ${HEAD}`])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
