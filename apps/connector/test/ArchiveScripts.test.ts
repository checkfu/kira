import { NodeServices } from "@effect/platform-node"
import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import type { MachineArchiving } from "@kira/wire/MachineApi"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schedule from "effect/Schedule"
import { execFileSync } from "node:child_process"
import {
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isAgreed, isArchiveAgreed, keepAgreed, keepArchiveAgreed } from "../src/Agreed.ts"
import { allowing } from "../src/Allowing.ts"
import { makeArchiveScripts } from "../src/ArchiveScripts.ts"
import { worktreesPath } from "../src/Places.ts"
import { makeSessionPlaces } from "../src/SessionPlaces.ts"
import { here } from "./machine.ts"
import { setUpWith } from "./fakeBridge.ts"

// What a project says is done as an archived session's worktree is put away: its script, run here
// only after a yes typed here, and its branch, deleted only when the remote has all of it. Over git
// itself, a bare repository as the remote, and a real shell in a folder of the test's own.

const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
		encoding: "utf8",
		stdio: "pipe",
	}).trim()

afterEach(() => {
	vi.unstubAllEnvs()
})

const BRANCH = "refs/heads/kira/code_a"
const has = (repo: string, ref: string) => sh(repo, "for-each-ref", ref) !== ""

/** An ended session with a commit and a file beside it, in a repository with a remote. */
const ended = Effect.gen(function* () {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-archive-script-")))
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
	sh(repo, "push", "-q", "origin", "main")
	const places = makeSessionPlaces(here)
	const { cwd } = yield* places.house("code_a", repo)
	writeFileSync(join(cwd, "b.txt"), "committed\n")
	sh(cwd, "add", ".")
	sh(cwd, "commit", "-q", "-m", "work")
	writeFileSync(join(cwd, "mine.txt"), "not committed\n")
	yield* places.settle("code_a")
	return { root, remote, repo, places, cwd }
})

/** The same, archived in a kira whose project has this script, and a bridge that looks. */
const archived = (script: string, takes?: Duration.Input) =>
	Effect.gen(function* () {
		const made = yield* ended
		const scripts = yield* makeArchiveScripts(
			(project, text) => Effect.provide(isArchiveAgreed(project, text), NodeServices.layer),
			takes,
		)
		const bridge = yield* setUpWith({ places: made.places, scripts })
		const said: MachineArchiving = {
			project: { id: "p1", title: "Web" },
			script,
			deleteBranch: false,
			sessions: ["code_a"],
		}
		bridge.archiving.push(said)
		bridge.archived.push("code_a")
		const gone = bridge.bridge.reconcile.pipe(
			Effect.repeat({
				until: () => !existsSync(made.cwd),
				schedule: Schedule.spaced("50 millis"),
			}),
			Effect.timeout("40 seconds"),
		)
		/** What its place was last said to be. */
		const place = () => bridge.housed.findLast(([id]) => id === "code_a")?.[1]
		return { ...made, ...bridge, gone, place, said }
	})

const tested = <E, R>(work: Effect.Effect<void, E, R>) =>
	work.pipe(Effect.scoped, Effect.provide(NodeServices.layer))

describe("a project's archive script", () => {
	it.live("runs before the save, so what it changes and deletes is saved as it left it", () =>
		Effect.gen(function* () {
			const script = 'echo "$KIRA_SESSION" > made.txt; rm b.txt; echo KEY=secret'
			const { cwd, gone, place, places } = yield* archived(script)
			yield* keepArchiveAgreed("p1", script)
			yield* gone
			assert.deepInclude(place(), { _tag: "Cleared", saved: true, script: "ran" })
			// what it wrote stays here, for this machine's owner alone, and is in nothing kira is told
			const output = join(worktreesPath(), "code_a.archive.log")
			assert.strictEqual(readFileSync(output, "utf8"), "KEY=secret\n")
			assert.strictEqual(lstatSync(output).mode & 0o777, 0o600)
			assert.notInclude(JSON.stringify(place()), "secret")
			yield* places.restore("code_a")
			assert.strictEqual(readFileSync(join(cwd, "made.txt"), "utf8"), "code_a\n")
			assert.strictEqual(readFileSync(join(cwd, "mine.txt"), "utf8"), "not committed\n")
			assert.isFalse(existsSync(join(cwd, "b.txt")))
		}).pipe(tested),
	)

	it.live(
		"does not run until its very text was allowed here, and the session is put away without it",
		() =>
			Effect.gen(function* () {
				const script = "touch ../ran.txt"
				const { gone, place } = yield* archived(script)
				// a yes to another text, and to the same text as a setup script, are none to this
				yield* keepArchiveAgreed("p1", `${script} `)
				yield* keepAgreed("p1", { _tag: "Setup", plan: { script, copy: null } })
				yield* gone
				assert.deepInclude(place(), { _tag: "Cleared", script: "not_allowed" })
				assert.isFalse(existsSync(join(worktreesPath(), "ran.txt")))
			}).pipe(tested),
	)

	it.live(
		"is stopped when its time is up, with all it started, and one that fails holds nothing up",
		() =>
			Effect.gen(function* () {
				const slow = "(sleep 2; touch ../late.txt) & sleep 30"
				const first = yield* archived(slow, "300 millis")
				yield* keepArchiveAgreed("p1", slow)
				yield* first.gone
				assert.deepInclude(first.place(), { _tag: "Cleared", script: "timed_out" })
				const late = join(worktreesPath(), "late.txt")
				yield* Effect.sleep("2500 millis")
				assert.isFalse(existsSync(late))
				const second = yield* archived("exit 3")
				yield* keepArchiveAgreed("p1", "exit 3")
				yield* second.gone
				assert.deepInclude(second.place(), { _tag: "Cleared", script: "failed" })
			}).pipe(tested),
		60_000,
	)

	it.live("runs once though the worktree stays, and again the next time it is archived", () =>
		Effect.gen(function* () {
			const script = "echo x >> ../runs.txt"
			const { archived: list, bridge, cwd, place, places, repo } = yield* archived(script)
			yield* keepArchiveAgreed("p1", script)
			sh(repo, "worktree", "lock", cwd)
			const runs = () => {
				const file = join(worktreesPath(), "runs.txt")
				return existsSync(file) ? readFileSync(file, "utf8") : ""
			}
			yield* bridge.reconcile.pipe(
				Effect.repeat({
					until: () => {
						const now = place()
						return now?._tag === "Worktree" && now.stays === "locked"
					},
					schedule: Schedule.spaced("50 millis"),
				}),
				Effect.timeout("40 seconds"),
			)
			yield* bridge.reconcile
			assert.strictEqual(runs(), "x\n")
			assert.deepInclude(place(), { _tag: "Worktree", stays: "locked", script: "ran" })
			list.splice(0)
			yield* places.restore("code_a")
			assert.isDefined(yield* places.scripting("code_a"))
		}).pipe(tested),
	)

	it.effect("is shown whole on the machine, and only yes typed there allows it", () =>
		Effect.gen(function* () {
			yield* ended
			const asks = (typed: string, script: string) =>
				Effect.gen(function* () {
					const said: Array<string> = []
					yield* allowing({
						sessions: [],
						is: isAgreed,
						keep: keepAgreed,
						archiving: [
							{ project: { id: "p1", title: "Web" }, script, deleteBranch: false, sessions: [] },
						],
						say: (line) => Effect.sync(() => void said.push(line)),
						ask: () => Effect.succeed(typed),
					})
					return said.join("\n")
				})
			assert.include(yield* asks("y", "stop it\nthen rest"), "  | stop it\n  | then rest")
			assert.isFalse(yield* isArchiveAgreed("p1", "stop it\nthen rest"))
			yield* asks("yes", "stop it\nthen rest")
			assert.isTrue(yield* isArchiveAgreed("p1", "stop it\nthen rest"))
			assert.isFalse(yield* isArchiveAgreed("p1", "stop it\nthen rest!"))
			assert.include(yield* asks("yes", "stop it\nthen rest"), "Nothing waits")
		}).pipe(tested),
	)
})

describe("deleting the branch of an archived session", () => {
	it.effect("deletes one the remote has all of, as it says now, and Restore makes it again", () =>
		Effect.gen(function* () {
			const { cwd, places, repo } = yield* ended
			const head = sh(repo, "rev-parse", BRANCH)
			sh(repo, "push", "-q", "origin", BRANCH)
			assert.deepInclude(yield* places.putAway("code_a", true), { _tag: "Cleared", dropped: true })
			assert.isFalse(has(repo, BRANCH))
			yield* places.restore("code_a")
			assert.strictEqual(sh(cwd, "rev-parse", BRANCH), head)
			assert.strictEqual(sh(cwd, "symbolic-ref", "HEAD"), BRANCH)
			assert.strictEqual(readFileSync(join(cwd, "mine.txt"), "utf8"), "not committed\n")
		}),
	)

	const kept = (
		name: string,
		before: (at: { readonly repo: string; readonly remote: string; readonly cwd: string }) => void,
		deletes = true,
	) =>
		it.effect(`keeps it ${name}`, () =>
			Effect.gen(function* () {
				const made = yield* ended
				before(made)
				const place = yield* made.places.putAway("code_a", deletes)
				assert.strictEqual(place?._tag, "Cleared")
				assert.notProperty(place, "dropped")
				assert.isTrue(has(made.repo, BRANCH))
			}),
		)
	kept("with a commit that was never pushed", () => {})
	kept("with one commit more than was pushed", ({ cwd, repo }) => {
		sh(repo, "push", "-q", "origin", BRANCH)
		sh(cwd, "commit", "-q", "--allow-empty", "-m", "more")
	})
	// this machine still remembers the push: only the remote knows better
	kept("when the remote's was deleted since", ({ remote, repo }) => {
		sh(repo, "push", "-q", "-u", "origin", BRANCH)
		sh(remote, "update-ref", "-d", BRANCH)
	})
	kept("when the remote can't be reached", ({ repo }) => {
		sh(repo, "push", "-q", "-u", "origin", BRANCH)
		sh(repo, "remote", "set-url", "origin", join(repo, "nowhere"))
	})
	kept(
		"unless its project says to",
		({ repo }) => {
			sh(repo, "push", "-q", "origin", BRANCH)
		},
		false,
	)
})
