import { NodeServices } from "@effect/platform-node"
import { describe, expect, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { makeLanding, NOT_THERE, runHere, saidBy } from "../src/Landing.ts"
import type { Ran } from "../src/Landing.ts"
import { makePlaces } from "../src/Places.ts"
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

/** A session's worktree in a repository whose `origin` is a bare one, and a `gh` that answers as told. */
const scratch = (
	answers: Partial<Record<"auth" | "list" | "create" | "view" | "merge", Ran>> = {},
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
		const places = makePlaces()
		const { cwd } = yield* places.house("code_a", repo)
		const asked: Array<ReadonlyArray<string>> = []
		const landing = makeLanding(places, (program, at, args) =>
			program === "git"
				? runHere(program, at, args)
				: Effect.sync(() => {
						asked.push(args)
						const [first, second] = args
						const of = first === "auth" ? "auth" : second
						return of === "auth"
							? (answers.auth ?? DONE)
							: of === "list"
								? (answers.list ?? { ...DONE, out: "[]\n" })
								: of === "create"
									? (answers.create ?? { ...DONE, out: `${URL}\n` })
									: of === "view"
										? (answers.view ?? { ...DONE, out: "kira/code_a\n" })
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

describe("pushing a session's branch and opening its pull request", () => {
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

	it.effect("answers with the one that is open already", () =>
		Effect.gen(function* () {
			const { asked, commit, landing } = yield* scratch({
				list: { ...DONE, out: `[{"url":"${URL}"}]` },
			})
			commit("b.txt", "Fix the login")
			expect(yield* landing.push("code_a", null)).toEqual({ _tag: "Opened", url: URL, left: 0 })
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

	it.effect("merges no pull request that is not from the session's own branch", () =>
		Effect.gen(function* () {
			const { asked, landing } = yield* scratch({ view: { ...DONE, out: "release\n" } })
			expect(yield* landing.merge("code_a", PULL)).toMatchObject({ why: "not_its_pull" })
			expect(asked.some((args) => args[1] === "merge")).toBe(false)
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
})

describe("the bridge, asked to land a session's work", () => {
	const PULL = { repo: "acme/web", number: 7, method: "squash", head: HEAD } as const

	it.live("pushes and merges as asked, and answers under the number it was asked with", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			const { bridge } = yield* setUpWith({
				landing: {
					push: (session, fixes) =>
						Effect.sync(() => {
							asked.push(`push ${session} ${fixes}`)
							return { _tag: "Opened", url: URL, left: 0 } as const
						}),
					merge: (session, { number, head }) =>
						Effect.sync(() => {
							asked.push(`merge ${session} ${number} ${head}`)
							return { _tag: "Refused", why: "merge_failed", said: "no" } as const
						}),
				},
			})
			expect(
				yield* saying(bridge, { _tag: "push", ask: 3, session: "s1", fixes: "KIR-12" }),
			).toEqual({ _tag: "pushed", ask: 3, outcome: { _tag: "Opened", url: URL, left: 0 } })
			expect(yield* saying(bridge, { _tag: "merge", ask: 4, session: "s1", pull: PULL })).toEqual({
				_tag: "merged",
				ask: 4,
				outcome: { _tag: "Refused", why: "merge_failed", said: "no" },
			})
			expect(asked).toEqual(["push s1 KIR-12", `merge s1 7 ${HEAD}`])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
