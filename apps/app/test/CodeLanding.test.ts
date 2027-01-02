import { execFileSync } from "node:child_process"
import { mkdtempSync, realpathSync, rmdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PullRequest } from "@kira/board/PullRequests"
import { assert, describe, it } from "vitest"
import {
	askForPull,
	compareHref,
	landingOf,
	landingWords,
	machineCommands,
	mergeQuestion,
	mergeWords,
	nextStep,
	pushableRepos,
	repoOfPull,
} from "../src/CodeLanding.ts"
import type { Landing, LandingFacts, NextStep } from "../src/CodeLanding.ts"

// How a session's work lands is one state, worked out from what the page already holds. Each
// way of landing has a row here: what makes it, what the page says of it, and what its person
// can ask of its agent about it.

const REPO = "https://github.com/acme/web"

const pull = (
	state: PullRequest["state"],
	failing: ReadonlyArray<string> = [],
	checks: PullRequest["checks"] = null,
): PullRequest => ({
	id: "pr_1",
	repo: "acme/web",
	number: 7,
	title: "Make login work",
	url: `${REPO}/pull/7`,
	state,
	session: "code_one",
	checks:
		failing.length === 0
			? checks
			: {
					state: "failing",
					runs: [
						...failing.map((name) => ({ name, state: "failed" as const, url: null })),
						{ name: "build", state: "passed" as const, url: null },
					],
				},
	outside: true,
})

const hosted = { id: "code_one", machine: null, place: null }
const onMachine = (place: LandingFacts["session"]["place"]) => ({
	id: "code_one",
	machine: "machine_1",
	place,
})
const WORKTREE = {
	_tag: "Worktree",
	path: "/w/web-code_one",
	branch: "kira/code_one",
	base: "abc",
} as const
const withVault = { id: "p1", repo: REPO, vaults: "vault_1" }

/** Each way of landing: the facts that make it, what the page says, its owner's next step with its agent at rest. */
interface Row {
	readonly facts: LandingFacts
	readonly tag: Landing["_tag"]
	readonly words: RegExp | null
	readonly ask: NextStep["_tag"]
}

const ROWS = {
	"on the host, nothing changed": {
		facts: { session: hosted, project: withVault, changed: 0, pulls: [] },
		tag: "NothingYet",
		words: null,
		ask: "None",
	},
	"on the host, work and no repository": {
		facts: { session: hosted, project: { id: "p1", repo: null }, changed: 2, pulls: [] },
		tag: "NoRepository",
		words: /^Its project has no repository, so there is no branch for this work to land on\./u,
		ask: "None",
	},
	// no project: there is no project's page to give a repository on, so nothing is said
	"on the host, work and no project": {
		facts: { session: hosted, project: null, changed: 2, pulls: [] },
		tag: "NoRepository",
		words: null,
		ask: "None",
	},
	"on the host, work, a repository and no vault": {
		facts: {
			session: hosted,
			project: { id: "p1", repo: REPO, vaults: null },
			changed: 2,
			pulls: [],
		},
		tag: "CannotPush",
		words:
			/^Its work is on its own branch, but its agent can't open a pull request: this project gives its sessions no access to its repository/u,
		ask: "None",
	},
	"on the host, work, a repository and a vault": {
		facts: { session: hosted, project: withVault, changed: 2, pulls: [] },
		tag: "BranchOnly",
		words: /^Its work is on its own branch\. No pull request is open for it\.$/u,
		ask: "Pull",
	},
	"a pull request open": {
		facts: { session: hosted, project: withVault, changed: 2, pulls: [pull("open")] },
		tag: "Open",
		words: /^Pull request #7 is open\.$/u,
		ask: "Merge",
	},
	"a pull request open, checks still running": {
		facts: {
			session: hosted,
			project: withVault,
			changed: 2,
			pulls: [
				pull("open", [], {
					state: "running",
					runs: [{ name: "build", state: "running", url: null }],
				}),
			],
		},
		tag: "Open",
		words: /^Pull request #7 is open, checks running\.$/u,
		ask: "Merge",
	},
	"a pull request open, checks failing": {
		facts: {
			session: hosted,
			project: withVault,
			changed: 2,
			pulls: [pull("open", ["lint", "test"])],
		},
		tag: "Open",
		words: /^Pull request #7 is open, checks failing\.$/u,
		ask: "Checks",
	},
	"a pull request merged": {
		// the code host's word stands, whatever kira knows of the project now
		facts: { session: hosted, project: null, changed: 0, pulls: [pull("merged")] },
		tag: "Merged",
		words: /^Pull request #7 was merged\.$/u,
		ask: "End",
	},
	"a pull request closed": {
		facts: { session: hosted, project: withVault, changed: 2, pulls: [pull("closed")] },
		tag: "Closed",
		words: /^Pull request #7 was closed without merging\.$/u,
		ask: "None",
	},
	"on a machine, before its machine said where": {
		facts: { session: onMachine(null), project: withVault, changed: 0, pulls: [] },
		tag: "NothingYet",
		words: null,
		ask: "None",
	},
	"on a machine, in a folder itself": {
		facts: {
			session: onMachine({ _tag: "Folder", path: "/home/bea/web" }),
			project: withVault,
			changed: 0,
			pulls: [],
		},
		tag: "NoRepository",
		// the page already says it works in that folder
		words: null,
		ask: "None",
	},
	"on a machine, a folder left as found": {
		facts: {
			session: onMachine({ _tag: "Cleared", branch: "kira/code_one" }),
			project: withVault,
			changed: 0,
			pulls: [],
		},
		tag: "NothingYet",
		words: null,
		ask: "None",
	},
	"on a machine, a folder with nothing changed yet": {
		facts: { session: onMachine(WORKTREE), project: withVault, changed: 0, pulls: [] },
		tag: "NothingYet",
		words: null,
		ask: "None",
	},
	"on a machine, a folder with work": {
		facts: { session: onMachine(WORKTREE), project: null, changed: 3, pulls: [] },
		tag: "BranchOnly",
		words:
			/^Its work is on branch kira\/code_one on its machine\. Its owner can open a pull request from here, or run these there\.$/u,
		ask: "None",
	},
	"on a machine, its pull request open": {
		facts: { session: onMachine(WORKTREE), project: null, changed: 3, pulls: [pull("open")] },
		tag: "Open",
		words: /^Pull request #7 is open\.$/u,
		ask: "None",
	},
} satisfies Readonly<Record<string, Row>>

describe("How a session's work lands", () => {
	it("is one state from what the page holds, said in one sentence: a row for each", () => {
		for (const [name, row] of Object.entries<Row>(ROWS)) {
			const landing = landingOf(row.facts)
			assert.strictEqual(landing._tag, row.tag, name)
			const words = landingWords(landing)
			if (row.words === null) {
				assert.strictEqual(words, null, name)
			} else {
				assert.match(words ?? "", row.words, name)
			}
		}
	})

	it("has a row for every way of landing", () => {
		const tags: ReadonlyArray<Landing["_tag"]> = [
			"NoRepository",
			"NothingYet",
			"CannotPush",
			"BranchOnly",
			"Open",
			"Merged",
			"Closed",
		]
		assert.deepStrictEqual(
			tags.filter((tag) => !Object.values<Row>(ROWS).some((row) => row.tag === tag)),
			[],
		)
	})

	const AT_REST = {
		id: "code_one",
		owner: true,
		listening: true,
		onMachine: false,
		over: false,
		reviewed: false,
		archived: false,
	}

	it("has one next step for its owner, and what its agent does only while it is there at rest", () => {
		for (const [name, row] of Object.entries<Row>(ROWS)) {
			const landing = landingOf(row.facts)
			const here = { ...AT_REST, listening: row.facts.session.machine === null }
			assert.strictEqual(nextStep(landing, here, null)._tag, row.ask, name)
			// someone else's, or one put away: nothing to press
			assert.strictEqual(nextStep(landing, { ...here, owner: false }, null)._tag, "None", name)
			assert.strictEqual(nextStep(landing, { ...here, archived: true }, null)._tag, "None", name)
			// its agent at work, or away: only what needs no agent
			assert.strictEqual(
				nextStep(landing, { ...here, listening: false }, null)._tag,
				row.ask === "End" ? "End" : "None",
				name,
			)
		}
	})

	it("on a machine, asks an agent at rest there, and else has the machine itself push and merge", () => {
		const branch = landingOf(ROWS["on a machine, a folder with work"].facts)
		const open: Landing = { _tag: "Open", pull: pull("open", ["test"]) }
		const resting = { ...AT_REST, onMachine: true }
		const over = { ...resting, listening: false, over: true }
		assert.strictEqual(nextStep(branch, resting, null)._tag, "Pull")
		assert.strictEqual(nextStep(branch, over, null)._tag, "Push")
		assert.strictEqual(nextStep(open, resting, null)._tag, "Checks")
		// nobody is left there to fix them: merging asks its owner twice
		assert.strictEqual(nextStep(open, over, null)._tag, "Merge")
		assert.strictEqual(nextStep(branch, { ...over, owner: false }, null)._tag, "None")
	})

	describe("in several repositories", () => {
		const API = "https://github.com/acme/api"
		const repos = [
			{ repo: API, name: "api", base: null },
			{ repo: REPO, name: "web", base: null },
			{ repo: "https://github.com/acme/docs", name: "docs", base: null },
		]
		const inApi = (state: PullRequest["state"]): PullRequest => ({
			...pull(state),
			id: "pr_2",
			repo: "acme/api",
			number: 3,
			url: `${API}/pull/3`,
		})
		const landing = (pulls: ReadonlyArray<PullRequest>) =>
			landingOf({
				session: { ...onMachine({ ...WORKTREE, path: "/w/code_one" }), repos },
				project: withVault,
				changed: 3,
				paths: ["api/a.ts", "web/a.ts", "notes.txt"],
				pulls,
			})
		const over = { ...AT_REST, onMachine: true, listening: false, over: true }

		it("calls a pull request's repository by its folder, which no other of the session's has", () => {
			const both = {
				repos: [...repos, { repo: "https://github.com/ops/web", name: "ops-web", base: null }],
			}
			assert.strictEqual(repoOfPull(both, { repo: "acme/web" }), "web")
			assert.strictEqual(repoOfPull(both, { repo: "ops/web" }), "ops-web")
			assert.strictEqual(repoOfPull(both, { repo: "else/web" }), "else/web")
			assert.isNull(repoOfPull({}, { repo: "acme/web" }))
		})

		it("pushes to none whose pull request is merged or closed", () => {
			assert.deepStrictEqual(pushableRepos({ repos }, []), ["api", "web", "docs"])
			assert.deepStrictEqual(pushableRepos({ repos }, [inApi("merged"), pull("open")]), [
				"web",
				"docs",
			])
			// the newest says how a repository stands
			assert.include(pushableRepos({ repos }, [inApi("open"), inApi("closed")]) ?? [], "api")
			assert.isUndefined(pushableRepos({}, [pull("open")]))
		})

		it("lands each one it changed, and no other", () => {
			const none = landing([])
			assert.deepInclude(none, {
				_tag: "BranchOnly",
				at: { _tag: "Machine", paths: ["/w/code_one/api", "/w/code_one/web"] },
			})
			assert.match(landingWords(none) ?? "", /, in api and web\. .* in each from here/u)
			// over the message box it says how it stands, and leaves the commands to the Changes panel
			assert.strictEqual(
				landingWords(none, "dock"),
				"Its work is on branch kira/code_one on its machine, in api and web. No pull request is open for it there.",
			)
			assert.deepInclude(nextStep(none, { ...AT_REST, onMachine: true }, null), {
				_tag: "Pull",
				repos: ["api", "web"],
			})
			assert.match(
				askForPull("kira/code_one", null, {}, ["api", "web"]),
				/in each of these repositories, against its default branch: api, web\..* link to the other/u,
			)
			// files beside its repositories are nothing to land
			assert.strictEqual(
				landingOf({
					session: { ...onMachine(WORKTREE), repos },
					project: null,
					changed: 1,
					paths: ["notes.txt"],
					pulls: [],
				})._tag,
				"NothingYet",
			)
		})

		it("is open while one is, says each, and merges them one by one", () => {
			const one = landing([inApi("open")])
			assert.strictEqual(
				landingWords(one),
				"Pull request #3 in acme/api is open. None is open for its work in web.",
			)
			const both = landing([pull("open", ["lint"]), inApi("open")])
			assert.strictEqual(
				landingWords(both),
				"Pull request #3 in acme/api is open. Pull request #7 in acme/web is open, checks failing.",
			)
			assert.deepInclude(nextStep(both, over, null), { _tag: "Merge", pull: inApi("open") })
			assert.match(
				JSON.stringify(nextStep(both, AT_REST, null)),
				/pull request #7 in acme\/web: lint/u,
			)
			const half = landing([pull("open"), inApi("merged")])
			assert.deepInclude(nextStep(half, over, null), { _tag: "Merge", pull: pull("open") })
			assert.strictEqual(landing([inApi("merged")])._tag, "BranchOnly")
			assert.strictEqual(landing([pull("merged"), inApi("merged")])._tag, "Merged")
		})
	})

	it("once merged and over, is looked over and then put away", () => {
		const merged: Landing = { _tag: "Merged", pull: pull("merged") }
		const over = { ...AT_REST, listening: false, over: true }
		assert.strictEqual(nextStep(merged, over, null)._tag, "LookedOver")
		assert.strictEqual(nextStep(merged, { ...over, reviewed: true }, null)._tag, "Archive")
	})

	it("says the branch, the commit and how the checks stand before merging, as the host said", () => {
		const now = {
			repo: "acme/web",
			number: 7,
			stands: "open",
			into: "main",
			head: "d".repeat(40),
			checks: "passing",
			later: "unknown",
		} as const
		assert.strictEqual(mergeQuestion(now), "Merge pull request #7 into main?")
		assert.strictEqual(
			mergeWords(now, "squash", "agent"),
			"acme/web at commit dddddddddd. Its checks pass. Its agent merges it as one commit, if GitHub's rules for the branch allow it. kira can't undo a merge.",
		)
		assert.match(
			mergeWords({ ...now, checks: "none" }, "rebase", "machine"),
			/It has no checks\. Its machine merges it by rebasing its commits with the gh signed in there, if/u,
		)
		assert.match(
			mergeWords(now, "squash", "you"),
			/Its checks pass\. GitHub merges it as you, as one commit, if GitHub's rules/u,
		)
		const said = (later: "not_allowed" | "not_waited" | "unknown") =>
			mergeWords({ ...now, checks: "running", later }, "squash", "you")
		assert.match(said("not_allowed"), /still running\. Its repository doesn't allow auto-merge,/u)
		assert.match(said("not_waited"), /still running\. main doesn't require the checks/u)
		assert.match(said("unknown"), /still running\. kira can't tell whether GitHub would wait/u)
	})

	it("asks for the pull request in words its agent can act on, naming the issue it fixes", () => {
		assert.strictEqual(
			askForPull("kira/code_one", "KIR-12"),
			'Open a pull request for your branch kira/code_one against the repository\'s default branch. Commit and push what is left first. Give it a title and a description that say what changed and why, and write "Fixes KIR-12" in the description. If you cannot (there is no `gh`, or it is not signed in), say exactly what is missing and stop.',
		)
		assert.notMatch(askForPull("kira/code_one", null), /Fixes/u)
		assert.strictEqual(
			askForPull("kira/code_one", "KIR-12", {
				title: 'Say "hello"',
				body: "It greets.\n\nTwice.",
				draft: true,
			}),
			'Open a draft pull request for your branch kira/code_one against the repository\'s default branch. Commit and push what is left first. Use this title exactly: "Say \\"hello\\"". Write "Fixes KIR-12" in the description, after what is below. If you cannot (there is no `gh`, or it is not signed in), say exactly what is missing and stop. Use this as the description, exactly as it is written:\n\nIt greets.\n\nTwice.',
		)
		assert.include(
			askForPull("kira/code_one", null, { title: "Greet" }),
			"Give it a description that says what changed and why.",
		)
	})

	it("gives the code host's page for a branch, and a machine's two commands", () => {
		assert.strictEqual(
			compareHref(REPO, "kira/code_one"),
			"https://github.com/acme/web/compare/kira/code_one?expand=1",
		)
		assert.deepStrictEqual(machineCommands("/w/web-code_one", "kira/code_one"), [
			"git -C '/w/web-code_one' push -u origin kira/code_one",
			"(cd '/w/web-code_one' && gh pr create --fill --head kira/code_one)",
		])
	})
})

it("passes the exact machine path and branch to each copied command", () => {
	const path = mkdtempSync(join(realpathSync(tmpdir()), "Zoë's work "))
	const branch = "kira/it's-$HOME"
	try {
		const script = [
			String.raw`git() { printf "%s\n" git "$PWD" "$@"; }`,
			String.raw`gh() { printf "%s\n" gh "$PWD" "$@"; }`,
			...machineCommands(path, branch),
		].join("\n")
		const output = execFileSync("/bin/sh", ["-ec", script], {
			cwd: "/",
			env: { PATH: "" },
			encoding: "utf8",
		})
		assert.deepStrictEqual(output.trimEnd().split("\n"), [
			"git",
			"/",
			"-C",
			path,
			"push",
			"-u",
			"origin",
			branch,
			"gh",
			path,
			"pr",
			"create",
			"--fill",
			"--head",
			branch,
		])
	} finally {
		rmdirSync(path)
	}
})
