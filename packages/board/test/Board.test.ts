import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { PROMPT_TEXT_MOST, PROMPTS_MOST, promptsHeld, promptsText } from "../src/SavedPrompts.ts"
import { backup, restore } from "../src/Backup.ts"
import { DUPLICATE_NEEDS_ORIGINAL } from "../src/Issues.ts"
import { makeBoard } from "../src/Board.ts"
import { cloudOf, CloudText, NO_CLOUD } from "../src/CloudEnvironment.ts"
import { MOST_VAULTS, repoFrom, repoName, vaultsOf } from "../src/Projects.ts"
import { migrate } from "../src/Sql.ts"
import { StarredList } from "../src/Stars.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"
import { makeTrackerImport } from "../src/TrackerImport.ts"
import type { TrackerDocument, TrackerIssue } from "../src/TrackerImport.ts"
import { timedRead } from "./timed.ts"

const ADA = "ada@example.com"
const ada = (at = 1000): Actor => person(ADA, at)
const BEN = "ben@example.com"
const CLAUDE_ID = `agent_${"c".repeat(32)}`
const claude: Actor = { by: "agent_claude", kind: "agent", for: ADA, door: "mcp", at: 2000 }

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}
const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

describe("issues", () => {
	it("files issues with numbers that count up and are never used twice", () => {
		const { issues } = board()
		const first = issues.file({ id: "a", title: "First" }, ada(), "k1")
		const second = issues.file({ id: "b", title: "Second" }, ada(), "k2")
		assert.deepStrictEqual([first.number, second.number], [1, 2])
		assert.strictEqual(first.status, "backlog")
		issues.edit("b", "archived", false, true, ada(), "k3")
		assert.strictEqual(issues.file({ id: "c", title: "Third" }, ada(), "k4").number, 3)
	})

	it("a command sent twice runs once", () => {
		const { issues, pulse } = board()
		const before = pulse()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		const again = issues.file({ id: "a", title: "First" }, ada(), "k1")
		assert.strictEqual(again.number, 1)
		issues.edit("a", "status", "backlog", "todo", ada(), "k2")
		issues.edit("a", "status", "backlog", "todo", ada(), "k2")
		assert.strictEqual(pulse() - before, 2)
	})

	it("refuses an edit made on a value someone has since changed", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		issues.edit("a", "status", "backlog", "todo", ada(), "k2")
		refused("Changed", () => issues.edit("a", "status", "backlog", "done", claude, "k3"))
		assert.strictEqual(issues.get("a")?.status, "todo")
	})

	it("refuses what a field can't hold, and what isn't here", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		refused("BadInput", () => issues.edit("a", "status", "backlog", "nope", ada(), "k2"))
		refused("BadInput", () => issues.edit("a", "title", "First", "  ", ada(), "k3"))
		refused("NotFound", () => issues.edit("zz", "status", "backlog", "todo", ada(), "k5"))
		refused("NotFound", () => issues.edit("a", "assignee", null, "bob@example.com", ada(), "k6"))
		refused("NotFound", () => issues.edit("a", "project", null, "nowhere", ada(), "k7"))
		refused("IdTaken", () => issues.file({ id: "a", title: "Again" }, ada(), "k8"))
	})

	it("an archived issue is frozen until it is restored", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		issues.edit("a", "archived", false, true, ada(), "k2")
		refused("Archived", () => issues.edit("a", "status", "backlog", "todo", ada(), "k3"))
		issues.edit("a", "archived", true, false, ada(), "k4")
		assert.strictEqual(issues.edit("a", "status", "backlog", "todo", ada(), "k5").status, "todo")
	})

	it("lists in the board's order, a page at a time, and counts by status", () => {
		const { issues } = board()
		const statuses = ["backlog", "in_progress", "todo", "done", "in_progress"] as const
		statuses.forEach((status, index) =>
			issues.file({ id: `t${index}`, title: `Issue ${index}`, status }, ada(), `k${index}`),
		)
		const first = issues.list({}, { order: "board", take: 3 })
		assert.deepStrictEqual(
			first.entries.map((issue) => issue.number),
			[5, 2, 3],
		)
		assert.isNotNull(first.cursor)
		const rest = issues.list({}, { order: "board", take: 3, after: first.cursor ?? "" })
		assert.deepStrictEqual(
			rest.entries.map((issue) => issue.number),
			[1, 4],
		)
		assert.isNull(rest.cursor)
		assert.deepStrictEqual(issues.counts({}), { backlog: 1, in_progress: 2, todo: 1, done: 1 })
		assert.deepStrictEqual(issues.counts({ statuses: ["done"] }), { done: 1 })
	})

	it("finds issues by words of the title, short words, and any key", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "Fix the login page" }, ada(), "k1")
		issues.file({ id: "b", title: "Write the UI docs" }, ada(), "k2")
		const found = (text: string) => issues.list({ text }, { take: 10 }).entries.map((t) => t.id)
		assert.deepStrictEqual(found("login"), ["a"])
		assert.deepStrictEqual(found("the docs"), ["b"])
		assert.deepStrictEqual(found("UI"), ["b"])
		assert.deepStrictEqual(found("100%"), [])
		assert.deepStrictEqual(found("KIR-2"), ["b"])
		assert.deepStrictEqual(found("old-1"), ["a"])
		issues.edit("a", "title", "Fix the login page", "Fix sign-in", ada(), "k3")
		assert.deepStrictEqual(found("login"), [])
		assert.deepStrictEqual(found("sign-in"), ["a"])
	})

	it("imports keep their numbers, add nothing twice, and one bad row costs the others nothing", () => {
		const { issues } = board()
		const imported = (id: string, number: number) =>
			issues.import({ id, number, title: `Old ${number}`, filedAt: 5 }, ada(), `import-${id}`)
		assert.isTrue(imported("x12", 12).added)
		assert.isFalse(imported("x12", 12).added)
		refused("IdTaken", () => imported("y12", 12))
		assert.strictEqual(imported("x7", 7).issue.number, 7)
		assert.strictEqual(issues.get("x7")?.createdAt, 5)
		assert.strictEqual(issues.file({ id: "new", title: "New" }, ada(), "k1").number, 13)
	})

	it("holds a hundred thousand issues and still reads a page fast", () => {
		const sql = memory()
		const { issues } = makeBoard(sql)
		sql.atomically(() => {
			for (let index = 0; index < 100_000; index++) {
				sql.run(
					"INSERT INTO issues (id, number, title, description, status, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'none', 0, 0)",
					`t${index}`,
					index + 1,
					`Issue about thing ${index}`,
					// descriptions are searched too, so every row carries one
					`Open the page, sign in, then press button ${index} and watch what happens.`,
					index % 3 === 0 ? "done" : "todo",
				)
			}
		})
		assert.isBelow(
			timedRead(() => issues.list({}, { order: "board", take: 100 })),
			50,
		)
		assert.isBelow(
			timedRead(() => issues.counts({})),
			100,
		)
		assert.isBelow(
			timedRead(() => issues.list({ text: "thing 99999" }, { take: 10 })),
			200,
		)
		// a word in every description: the worst case, all 100,000 match
		assert.isBelow(
			timedRead(() => issues.list({ text: "button" }, { take: 10 })),
			400,
		)
	})
})

describe("projects", () => {
	it("keeps where its code is: a repository's whole address, set and taken away, told in its history", () => {
		const { projects, history } = board()
		projects.create({ id: "p1", title: "Launch" }, ada(1), "k1")
		assert.strictEqual(projects.get("p1")?.repo, null)
		const REPO = "https://github.com/acme/api"
		assert.strictEqual(projects.edit("p1", "repo", null, REPO, ada(2), "k2").repo, REPO)
		// lists carry it, for a screen that starts a session in the project
		assert.strictEqual(projects.list({}, { take: 10 }).entries[0]?.repo, REPO)
		// nothing but a repository's address: not a part of one, another site, or one with more on it
		for (const not of [
			"acme/api",
			"https://github.com/acme",
			"https://github.com/acme/api/tree/main",
			"https://github.com/acme/api.git",
			"https://github.com/acme/..",
			"http://github.com/acme/api",
			"https://github.com.evil.example/acme/api",
			"https://token@github.com/acme/api",
			"https://github.com/acme/api?x=1",
			"https://github.com/acme/api ",
		]) {
			refused("BadInput", () => projects.edit("p1", "repo", REPO, not, ada(3), `bad:${not}`))
		}
		assert.strictEqual(projects.get("p1")?.repo, REPO)
		assert.strictEqual(projects.edit("p1", "repo", REPO, null, ada(4), "k4").repo, null)
		assert.deepStrictEqual(
			history("project", "p1")
				.filter((line) => line.field === "repo")
				.map((line) => [line.was, line.now]),
			[
				[null, REPO],
				[REPO, null],
			],
		)
		// what a person pastes is tidied to it; what is not one stays not one
		assert.strictEqual(repoFrom(" https://github.com/acme/api.git/ "), REPO)
		for (const pasted of [
			"github.com/acme/api",
			"git@github.com:acme/api.git",
			"https://github.com/acme/api/tree/main",
			"http://github.com/acme/api",
			"https://www.github.com/acme/api?tab=readme",
		]) {
			assert.strictEqual(repoFrom(pasted), REPO)
		}
		assert.strictEqual(repoFrom("https://github.com.example.com/acme/api"), undefined)
		assert.strictEqual(repoName(REPO), "acme/api")
	})

	it("a workspace from before projects had a repository keeps its projects, with none", () => {
		const sql = unmigrated()
		const at = MIGRATIONS.findIndex((migration) =>
			migration.includes("ALTER TABLE projects ADD COLUMN repo"),
		)
		migrate(sql, MIGRATIONS.slice(0, at))
		sql.run(
			"INSERT INTO projects (id, title, status, priority, created_at, updated_at) VALUES ('p1', 'Launch', 'started', 'none', 1, 1)",
		)
		const { projects } = makeBoard(sql)
		assert.deepStrictEqual([projects.get("p1")?.title, projects.get("p1")?.repo], ["Launch", null])
	})

	it("says how many hours a coding session of it may work: any member, one to 72, undone like any change", () => {
		const made = board()
		const { projects, people, history } = made
		people.invite(BEN, ada(1))
		people.join(BEN, "Ben", person(BEN, 2))
		projects.create({ id: "p1", title: "Launch" }, ada(3), "k1")
		// none set is the standard hour
		assert.isNull(projects.get("p1")?.session_hours ?? null)
		assert.strictEqual(
			projects.edit("p1", "session_hours", null, 8, person(BEN, 4), "h1").session_hours,
			8,
		)
		refused("BadInput", () => projects.edit("p1", "session_hours", 8, 0, ada(5), "h2"))
		refused("BadInput", () => projects.edit("p1", "session_hours", 8, 73, ada(6), "h3"))
		const [line] = history("project", "p1").filter((each) => each.field === "session_hours")
		made.undo(line?.seq ?? 0, ada(7), "h4")
		assert.isNull(projects.get("p1")?.session_hours ?? null)
	})

	it("keeps its saved prompts in one field: checked, undone like any change, and left alone when unreadable", () => {
		const sql = memory()
		const { projects, history, undo } = makeBoard(sql)
		projects.create({ id: "p1", title: "Launch" }, ada(3), "k1")
		const one = promptsText([{ name: "Tidy up", text: "Remove what is unused." }])
		assert.deepStrictEqual(
			promptsHeld(projects.edit("p1", "prompts", null, one, ada(4), "e1").prompts),
			{
				_tag: "Held",
				prompts: [{ name: "Tidy up", text: "Remove what is unused." }],
			},
		)
		const twice = JSON.stringify([
			{ name: "Tidy", text: "a" },
			{ name: "tidy", text: "b" },
		])
		const many = promptsText(
			Array.from({ length: PROMPTS_MOST + 1 }, (_, at) => ({ name: `p${at}`, text: "a" })),
		)
		const long = promptsText([{ name: "Long", text: "a".repeat(PROMPT_TEXT_MOST + 1) }])
		for (const [at, bad] of [twice, many, long, "[]", "not json"].entries()) {
			refused("BadInput", () => projects.edit("p1", "prompts", one, bad, ada(5), `b${at}`))
		}
		// lists leave them out: a page of projects stays small
		assert.notProperty(projects.list({}, { take: 10 }).entries[0], "prompts")
		const [line] = history("project", "p1").filter((each) => each.field === "prompts")
		undo(line?.seq ?? 0, ada(6), "u1")
		assert.isNull(projects.get("p1")?.prompts)
		// what this build can't read: the project still reads, and a page that saw none can't replace it
		sql.run("UPDATE projects SET prompts = '{\"v\":2}' WHERE id = 'p1'")
		assert.deepStrictEqual(promptsHeld(projects.get("p1")?.prompts), { _tag: "Unreadable" })
		refused("Changed", () => projects.edit("p1", "prompts", null, one, ada(7), "e2"))
		assert.strictEqual(projects.get("p1")?.prompts, '{"v":2}')
	})

	it("keeps a project's cloud environment under the same rule as its secrets: its lead's, a value that reads, undone as one", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		const { projects, people, history } = made
		people.invite(BEN, ada(1))
		people.join(BEN, "Ben", person(BEN, 2))
		projects.create({ id: "p1", title: "Launch" }, ada(3), "k1")
		const ben = (at: number) => person(BEN, at)
		const stored = (env: string, apt: ReadonlyArray<string> = []) =>
			Schema.encodeSync(CloudText)({ cloud: { ...NO_CLOUD, apt }, env })
		assert.strictEqual(projects.get("p1")?.cloud, null)
		// the maker sets it while it has no lead; a bot, never
		refused("PeopleOnly", () =>
			projects.edit("p1", "cloud", null, stored("env_1"), { ...claude, for: ADA }, "c0"),
		)
		assert.strictEqual(
			projects.edit("p1", "cloud", null, stored("env_1", ["jq"]), ada(4), "c1").cloud,
			stored("env_1", ["jq"]),
		)
		// it gives its sessions something now: the lead is the lead's to change, and then only the lead sets it
		refused("NotYours", () => projects.edit("p1", "lead", null, BEN, ben(5), "c2"))
		// text that does not read is no value of it
		refused("BadInput", () =>
			projects.edit("p1", "cloud", stored("env_1", ["jq"]), "not json", ada(6), "c3"),
		)
		refused("BadInput", () =>
			projects.edit("p1", "cloud", stored("env_1", ["jq"]), '{"cloud":{},"env":"e"}', ada(6), "c4"),
		)
		// a change and its environment are one line of history, and undo puts back both
		projects.edit(
			"p1",
			"cloud",
			stored("env_1", ["jq"]),
			stored("env_2", ["jq", "git"]),
			ada(7),
			"c5",
		)
		const lines = history("project", "p1").filter((each) => each.field === "cloud")
		made.undo(lines.at(-1)?.seq ?? 0, ada(8), "c6")
		assert.strictEqual(projects.get("p1")?.cloud, stored("env_1", ["jq"]))
		// a list does not carry the script and packages; the project does
		assert.notProperty(projects.list({}, { take: 10 }).entries[0] ?? {}, "cloud")
		// a value this build can't read: the project still reads, it says so, and a save made by a
		// page that saw none can't replace it
		sql.run("UPDATE projects SET cloud = '{\"v\":2}' WHERE id = 'p1'")
		assert.deepStrictEqual(cloudOf(projects.get("p1")?.cloud), { _tag: "Unreadable" })
		refused("Changed", () => projects.edit("p1", "cloud", null, stored("env_9"), ada(9), "c7"))
		assert.strictEqual(projects.get("p1")?.cloud, '{"v":2}')
	})

	it("says where its sessions run and the secrets they get: only its lead, or with none whoever made it", () => {
		const made = board()
		const { projects, people, history } = made
		people.invite(BEN, ada(1))
		people.join(BEN, "Ben", person(BEN, 2))
		projects.create({ id: "p1", title: "Launch" }, ada(3), "k1")
		const ben = (at: number) => person(BEN, at)
		// no lead: the one who made it sets them, nobody else, and never a bot
		assert.strictEqual(
			projects.edit("p1", "environment", null, "env_node", ada(4), "k2").environment,
			"env_node",
		)
		refused("NotYours", () => projects.edit("p1", "vaults", null, "vault_gh", ben(5), "k3"))
		refused("PeopleOnly", () =>
			projects.edit("p1", "vaults", null, "vault_gh", { ...claude, for: ADA }, "k4"),
		)
		// with a lead, the lead and only the lead
		projects.edit("p1", "lead", null, BEN, ada(6), "k5")
		refused("NotYours", () => projects.edit("p1", "vaults", null, "vault_gh", ada(7), "k6"))
		assert.strictEqual(
			projects.edit("p1", "vaults", null, "vault_gh vault_npm", ben(8), "k7").vaults,
			"vault_gh vault_npm",
		)
		assert.deepStrictEqual(vaultsOf(projects.get("p1")?.vaults ?? null), ["vault_gh", "vault_npm"])
		// nor can anyone else put a change of them back
		const [line] = history("project", "p1").filter((each) => each.field === "vaults")
		refused("NotYours", () => made.undo(line?.seq ?? 0, ada(9), "k8"))
		// nor make themselves its lead to get at them: once it gives its sessions anything, the lead is the lead's to change
		refused("NotYours", () => projects.edit("p1", "lead", BEN, ADA, ada(9), "k8b"))
		assert.strictEqual(projects.get("p1")?.lead, BEN)
		// every other field stays any member's
		assert.strictEqual(
			projects.edit("p1", "priority", "none", "high", ada(10), "k9").priority,
			"high",
		)
		// a project that gives its sessions nothing: its lead stays any member's, as before
		projects.create({ id: "p2", title: "Billing" }, ada(12), "k10")
		assert.strictEqual(projects.edit("p2", "lead", null, BEN, ben(13), "k11").lead, BEN)
		// ids as the host gives them, each once, and not too many
		for (const [field, not] of [
			["environment", "env node"],
			["environment", ""],
			["vaults", "vault_gh  vault_npm"],
			["vaults", "vault_gh vault_gh"],
			["vaults", "vault_gh,vault_npm"],
			["vaults", Array.from({ length: MOST_VAULTS + 1 }, (_, n) => `v${n}`).join(" ")],
		] as const) {
			refused("BadInput", () =>
				projects.edit("p1", field, null, not, ben(11), `bad:${field}:${not}`),
			)
		}
		// lists carry them, by id, for a screen that edits a project from a list
		assert.strictEqual(
			projects.list({}, { take: 10 }).entries.find((each) => each.id === "p1")?.vaults,
			"vault_gh vault_npm",
		)
	})

	it("a workspace from before projects had an environment keeps its projects, with none", () => {
		const sql = unmigrated()
		const at = MIGRATIONS.findIndex((migration) =>
			migration.includes("ALTER TABLE projects ADD COLUMN environment"),
		)
		migrate(sql, MIGRATIONS.slice(0, at))
		sql.run(
			"INSERT INTO projects (id, title, status, priority, created_at, updated_at) VALUES ('p1', 'Launch', 'started', 'none', 1, 1)",
		)
		const { projects } = makeBoard(sql)
		assert.deepStrictEqual(
			[projects.get("p1")?.environment, projects.get("p1")?.vaults],
			[null, null],
		)
	})

	it("lists projects with their issues counted, found by name, words and ids", () => {
		const { issues, projects } = board()
		projects.create({ id: "p1", title: "Launch Site" }, ada(1), "k1")
		projects.create({ id: "p2", title: "Billing" }, ada(2), "k2")
		issues.file({ id: "a", title: "One", project: "p1", status: "done" }, ada(), "k3")
		issues.file({ id: "b", title: "Two", project: "p1" }, ada(), "k4")
		issues.file({ id: "c", title: "Three", project: "p1", status: "canceled" }, ada(), "k5")
		const all = projects.list({}, { take: 10 }).entries
		assert.deepStrictEqual(
			all.map(({ id, issues: total, done }) => ({ id, total, done })),
			[
				{ id: "p2", total: 0, done: 0 },
				{ id: "p1", total: 2, done: 1 },
			],
		)
		const ids = (filter: Parameters<typeof projects.list>[0]) =>
			projects.list(filter, { take: 10 }).entries.map((project) => project.id)
		assert.deepStrictEqual(ids({ name: " launch site " }), ["p1"])
		assert.deepStrictEqual(ids({ name: "p2" }), ["p2"])
		assert.deepStrictEqual(ids({ text: "bill" }), ["p2"])
		assert.deepStrictEqual(ids({ ids: ["p1", "nope"] }), ["p1"])
		assert.strictEqual(
			issues.list({ project: "p1" }, { take: 1 }).entries[0]?.projectTitle,
			"Launch Site",
		)
		const page = projects.list({}, { take: 1 })
		assert.deepStrictEqual(
			projects.list({}, { take: 1, after: page.cursor ?? "" }).entries.map((p) => p.id),
			["p1"],
		)
	})

	it("keeps live projects' names apart, and a project's start on or before its target", () => {
		const { projects, history } = board()
		projects.create(
			{ id: "p1", title: "Launch", start: 20_270_101, target: 20_270_301 },
			ada(),
			"k1",
		)
		refused("NameTaken", () => projects.create({ id: "p2", title: "launch" }, ada(), "k2"))
		projects.create({ id: "p2", title: "Billing" }, ada(), "k3")
		refused("NameTaken", () => projects.edit("p2", "title", "Billing", "LAUNCH", ada(), "k4"))
		projects.edit("p1", "archived", false, true, ada(), "k5")
		projects.edit("p2", "title", "Billing", "Launch", ada(), "k6")
		refused("NameTaken", () => projects.edit("p1", "archived", true, false, ada(), "k7"))
		const moved = projects.edit("p2", "target", null, 20_270_301, ada(), "k8")
		assert.deepStrictEqual([moved.start, moved.target], [null, 20_270_301])
		projects.edit("p2", "start", null, 20_270_201, ada(), "k9")
		const later = projects.edit("p2", "start", 20_270_201, 20_270_401, ada(), "k10")
		assert.deepStrictEqual([later.start, later.target], [20_270_401, 20_270_401])
		const earlier = projects.edit("p2", "target", 20_270_401, 20_270_115, ada(), "k11")
		assert.deepStrictEqual([earlier.start, earlier.target], [20_270_115, 20_270_115])
		// a date taken along says which pick took it, so its line reads as that pick's, not a second act
		assert.deepStrictEqual(
			history("project", "p2")
				.slice(-4)
				.map((line) => [line.field, line.now, line.along]),
			[
				["target", 20_270_401, "start"],
				["start", 20_270_401, null],
				["start", 20_270_115, "target"],
				["target", 20_270_115, null],
			],
		)
	})

	it("purges only an archived project that holds no issue, and only for a person", () => {
		const { issues, projects, history } = board()
		projects.create({ id: "p1", title: "Secret plan", description: "Do not tell" }, ada(), "k1")
		issues.file({ id: "a", title: "One", project: "p1" }, ada(), "k2")
		refused("NotArchived", () => projects.purge("p1", ada(), "k3"))
		projects.edit("p1", "archived", false, true, ada(), "k4")
		refused("HasChildren", () => projects.purge("p1", ada(), "k5"))
		issues.edit("a", "project", "p1", null, ada(), "k6")
		refused("PeopleOnly", () => projects.purge("p1", claude, "k7"))
		projects.purge("p1", ada(), "k8")
		assert.isUndefined(projects.get("p1"))
		assert.deepStrictEqual(
			projects.list({ archived: true, text: "Secret" }, { take: 5 }).entries,
			[],
		)
		const lines = history("project", "p1")
		assert.deepStrictEqual(
			lines.map((line) => line.field),
			["created", "archived", "purged"],
		)
		assert.notInclude(JSON.stringify(lines), "Secret")
		assert.notInclude(JSON.stringify(history("issue", "a")), "Secret")
	})
})

describe("history and undo", () => {
	it("keeps who changed what, and for whom", () => {
		const { issues, history } = board()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		issues.edit("a", "status", "backlog", "todo", claude, "k2")
		assert.deepStrictEqual(
			history("issue", "a").map((line) => [line.field, line.was, line.by, line.kind, line.for]),
			[
				["created", null, ADA, "person", ADA],
				["status", "backlog", "agent_claude", "agent", ADA],
			],
		)
	})

	it("undoes a change, undoes the undo, and never overwrites a newer change", () => {
		const { issues, undo, history } = board()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		issues.edit("a", "status", "backlog", "todo", ada(), "k2")
		undo(2, ada(), "k3")
		assert.strictEqual(issues.get("a")?.status, "backlog")
		assert.strictEqual(history("issue", "a").at(-1)?.undoes, 2)
		undo(3, ada(), "k4")
		assert.strictEqual(issues.get("a")?.status, "todo")
		issues.edit("a", "status", "todo", "done", claude, "k5")
		refused("Changed", () => undo(4, ada(), "k6"))
		assert.strictEqual(issues.get("a")?.status, "done")
		assert.deepStrictEqual(undo(5, ada(), "k7"), undo(5, ada(), "k7"))
	})

	// KIR-1060: the second undo read "Someone changed this since you last saw it", and nobody had
	it("says a change undone already is, when it is undone again", () => {
		const { issues, undo } = board()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		issues.edit("a", "status", "backlog", "todo", ada(), "k2")
		undo(2, ada(), "k3")
		try {
			undo(2, ada(), "k4")
			assert.fail("expected a refusal")
		} catch (error) {
			assert.isTrue(isRefused(error))
			assert.strictEqual(isRefused(error) ? error.tag : "", "Changed")
			assert.include(isRefused(error) ? error.message : "", "undone already")
		}
		// its undo undone, it can be undone again
		undo(3, ada(), "k5")
		undo(2, ada(), "k6")
		assert.strictEqual(issues.get("a")?.status, "backlog")
	})

	it("undoes a filing by archiving, and an archive by restoring", () => {
		const { issues, undo } = board()
		issues.file({ id: "a", title: "First" }, ada(), "k1")
		undo(1, ada(), "k2")
		assert.isTrue(issues.get("a")?.archived)
		undo(2, ada(), "k3")
		assert.isFalse(issues.get("a")?.archived)
		refused("NotFound", () => undo(99, ada(), "k4"))
	})

	it("sets an issue's due day, clears it, and undoes each like any other field", () => {
		const { issues, undo, history } = board()
		assert.isNull(issues.file({ id: "a", title: "First" }, ada(), "k1").due)
		assert.strictEqual(issues.edit("a", "due", null, 20_261_231, ada(), "k2").due, 20_261_231)
		refused("BadInput", () => issues.edit("a", "due", 20_261_231, 31, ada(), "k3"))
		refused("Changed", () => issues.edit("a", "due", null, 20_270_101, ada(), "k4"))
		assert.isNull(issues.edit("a", "due", 20_261_231, null, claude, "k5").due)
		assert.deepStrictEqual(
			history("issue", "a")
				.slice(1)
				.map((line) => [line.field, line.was, line.now, line.by]),
			[
				["due", null, 20_261_231, ADA],
				["due", 20_261_231, null, "agent_claude"],
			],
		)
		undo(3, ada(), "k6")
		assert.strictEqual(issues.get("a")?.due, 20_261_231)
		issues.edit("a", "due", 20_261_231, 20_270_101, ada(), "k7")
		refused("Changed", () => undo(2, ada(), "k8"))
		assert.strictEqual(issues.get("a")?.due, 20_270_101)
	})

	it("files an issue with a due day, and lists it with that day", () => {
		const { issues } = board()
		assert.strictEqual(
			issues.file({ id: "a", title: "First", due: 20_270_115 }, ada(), "k1").due,
			20_270_115,
		)
		assert.strictEqual(issues.list({}, { take: 5 }).entries[0]?.due, 20_270_115)
	})
})

/** A board with Claude connected for Ada, and one issue. */
const withBot = () => {
	const made = board()
	made.bots.connect(CLAUDE_ID, "Claude", ada())
	made.issues.file({ id: "t", title: "Write the docs" }, ada(), "k0")
	return made
}

describe("delegating", () => {
	it("an unassigned issue delegated is assigned to who delegated, and undo leaves them on it", () => {
		const { issues, history, undo } = withBot()
		issues.edit("t", "delegate", null, CLAUDE_ID, ada(), "d1")
		assert.include(issues.get("t"), { assignee: ADA, delegate: CLAUDE_ID })
		// a retry with the same key writes nothing more
		const lines = history("issue", "t").length
		issues.edit("t", "delegate", null, CLAUDE_ID, ada(), "d1")
		assert.strictEqual(history("issue", "t").length, lines)
		// undo puts back only the delegate
		const last = history("issue", "t").at(-1)
		assert.strictEqual(last?.field, "delegate")
		undo(last?.seq ?? 0, ada(), "u1")
		assert.include(issues.get("t"), { assignee: ADA, delegate: null })
	})

	it("a bot can't be assigned, and only a connected bot can be named", () => {
		const { issues, bots } = withBot()
		// a bot's id isn't an email: the assignee is always a person
		refused("BadInput", () => issues.edit("t", "assignee", null, CLAUDE_ID, ada(), "a1"))
		refused("NotFound", () =>
			issues.edit("t", "delegate", null, `agent_${"e".repeat(32)}`, ada(), "a2"),
		)
		issues.edit("t", "delegate", null, CLAUDE_ID, ada(), "a3")
		bots.disconnect(CLAUDE_ID, ada())
		// the delegation stays, and can still be cleared, though not set again
		assert.strictEqual(issues.get("t")?.delegate, CLAUDE_ID)
		issues.edit("t", "delegate", CLAUDE_ID, null, ada(), "a4")
		refused("NotFound", () => issues.edit("t", "delegate", null, CLAUDE_ID, ada(), "a5"))
	})

	it("lists what a bot is doing, and what no bot is", () => {
		const { issues } = withBot()
		issues.file({ id: "u", title: "Other" }, ada(), "k1")
		issues.edit("t", "delegate", null, CLAUDE_ID, ada(), "d1")
		const ids = (delegate: string | null) =>
			issues.list({ delegate }, { take: 10 }).entries.map((issue) => issue.id)
		assert.deepStrictEqual(ids(CLAUDE_ID), ["t"])
		assert.deepStrictEqual(ids(null), ["u"])
	})
})

describe("searching everything", () => {
	it("finds a doc by its title and by its text, the newest first, and a comment on one", () => {
		const { docs, messages, search } = board()
		docs.create({ id: "old", title: "Rollout plan", text: "Start with the canary." }, ada(10), "k1")
		docs.create(
			{ id: "new", title: "Notes", text: "The canary sang at the rollout." },
			ada(20),
			"k2",
		)
		docs.create({ id: "away", title: "Rollout, old", text: "" }, ada(30), "k3")
		docs.create({ id: "screen", kind: "design", title: "Rollout screen" }, ada(35), "k6")
		docs.edit("away", "archived", false, true, ada(31), "k4")
		messages.post({ id: "m", homeType: "doc", home: "old", body: "Which canary?" }, ada(40), "k5")
		const found = (text: string) => search(text, 10, ADA).docs.map((doc) => doc.id)
		// a design file is found by its title, among the docs; titles that start with the word
		// first, and the archived doc last
		assert.deepStrictEqual(found("rollout"), ["screen", "old", "new", "away"])
		assert.deepStrictEqual(found("canary"), ["new", "old"])
		assert.deepStrictEqual(found("plan"), ["old"])
		assert.deepStrictEqual(search("rollout", 1, ADA).docs.length, 1)
		// a number names an issue, and no words name nothing
		assert.deepStrictEqual([found("KIR-1"), found("  ")], [[], []])
		// a word with letters and digits that is not this workspace's key is a word: a build, a
		// quarter, a ticket somewhere else
		docs.create({ id: "q3", title: "Q3 goals v2", text: "Ship build T88887." }, ada(36), "k7")
		messages.post(
			{ id: "m3", homeType: "doc", home: "q3", body: "Did T88887 pass?" },
			ada(41),
			"k8",
		)
		assert.deepStrictEqual([found("Q3"), found("T88887"), found("v2")], [["q3"], ["q3"], ["q3"]])
		assert.deepStrictEqual(
			search("T88887", 10, ADA).messages.map((message) => message.id),
			["m3"],
		)
		// a number is words too: the doc that holds them is found
		assert.deepStrictEqual(found("88887"), ["q3"])
		// a comment on a doc says where it was made
		assert.include(search("which", 10, ADA).messages[0], {
			homeType: "doc",
			home: "old",
			homeTitle: "Rollout plan",
			homeNumber: null,
		})
	})

	it("finds an issue by its description, its key, a project by name and a message by its words", () => {
		const { issues, projects, messages, search } = board()
		projects.create({ id: "p", title: "Launch Site" }, ada(), "k1")
		issues.file({ id: "t", title: "Fix login", project: "p" }, ada(), "k2")
		issues.edit("t", "description", "", "The cookie expires at midnight", ada(), "k3")
		messages.post(
			{ id: "m", homeType: "issue", home: "t", body: "Saw it on Safari too" },
			ada(),
			"k4",
		)
		messages.post(
			{ id: "n", homeType: "project", home: "p", body: "Safari ships Tuesday" },
			ada(),
			"k5",
		)
		const ids = (text: string) => {
			const found = search(text, 10, ADA)
			return {
				issues: found.issues.map((issue) => issue.id),
				projects: found.projects.map((project) => project.id),
				messages: found.messages.map((message) => message.id),
			}
		}
		assert.deepStrictEqual(ids("cookie"), { issues: ["t"], projects: [], messages: [] })
		// A word shorter than the index's three letters is looked for with LIKE, over
		// the same text the index holds: an issue's title and description, a message's body.
		assert.deepStrictEqual(ids("at").issues, ["t"])
		assert.deepStrictEqual(ids("on").messages, ["m"])
		assert.deepStrictEqual(ids("KIR-1"), { issues: ["t"], projects: [], messages: [] })
		assert.deepStrictEqual(ids("launch").projects, ["p"])
		assert.deepStrictEqual(ids("safari").messages, ["n", "m"])
		const [found] = search("tuesday", 10, ADA).messages
		assert.include(found, { homeTitle: "Launch Site", homeNumber: null })
		assert.include(search("too", 10, ADA).messages[0], { homeTitle: "Fix login", homeNumber: 1 })
		// edited words are found, and the old ones no longer
		messages.edit("m", "body", "Saw it on Safari too", "Seen in Firefox", ada(), "k6")
		assert.deepStrictEqual(ids("safari").messages, ["n"])
		assert.deepStrictEqual(ids("firefox").messages, ["m"])
		// retracted: not found. On an archived issue: found, and said to be on an archived one, as the
		// archived issue itself is
		messages.edit("n", "archived", false, true, ada(), "k7")
		assert.deepStrictEqual(
			search("firefox", 10, ADA).messages.map((message) => [message.id, message.homeArchived]),
			[["m", false]],
		)
		issues.edit("t", "archived", false, true, ada(), "k8")
		assert.deepStrictEqual(
			search("firefox", 10, ADA).messages.map((message) => [message.id, message.homeArchived]),
			[["m", true]],
		)
		assert.deepStrictEqual(ids("safari").messages, [])
	})

	it("puts a title that is the words first, an archived one that is just after, then one that starts with them", () => {
		const { issues, projects, docs, search } = board()
		issues.file({ id: "exact", title: "Roadmap" }, ada(1), "k1")
		issues.file({ id: "starts", title: "Roadmap for spring" }, ada(2), "k2")
		issues.file({ id: "holds", title: "Plan the roadmap" }, ada(3), "k3")
		issues.file({ id: "away", title: "Roadmap" }, ada(4), "k4")
		issues.edit("away", "archived", false, true, ada(5), "k5")
		projects.create({ id: "p1", title: "Spring roadmap" }, ada(6), "k6")
		projects.create({ id: "p2", title: "roadmap" }, ada(7), "k7")
		docs.create({ id: "d1", title: "Notes", text: "The roadmap moved." }, ada(8), "k8")
		docs.create({ id: "d2", title: "ROADMAP" }, ada(1), "k9")
		const found = search("roadmap", 10, ADA)
		// newest first among equals, as before; the case of the letters does not matter
		assert.deepStrictEqual(
			found.issues.map((issue) => issue.id),
			// an archived title that is the words stands ahead of what only starts with or holds them
			["exact", "away", "starts", "holds"],
		)
		assert.deepStrictEqual(
			found.projects.map((project) => project.id),
			["p2", "p1"],
		)
		assert.deepStrictEqual(
			found.docs.map((doc) => doc.id),
			["d2", "d1"],
		)
		// read past the few shown: the exact title is kept though newer issues only hold the word
		for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
			issues.file({ id: `n${n}`, title: `More roadmap ${n}` }, ada(20 + n), `n${n}`)
		}
		assert.deepStrictEqual(
			search("roadmap", 2, ADA).issues.map((issue) => issue.id),
			["exact", "away"],
		)
	})

	it("puts the issue a number or key names first, and drops nothing else that holds it", () => {
		const { issues, messages, search } = board()
		issues.file({ id: "a", title: "Login fails" }, ada(), "k1")
		issues.file({ id: "b", title: "Follows KIR-1 and the 2026 plan" }, ada(), "k2")
		issues.file({ id: "c", title: "Status 404 on the board" }, ada(), "k3")
		messages.post(
			{ id: "m", homeType: "issue", home: "a", body: "Got a 404 here too" },
			ada(),
			"k4",
		)
		messages.post(
			{ id: "n", homeType: "issue", home: "b", body: "Fine since KIR-1 shipped" },
			ada(),
			"k5",
		)
		const ids = (text: string) => {
			const found = search(text, 10, ADA)
			return {
				issues: found.issues.map((issue) => issue.id),
				messages: found.messages.map((message) => message.id),
			}
		}
		// no issue numbered 404: what holds 404 is found
		assert.deepStrictEqual(ids("404"), { issues: ["c"], messages: ["m"] })
		// this workspace's key: that issue first, then what names it
		assert.deepStrictEqual(ids("KIR-1"), { issues: ["a", "b"], messages: ["n"] })
		assert.deepStrictEqual(ids("kir-1").issues, ["a", "b"])
		// a bare number: the issue with it first, then what holds it
		assert.deepStrictEqual(ids("2026").issues, ["b"])
		assert.deepStrictEqual(ids("3").issues[0], "c")
		// more issues hold the number than a page takes: the one it names is still first, and the
		// page is no longer than asked
		for (const at of [5, 6, 7]) {
			issues.file({ id: `n${at}`, title: `Note 1.${at}` }, ada(), `kn${at}`)
		}
		const page = search("1", 2, ADA).issues.map((issue) => issue.id)
		assert.deepStrictEqual([page.length, page[0]], [2, "a"])
	})

	it("filters the issue list by a key or number and by what holds it", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "Login fails" }, ada(), "k1")
		issues.file({ id: "b", title: "Q3 goals" }, ada(), "k2")
		issues.file({ id: "c", title: "Ship build T88887" }, ada(), "k3")
		const listed = (text: string) =>
			issues
				.list({ text }, { take: 10 })
				.entries.map((issue) => issue.id)
				.toSorted()
		assert.deepStrictEqual(listed("Q3"), ["b", "c"])
		assert.deepStrictEqual(listed("T88887"), ["c"])
		assert.deepStrictEqual(listed("KIR-1"), ["a"])
	})

	// the personal Issues page's tabs: what I filed, what I follow, what I have been in
	it("lists the issues a person filed, follows, or touched", () => {
		const made = makeBoard(memory())
		const { issues, messages, notices } = made
		made.people.join(ADA, "Ada", ada(1))
		made.people.invite(BEN, ada(1))
		made.people.join(BEN, "Ben", person(BEN, 1))
		issues.file({ id: "a", title: "Ada's" }, ada(2), "k1")
		issues.file({ id: "b", title: "Ben's" }, person(BEN, 3), "k2")
		issues.file({ id: "c", title: "Ben's, Ada wrote in" }, person(BEN, 4), "k3")
		messages.post({ id: "m", homeType: "issue", home: "c", body: "hello" }, ada(5), "k4")
		issues.edit("b", "title", "Ben's", "Ben's again", ada(6), "k5")
		notices.follow("issue", "b", true, ada(7))
		const ids = (filter: Parameters<typeof issues.list>[0]) =>
			issues
				.list(filter, { take: 10 })
				.entries.map((issue) => issue.id)
				.toSorted()
		assert.deepStrictEqual(ids({ createdBy: ADA }), ["a"])
		assert.deepStrictEqual(ids({ createdBy: BEN }), ["b", "c"])
		// followed: the ones she filed, wrote in, or chose to follow
		assert.deepStrictEqual(ids({ followedBy: ADA }), ["a", "b", "c"])
		assert.deepStrictEqual(ids({ followedBy: BEN }), ["b", "c"])
		// touched: filed, changed or written in
		assert.deepStrictEqual(ids({ touchedBy: ADA }), ["a", "b", "c"])
		assert.deepStrictEqual(ids({ touchedBy: BEN }), ["b", "c"])
	})

	it("leaves no words of a purged issue or its thread in the index", () => {
		const sql = memory()
		const { issues, messages, people } = makeBoard(sql)
		people.join(ADA, "Ada", person(ADA, 1))
		issues.file({ id: "t", title: "Rotate hunter2" }, ada(), "k1")
		issues.edit("t", "description", "", "it is hunter2", ada(), "k2")
		messages.post({ id: "m", homeType: "issue", home: "t", body: "pasted hunter2" }, ada(), "k3")
		issues.edit("t", "archived", false, true, ada(), "k4")
		issues.purge("t", ada(), "k5")
		for (const words of ["issue_words", "message_words"]) {
			assert.deepStrictEqual(
				sql.all(`SELECT rowid FROM ${words} WHERE ${words} MATCH '"hunter2"'`),
				[],
			)
		}
	})
})

const issuesLinked = () => {
	const made = board()
	for (const id of ["a", "b", "c"]) {
		made.issues.file({ id, title: `Issue ${id}` }, ada(), `f${id}`)
	}
	made.projects.create({ id: "p", title: "Launch" }, ada(), "fp")
	return made
}
const blocks = (source: string, target: string) =>
	({ sourceType: "issue", source, kind: "blocks", targetType: "issue", target }) as const

/** Third relates to whichever record has the id "same". */
const refs = (type: "issue" | "project") =>
	({
		sourceType: "issue",
		source: "third",
		kind: "refs",
		targetType: type,
		target: "same",
	}) as const

describe("links", () => {
	it("an issue blocks another, which sees it as blocked by; both ways is refused", () => {
		const { links, issues, history } = issuesLinked()
		const before = issues.get("b")
		links.link(blocks("a", "b"), ada(), "l1")
		assert.deepStrictEqual(
			links.of("issue", "b").map((link) => [link.kind, link.direction, link.other.id, link.on]),
			[["blocks", "in", "a", true]],
		)
		// linking changes neither end
		assert.deepStrictEqual(issues.get("b"), before)
		refused("BlockingBothWays", () => links.link(blocks("b", "a"), ada(), "l2"))
		// a longer loop is not looked for
		links.link(blocks("b", "c"), ada(), "l3")
		links.link(blocks("c", "a"), ada(), "l4")
		// a retry with the same key writes nothing more
		const lines = history("link", "issue:a>blocks>issue:b").length
		links.link(blocks("a", "b"), ada(), "l1")
		assert.strictEqual(history("link", "issue:a>blocks>issue:b").length, lines)
	})

	it("unlinking turns it off, linking again turns the same link on, and undo does each", () => {
		const { links, history, undo } = issuesLinked()
		links.link(blocks("a", "b"), ada(), "l1")
		links.unlink(blocks("a", "b"), ada(), "u1")
		assert.isFalse(links.of("issue", "a")[0]?.on)
		refused("NotFound", () => links.unlink(blocks("a", "b"), ada(), "u2"))
		// off, the other way is free; then this way back on is refused
		links.link(blocks("b", "a"), ada(), "l2")
		refused("BlockingBothWays", () => links.link(blocks("a", "b"), ada(), "l3"))
		links.unlink(blocks("b", "a"), ada(), "u3")
		links.link(blocks("a", "b"), ada(), "l4")
		assert.deepStrictEqual(
			links.of("issue", "a").map((link) => [link.id, link.on]),
			[
				["issue:a>blocks>issue:b", true],
				["issue:b>blocks>issue:a", false],
			],
		)
		const last = history("link", "issue:a>blocks>issue:b").at(-1)
		undo(last?.seq ?? 0, ada(), "z1")
		assert.isFalse(links.of("issue", "a")[0]?.on)
	})

	it("refs is one link from either end, between an issue and a project too", () => {
		const { links } = issuesLinked()
		links.link(
			{ sourceType: "issue", source: "b", kind: "refs", targetType: "issue", target: "a" },
			ada(),
			"r1",
		)
		links.link(
			{ sourceType: "issue", source: "a", kind: "refs", targetType: "issue", target: "b" },
			ada(),
			"r2",
		)
		assert.strictEqual(links.of("issue", "a").length, 1)
		links.unlink(
			{ sourceType: "issue", source: "b", kind: "refs", targetType: "issue", target: "a" },
			ada(),
			"r3",
		)
		assert.isFalse(links.of("issue", "a")[0]?.on)
		links.link(
			{ sourceType: "issue", source: "a", kind: "refs", targetType: "project", target: "p" },
			ada(),
			"r4",
		)
		assert.deepStrictEqual(
			links.of("project", "p").map((link) => [link.other.id, link.other.number]),
			[["a", 1]],
		)
	})

	it("tells apart an issue and a project that share an id", () => {
		const { links, issues, projects } = board()
		issues.file({ id: "same", title: "An issue" }, ada(), "f1")
		projects.create({ id: "same", title: "A project" }, ada(), "f2")
		issues.file({ id: "third", title: "Third" }, ada(), "f3")
		links.link(refs("issue"), ada(), "l1")
		links.link(refs("project"), ada(), "l2")
		assert.deepStrictEqual(
			links.of("issue", "third").map((link) => [link.other.type, link.other.title, link.on]),
			[
				["issue", "An issue", true],
				["project", "A project", true],
			],
		)
		links.unlink(refs("project"), ada(), "u1")
		assert.deepStrictEqual(
			links.of("issue", "third").map((link) => link.on),
			[true, false],
		)
	})

	it("refuses a link to itself, a kind its ends can't have, a missing or archived end", () => {
		const { links, issues } = issuesLinked()
		refused("BadInput", () => links.link(blocks("a", "a"), ada(), "x1"))
		refused("BadInput", () =>
			links.link(
				{ sourceType: "issue", source: "a", kind: "blocks", targetType: "project", target: "p" },
				ada(),
				"x2",
			),
		)
		refused("NotFound", () => links.link(blocks("a", "nope"), ada(), "x3"))
		issues.edit("c", "archived", false, true, ada(), "x4")
		refused("Archived", () => links.link(blocks("a", "c"), ada(), "x5"))
	})

	it("shows its lines in both ends' activity, and is erased with a purged end", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.issues.file({ id: "a", title: "A" }, ada(), "fa")
		made.issues.file({ id: "b", title: "B" }, ada(), "fb")
		made.links.link(blocks("a", "b"), ada(), "l1")
		made.links.unlink(blocks("a", "b"), ada(), "u1")
		const linkLines = (id: string) =>
			made.activity("issue", id).flatMap((line) => (line.type === "link" ? [line.field] : []))
		assert.deepStrictEqual(linkLines("a"), ["created", "archived"])
		assert.deepStrictEqual(linkLines("b"), ["created", "archived"])
		made.issues.edit("a", "archived", false, true, ada(), "x1")
		made.issues.purge("a", ada(), "x2")
		assert.deepStrictEqual(made.links.of("issue", "b"), [])
		assert.deepStrictEqual(sql.all("SELECT id FROM links"), [])
	})
})

describe("stars", () => {
	it("leave out a star or link whose record isn't there, as a restored backup can carry", () => {
		const sql = memory()
		const { issues, stars, links, people } = makeBoard(sql)
		people.join(ADA, "Ada", person(ADA, 1))
		issues.file({ id: "t", title: "Here" }, ada(), "f1")
		stars.star("issue", "t", ada())
		sql.run(
			"INSERT INTO stars (person, record_type, record, at) VALUES (?, 'issue', 'gone', 5)",
			ADA,
		)
		sql.run(
			`INSERT INTO links (id, source_type, source, kind, target_type, target, created_at, updated_at)
			VALUES ('issue:t>refs>issue:gone', 'issue', 't', 'refs', 'issue', 'gone', 5, 5)`,
		)
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => star.id),
			["t"],
		)
		assert.deepStrictEqual(links.of("issue", "t"), [])
	})

	it("may join: the first to sign in, an invitation until it runs out, never a stranger", () => {
		assert.strictEqual(makeBoard(memory()).people.mayJoin(BEN, 1), true)
		const { people } = board()
		assert.strictEqual(people.mayJoin(ADA, 1), true)
		assert.strictEqual(people.mayJoin(BEN, 1), false)
		people.invite(BEN, person("ada@example.com", 10))
		assert.strictEqual(people.mayJoin(BEN, 10 + 7 * 86_400_000 - 1), true)
		assert.strictEqual(people.mayJoin(BEN, 10 + 7 * 86_400_000), false)
	})

	it("are each person's own, listed in the order starred, and go with a purged record", () => {
		const { issues, projects, stars, people } = board()
		people.invite(BEN, person("ada@example.com", 1))
		people.join(BEN, "Ben", person(BEN, 1))
		issues.file({ id: "t", title: "Fix login" }, ada(), "f1")
		projects.create({ id: "p", title: "Launch" }, ada(), "f2")
		stars.star("project", "p", ada())
		stars.star("issue", "t", ada())
		stars.star("issue", "t", ada())
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => [star.type, star.title, star.number]),
			[
				["project", "Launch", null],
				["issue", "Fix login", 1],
			],
		)
		// Ben never sees Ada's
		assert.deepStrictEqual(stars.of(BEN), [])
		stars.star("issue", "t", person(BEN, 2))
		stars.unstar("issue", "t", ada())
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => star.id),
			["p"],
		)
		assert.deepStrictEqual(
			stars.of(BEN).map((star) => star.id),
			["t"],
		)
		refused("NotFound", () => stars.star("issue", "nope", ada()))
		refused("PeopleOnly", () => stars.star("issue", "t", claude))
		issues.edit("t", "archived", false, true, ada(), "a1")
		issues.purge("t", ada(), "a2")
		assert.deepStrictEqual(stars.of(BEN), [])
	})
})

describe("a starred doc", () => {
	it("is listed by its title, put away with its doc, and gone with a purged one", () => {
		const { docs, stars } = board()
		docs.create({ id: "top", title: "Handbook", text: "" }, ada(), "d1")
		docs.create({ id: "in", title: "Time off", text: "", home: "doc:top" }, ada(), "d2")
		docs.create({ id: "pic", kind: "design", title: "Logo", text: "" }, ada(), "d3")
		stars.star("doc", "in", ada())
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => [star.type, star.id, star.title, star.number, star.archived]),
			[["doc", "in", "Time off", null, false]],
		)
		// a design or a whiteboard opens elsewhere: only docs are starred as docs
		refused("NotFound", () => stars.star("doc", "pic", ada()))
		refused("NotFound", () => stars.star("doc", "nope", ada()))
		// archiving the doc above puts it away with it, and its star with it
		docs.edit("top", "archived", false, true, ada(), "a1")
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => star.archived),
			[true],
		)
		docs.edit("top", "archived", true, false, ada(), "a2")
		docs.edit("in", "archived", false, true, ada(), "a3")
		docs.purge("in", ada(), "a4")
		assert.deepStrictEqual(stars.of(ADA), [])
	})
})

describe("purging an issue", () => {
	it("erases its words from the row, search, history and its thread", () => {
		const { issues, messages, history, backup } = board()
		issues.file({ id: "t", title: "Rotate the secret hunter2" }, ada(), "k1")
		issues.edit("t", "description", "", "the key is hunter2", ada(), "k2")
		messages.post(
			{ id: "m", homeType: "issue", home: "t", body: "pasted hunter2 here" },
			ada(),
			"k3",
		)
		refused("NotArchived", () => issues.purge("t", ada(), "k4"))
		issues.edit("t", "archived", false, true, ada(), "k5")
		refused("PeopleOnly", () => issues.purge("t", claude, "k6"))
		issues.purge("t", ada(), "k7")
		assert.strictEqual(issues.get("t"), undefined)
		assert.strictEqual(messages.get("m"), undefined)
		assert.deepStrictEqual(
			issues.list({ text: "hunter2", archived: true }, { take: 10 }).entries,
			[],
		)
		assert.isFalse(JSON.stringify(backup()).includes("hunter2"))
		// its lines stay, saying who changed what and when
		assert.isTrue(history("issue", "t").some((line) => line.field === "purged"))
		// a retry with the same key does nothing more
		issues.purge("t", ada(), "k7")
		// its number is never given out again
		assert.strictEqual(issues.file({ id: "next", title: "Next" }, ada(), "k8").number, 2)
	})

	it("is refused while sub-issues or duplicates point at it", () => {
		const { issues } = board()
		issues.file({ id: "top", title: "Top" }, ada(), "k1")
		issues.file({ id: "sub", title: "Sub", parent: "top" }, ada(), "k2")
		issues.file({ id: "dup", title: "Dup" }, ada(), "k3")
		issues.file({ id: "orig", title: "Orig" }, ada(), "k4")
		issues.edit("dup", "original", null, "orig", ada(), "k5")
		issues.edit("top", "archived", false, true, ada(), "k6")
		issues.edit("orig", "archived", false, true, ada(), "k7")
		refused("HasChildren", () => issues.purge("top", ada(), "k8"))
		refused("HasChildren", () => issues.purge("orig", ada(), "k9"))
	})

	// SEEN 2026-12-19 (KIR-1291): archiving a parent took its sub-issues along unseen; its archived
	// page listed none, and its purge was refused "Other things still point at this" naming nothing
	it("lists the sub-issues archived with it, and a purge names what still points at it", () => {
		const { issues } = board()
		issues.file({ id: "top", title: "Top" }, ada(), "k1")
		issues.file({ id: "a", title: "A", parent: "top" }, ada(), "k2")
		issues.file({ id: "b", title: "B", parent: "top" }, ada(), "k3")
		issues.file({ id: "c", title: "C", parent: "a" }, ada(), "k4")
		issues.file({ id: "gone", title: "Gone before", parent: "top" }, ada(), "k5")
		issues.edit("gone", "archived", false, true, ada(), "k6")
		issues.edit("top", "archived", false, true, ada(), "k7")
		assert.strictEqual(issues.archivedWith("top"), 3)
		assert.deepStrictEqual(
			issues.subIssuesOf("top").map((sub) => sub.title),
			["A", "B"],
		)
		assert.deepStrictEqual(
			issues.subIssuesOf("a").map((sub) => sub.title),
			["C"],
		)
		try {
			issues.purge("top", ada(), "k8")
			assert.fail("expected HasChildren")
		} catch (error) {
			assert.strictEqual(
				isRefused(error) ? error.message : String(error),
				"KIR-2, KIR-3 and KIR-5 are its sub-issues: move or delete them first.",
			)
		}
	})
})

describe("filters", () => {
	it("narrows a list by priority, with status, assignee and project too", () => {
		const { issues, projects } = board()
		projects.create({ id: "p", title: "P" }, ada(), "k0")
		issues.file(
			{ id: "a", title: "A", priority: "urgent", project: "p", assignee: ADA },
			ada(),
			"k1",
		)
		issues.file({ id: "b", title: "B", priority: "urgent", status: "done" }, ada(), "k2")
		issues.file({ id: "c", title: "C", priority: "low", project: "p" }, ada(), "k3")
		const ids = (filter: Parameters<typeof issues.list>[0]) =>
			issues
				.list(filter, { take: 10 })
				.entries.map((t) => t.id)
				.toSorted()
		assert.deepStrictEqual(ids({ priorities: ["urgent"] }), ["a", "b"])
		assert.deepStrictEqual(ids({ priorities: ["urgent", "low"], project: "p" }), ["a", "c"])
		assert.deepStrictEqual(ids({ priorities: ["urgent"], statuses: ["backlog"], assignee: ADA }), [
			"a",
		])
		assert.strictEqual(issues.counts({ priorities: ["low"] }).backlog, 1)
	})
})

describe("messages", () => {
	const BOB = "bob@example.com"
	const bob = (at = 1000): Actor => person(BOB, at)
	const withIssue = () => {
		const made = board()
		made.people.invite(BOB, person("ada@example.com", 1))
		made.people.join(BOB, "Bob", person(BOB, 1))
		made.issues.file({ id: "t", title: "Issue" }, ada(), "k0")
		return made
	}

	it("a thread on an issue: posts and one level of replies, oldest first", () => {
		const { messages } = withIssue()
		messages.post(
			{ id: "m1", homeType: "issue", home: "t", body: "Is this still needed?" },
			ada(),
			"k1",
		)
		messages.post(
			{ id: "m2", homeType: "issue", home: "t", parent: "m1", body: "Yes" },
			bob(1100),
			"k2",
		)
		refused("BadInput", () =>
			messages.post(
				{ id: "m3", homeType: "issue", home: "t", parent: "m2", body: "No" },
				ada(),
				"k3",
			),
		)
		refused("BadInput", () =>
			messages.post({ id: "m4", homeType: "issue", home: "t", body: "  " }, ada(), "k4"),
		)
		refused("NotFound", () =>
			messages.post({ id: "m5", homeType: "issue", home: "nope", body: "Hi" }, ada(), "k5"),
		)
		const thread = messages.thread("issue", "t")
		assert.deepStrictEqual(
			thread.map((m) => [m.id, m.parent, m.author, m.body]),
			[
				["m1", null, ADA, "Is this still needed?"],
				["m2", "m1", BOB, "Yes"],
			],
		)
	})

	it("only who wrote a message edits or retracts it, and a bot only its own", () => {
		const { messages, history, undo } = withIssue()
		messages.post({ id: "m1", homeType: "issue", home: "t", body: "First" }, ada(), "k1")
		messages.post({ id: "m2", homeType: "issue", home: "t", body: "From Claude" }, claude, "k2")
		refused("NotYours", () => messages.edit("m1", "body", "First", "Mine now", bob(), "k3"))
		refused("NotYours", () => messages.edit("m1", "body", "First", "Bot's", claude, "k4"))
		assert.strictEqual(messages.get("m2")?.author, ADA)
		messages.edit("m2", "body", "From Claude", "Edited by Claude", claude, "k5")
		messages.edit("m1", "body", "First", "First, edited", ada(), "k6")
		messages.edit("m1", "archived", false, true, ada(), "k7")
		assert.strictEqual(messages.thread("issue", "t")[0]?.archived, true)
		undo(history("message", "m1").at(-1)?.seq ?? 0, ada(), "k8")
		assert.deepStrictEqual(
			[messages.get("m1")?.archived, messages.get("m1")?.body],
			[false, "First, edited"],
		)
	})

	it("a person retracts what their bot wrote for them, but its words stay the bot's", () => {
		const { messages } = withIssue()
		messages.post({ id: "m1", homeType: "issue", home: "t", body: "From Claude" }, claude, "k1")
		refused("NotYours", () => messages.edit("m1", "body", "From Claude", "Ada's", ada(), "k2"))
		refused("NotYours", () => messages.edit("m1", "archived", false, true, bob(), "k3"))
		messages.edit("m1", "archived", false, true, ada(), "k4")
		assert.isTrue(messages.get("m1")?.archived)
	})

	it("undo of a message's change asks the same as the change: whose it is", () => {
		const { messages, history, undo } = withIssue()
		messages.post({ id: "m1", homeType: "issue", home: "t", body: "Bob's" }, bob(), "k1")
		messages.edit("m1", "body", "Bob's", "Bob's, edited", bob(), "k2")
		const edit = history("message", "m1").at(-1)?.seq ?? 0
		refused("NotYours", () => undo(edit, ada(), "k3"))
		refused("NotYours", () => undo(edit, claude, "k4"))
		undo(edit, bob(), "k5")
		assert.strictEqual(messages.get("m1")?.body, "Bob's")
	})

	it("a thread on an archived issue is frozen with it", () => {
		const { messages, issues } = withIssue()
		messages.post({ id: "m1", homeType: "issue", home: "t", body: "Before" }, ada(), "k1")
		issues.edit("t", "archived", false, true, ada(), "k2")
		refused("Archived", () => messages.edit("m1", "body", "Before", "After", ada(), "k3"))
	})

	it("a message's home is looked up in its own table: one on a doc or a channel freezes with it", () => {
		const { messages, issues, docs, channels, projects } = withIssue()
		docs.create({ id: "h", title: "Notes", text: "" }, ada(), "c1")
		channels.create({ id: "h", title: "general" }, ada(), "c2")
		projects.create({ id: "h", title: "Launch" }, ada(), "c3")
		issues.file({ id: "h", title: "Same id" }, ada(), "c4")
		for (const homeType of ["issue", "project", "channel", "doc"] as const) {
			messages.post({ id: `m-${homeType}`, homeType, home: "h", body: "Before" }, ada(), homeType)
		}
		docs.edit("h", "archived", false, true, ada(), "a1")
		channels.edit("h", "archived", false, true, ada(), "a2")
		const change = (homeType: string) => () =>
			messages.edit(`m-${homeType}`, "body", "Before", "After", ada(), `e-${homeType}`)
		refused("Archived", change("doc"))
		refused("Archived", change("channel"))
		change("issue")()
		change("project")()
		assert.strictEqual(messages.get("m-project")?.body, "After")
	})

	it("purging a project erases its thread: no rows, and no words left in history", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.projects.create({ id: "p", title: "Secret plan" }, ada(), "k0")
		made.messages.post(
			{ id: "m1", homeType: "project", home: "p", body: "the secret words" },
			ada(),
			"k1",
		)
		made.messages.edit("m1", "body", "the secret words", "more secret words", ada(), "k2")
		made.projects.edit("p", "archived", false, true, ada(), "k3")
		made.projects.purge("p", ada(), "k4")
		assert.strictEqual(made.messages.get("m1"), undefined)
		assert.deepStrictEqual(made.messages.thread("project", "p"), [])
		const kept = JSON.stringify(made.backup().tables["changes"] ?? [])
		assert.isFalse(kept.includes("secret"))
	})

	it("nothing is posted into an archived issue, and messages go with a backup", () => {
		const made = withIssue()
		made.messages.post({ id: "m1", homeType: "issue", home: "t", body: "Kept" }, ada(), "k1")
		made.issues.edit("t", "archived", false, true, ada(), "k2")
		refused("Archived", () =>
			made.messages.post({ id: "m2", homeType: "issue", home: "t", body: "Late" }, ada(), "k3"),
		)
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.deepStrictEqual(copy.messages.thread("issue", "t"), made.messages.thread("issue", "t"))
	})
})

describe("sub-issues", () => {
	it("a parent's sub-issues carry their priority and their assignee's name", () => {
		const { issues } = board()
		issues.file({ id: "top", title: "Top" }, ada(), "k1")
		issues.file(
			{ id: "sub", title: "Sub", parent: "top", priority: "urgent", assignee: ADA },
			ada(),
			"k2",
		)
		issues.file({ id: "bare", title: "Bare", parent: "top" }, ada(), "k3")
		const [sub, bare] = issues.subIssuesOf("top")
		assert.deepStrictEqual(
			[sub?.priority, sub?.assigneeName, bare?.priority, bare?.assigneeName],
			["urgent", "Ada", "none", null],
		)
	})

	it("a listed sub-issue names its parent's number, and one that has no parent names none", () => {
		const { issues } = board()
		issues.file({ id: "top", title: "Top" }, ada(), "k1")
		issues.file({ id: "sub", title: "Sub", parent: "top" }, ada(), "k2")
		const listed = issues.list({}, { take: 10 }).entries
		const numberOf = (id: string) => listed.find((issue) => issue.id === id)?.parentNumber
		assert.deepStrictEqual([numberOf("sub"), numberOf("top")], [1, null])
	})

	it("a sub-issue shows its top's project, which only the top can change", () => {
		const { issues, projects } = board()
		projects.create({ id: "p", title: "Launch" }, ada(), "k0")
		projects.create({ id: "q", title: "Later" }, ada(), "k0b")
		issues.file({ id: "top", title: "Top", project: "p" }, ada(), "k1")
		issues.file({ id: "sub", title: "Sub", parent: "top" }, ada(), "k2")
		issues.file({ id: "subsub", title: "Sub sub", parent: "sub" }, ada(), "k3")
		assert.deepStrictEqual([issues.get("sub")?.project, issues.get("subsub")?.project], ["p", "p"])
		refused("NotAllowedHere", () => issues.edit("sub", "project", "p", "q", ada(), "k4"))
		refused("NotAllowedHere", () =>
			issues.file({ id: "x", title: "X", parent: "top", project: "q" }, ada(), "k5"),
		)
		issues.edit("top", "project", "p", "q", ada(), "k6")
		assert.deepStrictEqual([issues.get("sub")?.project, issues.get("subsub")?.project], ["q", "q"])
	})

	it("moved to the top, a sub-issue keeps the project it showed; undo puts it back under", () => {
		const { issues, projects, history, undo } = board()
		projects.create({ id: "p", title: "Launch" }, ada(), "k0")
		issues.file({ id: "top", title: "Top", project: "p" }, ada(), "k1")
		issues.file({ id: "sub", title: "Sub", parent: "top" }, ada(), "k2")
		issues.edit("sub", "parent", "top", null, ada(), "k3")
		assert.deepStrictEqual([issues.get("sub")?.parent, issues.get("sub")?.project], [null, "p"])
		issues.edit("sub", "project", "p", null, ada(), "k4")
		undo(history("issue", "sub").at(-1)?.seq ?? 0, ada(), "k5")
		undo(history("issue", "sub").find((line) => line.field === "parent")?.seq ?? 0, ada(), "k6")
		assert.deepStrictEqual([issues.get("sub")?.parent, issues.get("sub")?.project], ["top", "p"])
	})

	it("undoing a move under another issue leaves the issue with the project it showed under it", () => {
		const { issues, projects, history, undo } = board()
		projects.create({ id: "p", title: "P" }, ada(), "k0")
		projects.create({ id: "q", title: "Q" }, ada(), "k0b")
		issues.file({ id: "a", title: "A", project: "q" }, ada(), "k1")
		issues.file({ id: "b", title: "B", project: "p" }, ada(), "k2")
		issues.edit("b", "parent", null, "a", ada(), "k3")
		assert.strictEqual(issues.get("b")?.project, "q")
		undo(history("issue", "b").at(-1)?.seq ?? 0, ada(), "k4")
		// back at the top, it keeps the project it showed, as any issue moved to the top does
		assert.deepStrictEqual([issues.get("b")?.parent, issues.get("b")?.project], [null, "q"])
	})

	it("archived inside an archived issue, sub-issues stay with the one that hid them", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "A" }, ada(), "k1")
		issues.file({ id: "b", title: "B", parent: "a" }, ada(), "k2")
		issues.file({ id: "c", title: "C", parent: "b" }, ada(), "k3")
		issues.edit("b", "archived", false, true, ada(), "k4")
		issues.edit("a", "archived", false, true, ada(), "k5")
		issues.edit("a", "archived", true, false, ada(), "k6")
		assert.deepStrictEqual([issues.get("b")?.archived, issues.get("c")?.archived], [true, true])
		issues.edit("b", "archived", true, false, ada(), "k7")
		assert.deepStrictEqual([issues.get("b")?.archived, issues.get("c")?.archived], [false, false])
	})

	it("never inside itself, and five levels at most", () => {
		const { issues } = board()
		issues.file({ id: "t1", title: "1" }, ada(), "k1")
		for (const n of [2, 3, 4, 5]) {
			issues.file({ id: `t${n}`, title: `${n}`, parent: `t${n - 1}` }, ada(), `k${n}`)
		}
		refused("BadInput", () => issues.file({ id: "t6", title: "6", parent: "t5" }, ada(), "k6"))
		refused("BadInput", () => issues.edit("t1", "parent", null, "t3", ada(), "k7"))
		refused("BadInput", () => issues.edit("t1", "parent", null, "t1", ada(), "k8"))
		issues.file({ id: "other", title: "Other" }, ada(), "k9")
		issues.file({ id: "inner", title: "Inner", parent: "other" }, ada(), "k9b")
		// t2 brings four levels with it: under inner they would be six
		refused("BadInput", () => issues.edit("t2", "parent", "t1", "inner", ada(), "k10"))
		issues.edit("t2", "parent", "t1", "other", ada(), "k11")
		issues.edit("t4", "parent", "t3", "other", ada(), "k12")
		assert.strictEqual(issues.get("t5")?.parent, "t4")
	})

	it("archiving a parent hides its sub-issues, and restoring it brings back only those", () => {
		const { issues } = board()
		issues.file({ id: "top", title: "Top" }, ada(), "k1")
		issues.file({ id: "a", title: "A", parent: "top" }, ada(), "k2")
		issues.file({ id: "b", title: "B", parent: "top" }, ada(), "k3")
		issues.edit("b", "archived", false, true, ada(), "k4")
		issues.edit("top", "archived", false, true, ada(), "k5")
		assert.strictEqual(issues.get("a")?.archived, true)
		refused("Archived", () => issues.edit("a", "archived", true, false, ada(), "k6"))
		refused("Archived", () => issues.file({ id: "c", title: "C", parent: "top" }, ada(), "k7"))
		issues.edit("top", "archived", true, false, ada(), "k8")
		assert.deepStrictEqual([issues.get("a")?.archived, issues.get("b")?.archived], [false, true])
		assert.deepStrictEqual(
			issues.subIssuesOf("top").map((t) => t.id),
			["a"],
		)
	})
})

describe("duplicates", () => {
	it("an issue gets the duplicate status only by naming its original", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "Original" }, ada(), "k1")
		refused("BadInput", () => issues.edit("a", "status", "backlog", "duplicate", ada(), "k2"))
		refused("BadInput", () =>
			issues.file({ id: "b", title: "Copy", status: "duplicate" }, ada(), "k3"),
		)
		assert.strictEqual(issues.get("a")?.status, "backlog")
	})

	it("marking a duplicate keeps its status for when it is unmarked, and undo does the same", () => {
		const { issues, history, undo } = board()
		issues.file({ id: "a", title: "Original" }, ada(), "k1")
		issues.file({ id: "b", title: "Copy", status: "todo" }, ada(), "k2")
		issues.edit("b", "original", null, "a", ada(), "k3")
		assert.deepStrictEqual([issues.get("b")?.status, issues.get("b")?.original], ["duplicate", "a"])
		refused("IsDuplicate", () => issues.edit("b", "status", "duplicate", "done", ada(), "k4"))
		// one change, one line, one undo
		const marked = history("issue", "b").at(-1)
		assert.deepStrictEqual([marked?.field, marked?.now], ["original", "a"])
		undo(marked?.seq ?? 0, ada(), "k5")
		assert.deepStrictEqual([issues.get("b")?.status, issues.get("b")?.original], ["todo", null])
		issues.edit("b", "original", null, "a", ada(), "k6")
		issues.edit("b", "original", "a", null, ada(), "k7")
		assert.strictEqual(issues.get("b")?.status, "todo")
	})

	it("an issue kept as duplicate with no original, from before, still changes status", () => {
		const sql = memory()
		const { issues, people, history, undo, undoLast } = makeBoard(sql)
		people.join(ADA, "Ada", person(ADA, 1))
		issues.file({ id: "a", title: "A" }, ada(), "k1")
		sql.run("UPDATE issues SET status = 'duplicate' WHERE id = 'a'")
		const moved = issues.edit("a", "status", "duplicate", "todo", ada(), "k2")
		assert.deepStrictEqual([moved.status, moved.original], ["todo", null])
		// undoing that would make it a duplicate of nothing again: refused, with the same words
		const line = history("issue", "a").at(-1)
		assert.throws(() => undo(line?.seq ?? 0, ada(), "k3"), DUPLICATE_NEEDS_ORIGINAL)
		assert.strictEqual(issues.get("a")?.status, "todo")
		// and Ctrl+Z, in a sentence of its own
		assert.throws(
			() => undoLast(ada(), 0, "k4"),
			"Can't undo your status change on KIR-1: a duplicate needs the issue it duplicates, and this has none: mark it a duplicate of an issue instead.",
		)
	})

	it("an import can't bring a duplicate with no original", () => {
		const { issues } = board()
		assert.throws(
			() =>
				issues.import(
					{ id: "a", number: 7, title: "Old", status: "duplicate", filedAt: 1 },
					ada(),
					"k1",
				),
			DUPLICATE_NEEDS_ORIGINAL,
		)
		assert.isUndefined(issues.get("a"))
	})

	it("refuses a duplicate of itself, of a duplicate, or of what has duplicates", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "A" }, ada(), "k1")
		issues.file({ id: "b", title: "B" }, ada(), "k2")
		issues.file({ id: "c", title: "C" }, ada(), "k3")
		refused("BadInput", () => issues.edit("a", "original", null, "a", ada(), "k4"))
		refused("NotFound", () => issues.edit("a", "original", null, "nope", ada(), "k5"))
		issues.edit("b", "original", null, "a", ada(), "k6")
		refused("BadInput", () => issues.edit("c", "original", null, "b", ada(), "k7"))
		refused("IsOriginal", () => issues.edit("a", "original", null, "c", ada(), "k8"))
		// the original can't go while a duplicate points at it
		issues.edit("a", "archived", false, true, ada(), "k9")
		refused("Archived", () => issues.edit("b", "original", "a", null, ada(), "k10"))
	})
})

describe("lists", () => {
	it("reads oldest first, a page at a time", () => {
		const { issues } = board()
		for (const id of ["a", "b", "c"]) {
			issues.file({ id, title: id }, ada(), `k${id}`)
		}
		const first = issues.list({}, { order: "oldest", take: 2 })
		assert.deepStrictEqual(
			first.entries.map((issue) => issue.number),
			[1, 2],
		)
		const rest = issues.list({}, { order: "oldest", take: 2, after: first.cursor ?? "" })
		assert.deepStrictEqual(
			rest.entries.map((issue) => issue.number),
			[3],
		)
	})

	it("reads the last changed first, a page at a time", () => {
		const { issues } = board()
		for (const id of ["a", "b", "c"]) {
			issues.file({ id, title: id }, ada(), `k${id}`)
		}
		issues.edit("a", "title", "a", "A", ada(3000), "e1")
		issues.edit("c", "title", "c", "C", ada(2000), "e2")
		const first = issues.list({}, { order: "updated", take: 2 })
		assert.deepStrictEqual(
			first.entries.map((issue) => issue.id),
			["a", "c"],
		)
		const rest = issues.list({}, { order: "updated", take: 2, after: first.cursor ?? "" })
		assert.deepStrictEqual(
			rest.entries.map((issue) => issue.id),
			["b"],
		)
	})

	it("reads by due day: the soonest first, those with none after newest first, a page at a time", () => {
		const { issues } = board()
		issues.file({ id: "a", title: "None" }, ada(), "ka")
		issues.file({ id: "b", title: "Later", due: 20_270_301 }, ada(), "kb")
		issues.file({ id: "c", title: "Also none" }, ada(), "kc")
		issues.file({ id: "d", title: "Soon", due: 20_270_105 }, ada(), "kd")
		const first = issues.list({}, { order: "due", take: 3 })
		assert.deepStrictEqual(
			first.entries.map((issue) => issue.id),
			["d", "b", "c"],
		)
		const rest = issues.list({}, { order: "due", take: 3, after: first.cursor ?? "" })
		assert.deepStrictEqual(
			rest.entries.map((issue) => issue.id),
			["a"],
		)
		// grouped, each group keeps that order
		const grouped = issues.list({}, { order: "due", group: "status", take: 10 })
		assert.deepStrictEqual(
			grouped.entries.map((issue) => issue.id),
			["d", "b", "c", "a"],
		)
	})
})

describe("undo your last change", () => {
	for (const field of ["start", "target"] as const) {
		it(`rejects undoing the date moved along with a new ${field} until it is safe`, () => {
			const sql = memory()
			const made = makeBoard(sql)
			made.people.join(ADA, "Ada", ada(1))
			const { projects } = made
			const leap = 20_280_229
			const moved = field === "start" ? 20_290_301 : 20_270_228
			projects.create({ id: "p", title: "Dates", start: leap, target: leap }, ada(2), "create")
			projects.edit("p", field, leap, moved, ada(3), "move")
			const picked = made.lastLine()
			const companion = picked - 1
			refused("CannotUndo", () => made.undo(companion, ada(4), "unsafe"))
			assert.strictEqual(made.lastLine(), picked)
			const reopened = makeBoard(sql)
			const dates = () => [reopened.projects.get("p")?.start, reopened.projects.get("p")?.target]
			assert.deepStrictEqual(dates(), [moved, moved])
			reopened.undo(picked, ada(5), "first")
			reopened.undo(companion, ada(6), "second")
			assert.deepStrictEqual(dates(), [leap, leap])
			reopened.projects.edit("p", field, leap, moved, ada(7), "move-again")
			const other = reopened.lastLine() - 1
			reopened.projects.edit("p", field, moved, null, ada(8), "clear")
			reopened.undo(other, ada(9), "after-clear")
			assert.deepStrictEqual(dates(), field === "start" ? [null, leap] : [leap, null])
		})
	}
	it("previews and undoes both project dates in safe order", () => {
		const made = board()
		made.projects.create(
			{ id: "p", title: "Dates", start: 20_280_229, target: null },
			ada(2),
			"create",
		)
		made.projects.edit("p", "target", null, 20_270_228, ada(3), "move")
		const group = { by: ADA, from: 3, until: 4 }
		const preview = made.undoGroups.plan(group, ada(5))
		assert.strictEqual(preview.run.undone, 2)
		assert.deepStrictEqual(made.undoGroups.run(preview, ada(6), "undo").lines, preview.run.lines)
		assert.strictEqual(made.projects.get("p")?.target, null)
		assert.strictEqual(made.projects.get("p")?.start, 20_280_229)
	})
	it("puts a project's dates back one at a time without ever ending it before it starts", () => {
		const { projects, undoLast } = board()
		projects.create({ id: "p", title: "Dates" }, ada(1), "p0")
		projects.edit("p", "start", null, 20_270_105, ada(2), "p1")
		projects.edit("p", "target", null, 20_270_110, ada(3), "p2")
		// the start moved past the target takes the target along
		const moved = projects.edit("p", "start", 20_270_105, 20_270_120, ada(10), "p3")
		assert.deepStrictEqual([moved.start, moved.target], [20_270_120, 20_270_120])
		const dates = () => [projects.get("p")?.start, projects.get("p")?.target]
		undoLast(ada(20), 5, "u1")
		assert.deepStrictEqual(dates(), [20_270_105, 20_270_120])
		undoLast(ada(21), 5, "u2")
		assert.deepStrictEqual(dates(), [20_270_105, 20_270_110])
		// and the target moved before the start takes the start along
		const back = projects.edit("p", "target", 20_270_110, 20_270_101, ada(30), "p4")
		assert.deepStrictEqual([back.start, back.target], [20_270_101, 20_270_101])
		undoLast(ada(40), 25, "u3")
		assert.deepStrictEqual(dates(), [20_270_101, 20_270_110])
	})

	it("walks back through the person's own changes since the page opened", () => {
		const { issues, undoLast, undo, history } = board()
		issues.file({ id: "old", title: "Before the page opened" }, ada(1), "k0")
		issues.file({ id: "a", title: "First" }, ada(10), "k1")
		issues.edit("a", "status", "backlog", "todo", ada(20), "k2")
		issues.edit("a", "priority", "none", "high", claude, "k3")
		issues.edit("a", "title", "First", "Renamed", ada(40), "k4")
		const opened = 5
		undoLast(ada(50), opened, "u1")
		assert.strictEqual(issues.get("a")?.title, "First")
		// the same key again runs once
		undoLast(ada(51), opened, "u1")
		assert.strictEqual(issues.get("a")?.status, "todo")
		// the bot's change is not the person's own
		undoLast(ada(60), opened, "u2")
		assert.deepStrictEqual(
			[issues.get("a")?.status, issues.get("a")?.priority],
			["backlog", "high"],
		)
		undoLast(ada(70), opened, "u3")
		assert.strictEqual(issues.get("a")?.archived, true)
		// nothing from before the page opened
		refused("NotFound", () => undoLast(ada(80), opened, "u4"))
		assert.strictEqual(issues.get("old")?.archived, false)
		refused("PeopleOnly", () => undoLast(claude, opened, "u5"))
		// the undos are changes too, and undoing one is redo
		const lastUndo = history("issue", "a").at(-1)
		undo(lastUndo?.seq ?? 0, ada(90), "r1")
		assert.strictEqual(issues.get("a")?.archived, false)
	})

	it("names the change it can't put back, so the person can look at it", () => {
		const { issues, undoLast } = board()
		issues.file({ id: "a", title: "First" }, ada(10), "k1")
		issues.edit("a", "status", "backlog", "todo", ada(20), "k2")
		issues.edit("a", "status", "todo", "done", claude, "k3")
		try {
			undoLast(ada(30), 0, "u1")
			assert.fail("expected a refusal")
		} catch (error) {
			assert.isTrue(isRefused(error))
			assert.deepStrictEqual(isRefused(error) ? [error.tag, error.message] : [], [
				"Changed",
				"Can't undo your status change on KIR-1: it changed since.",
			])
		}
	})

	it("names what it put back as the person reads it, never by its column", () => {
		const { issues, projects, undoLast } = board()
		issues.file({ id: "a", title: "First" }, ada(10), "k1")
		issues.file({ id: "b", title: "Second" }, ada(11), "k2")
		projects.create({ id: "p", title: "Launch" }, ada(12), "k3")
		projects.edit("p", "target", null, 20_261_231, ada(13), "k4")
		// SEEN: "Put back your original change on KIR-2" after a duplicate was unmarked
		issues.edit("b", "original", null, "a", ada(14), "k5")
		assert.strictEqual(undoLast(ada(20), 0, "u1").what, "your original issue change on KIR-2")
		assert.strictEqual(undoLast(ada(21), 0, "u2").what, "your target date change on Launch")
	})

	it("never reaches imported or restored changes", () => {
		const { issues, undoLast } = board()
		issues.import(
			{ id: "a", title: "Imported", number: 7, filedAt: 10 },
			{ ...ada(10), door: "import" },
			"i1",
		)
		refused("NotFound", () => undoLast(ada(20), 0, "u1"))
	})
})

describe("backup", () => {
	it("a backup restored into an empty workspace is the same workspace", () => {
		const first = memory()
		const made = makeBoard(first)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.projects.create({ id: "p1", title: "Launch" }, ada(), "k1")
		made.issues.file({ id: "a", title: "Fix the login page", project: "p1" }, ada(), "k2")
		made.issues.edit("a", "status", "backlog", "todo", claude, "k3")
		made.bots.connect(CLAUDE_ID, "Claude", ada())
		made.machines.connect({ id: `machine_${"a".repeat(32)}`, name: "Studio" }, ada())
		made.machines.saidAcp(`machine_${"a".repeat(32)}`, true)
		made.code.start(
			{
				id: "s1",
				title: "Fix it",
				prompt: "Fix the login page",
				machine: `machine_${"a".repeat(32)}`,
				harness: "acp",
			},
			ada(),
			"k5",
		)
		const taken = backup(first)

		const second = memory()
		const copy = makeBoard(second)
		restore(second, taken)
		assert.deepStrictEqual(backup(second), taken)
		assert.deepStrictEqual(copy.issues.get("a"), made.issues.get("a"))
		assert.deepStrictEqual(copy.history("issue", "a"), made.history("issue", "a"))
		assert.deepStrictEqual(copy.bots.get(CLAUDE_ID), made.bots.get(CLAUDE_ID))
		assert.deepStrictEqual(copy.code.get("s1"), made.code.get("s1"))
		assert.deepStrictEqual(
			copy.issues.list({ text: "login" }, { take: 5 }).entries.map((issue) => issue.id),
			["a"],
		)
		assert.strictEqual(copy.issues.file({ id: "b", title: "Next" }, ada(), "k4").number, 2)
		refused("IdTaken", () => restore(second, taken))
	})

	it("restores a backup taken before a column was added", () => {
		const made = board()
		made.issues.file({ id: "a", title: "Old" }, ada(), "k1")
		made.issues.file({ id: "b", title: "Old duplicate" }, ada(), "k2")
		const taken = made.backup()
		// from before messages, links, updates and stars, too: no such keys at all
		const { messages: _m, links: _l, stars: _s, updates: _u, ...tables } = taken.tables
		const older = {
			...taken,
			tables: {
				...tables,
				issues: (taken.tables["issues"] ?? []).map(
					({
						original: _o,
						status_before: _s,
						parent: _p,
						archived_with: _a,
						delegate: _d,
						...row
					}) => (row["id"] === "b" ? { ...row, status: "duplicate" } : row),
				),
			},
		}
		const copy = makeBoard(memory())
		copy.restore(older)
		assert.deepStrictEqual(copy.issues.get("a"), made.issues.get("a"))
		// a duplicate with no original, as older boards could hold: restored row by row, as it is
		assert.deepStrictEqual(
			[copy.issues.get("b")?.status, copy.issues.get("b")?.original],
			["duplicate", null],
		)
	})
})

/** Claude, acting for Ada at a moment. */
const bot = (at: number): Actor => ({ by: CLAUDE_ID, kind: "agent", for: ADA, door: "mcp", at })
describe("a bot's session", () => {
	const DAY = 86_400_000
	const D1 = Date.parse("2026-12-10T00:00:00Z")
	const today = { by: CLAUDE_ID, from: D1, until: D1 + DAY }

	// the test database refuses what a Durable Object's would (sqlite.ts): a compound SELECT past
	// MAX_COMPOUND_TERMS, as eight kinds joined by UNION were, fails this read here
	// SEEN in a walk (KIR-1240): a person's changes were headed by a direct conversation's raw id,
	// its stored title. It is named by its people, and said to be a direct one.
	it("names a direct conversation by its people, a channel by its title", () => {
		const made = board()
		made.people.invite(BEN, ada(2))
		made.people.join(BEN, "Ben", person(BEN, 3))
		made.channels.create({ id: "c", title: "general" }, ada(4), "c")
		made.channels.start({ id: "d", with: [BEN] }, ada(5), "d")
		made.messages.post({ id: "m1", homeType: "channel", home: "d", body: "Hi" }, ada(6), "m1")
		const homes = made.undoGroups
			.changes({ by: ADA, from: 0, until: Number.MAX_SAFE_INTEGER }, ada(10))
			.flatMap((line) => (line.home?.type === "channel" ? [line.home] : []))
		assert.deepStrictEqual(
			[...new Map(homes.map((home) => [home.id, [home.title, home.kind]])).values()],
			[
				["general", "channel"],
				["Ada, Ben", "direct"],
			],
		)
	})

	it("reads many lines over nine kinds of place in statements a Durable Object takes", () => {
		const made = board()
		let at = 10
		const next = () => ada((at += 1))
		made.projects.create({ id: "p", title: "Launch" }, next(), "p")
		made.channels.create({ id: "c", title: "general" }, next(), "c")
		made.tables.create({ id: "t", title: "Hires" }, next(), "t")
		made.automations.create({ id: "a", title: "Weekly notes" }, next(), "a")
		made.machines.connect({ id: `machine_${"a".repeat(32)}`, name: "Studio" }, next())
		made.machines.saidAcp(`machine_${"a".repeat(32)}`, true)
		made.code.start(
			{
				id: "s1",
				title: "Fix it",
				prompt: "Fix the login page",
				machine: `machine_${"a".repeat(32)}`,
				harness: "acp",
			},
			next(),
			"s1",
		)
		for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
			made.issues.file({ id: `i${n}`, title: `Issue ${n}` }, next(), `i${n}`)
			made.messages.post(
				{ id: `m${n}`, homeType: "issue", home: `i${n}`, body: "Seen" },
				next(),
				`m${n}`,
			)
			made.docs.create({ id: `d${n}`, title: `Doc ${n}`, text: "Words.\n" }, next(), `d${n}`)
			made.tables.addRow({ id: `r${n}`, table: "t", cells: {} }, next(), `r${n}`)
			made.labels.create({ id: `l${n}`, name: `Label ${n}` }, next(), `l${n}`)
		}
		const group = { by: ADA, from: 0, until: Number.MAX_SAFE_INTEGER }
		const lines = made.undoGroups.changes(group, ada(1000))
		const types = new Set(lines.map((line) => line.type))
		assert.isAtLeast(lines.length, 50)
		assert.isAtLeast(types.size, 8)
		// every kind of place among them is read, and no line is without one
		assert.sameMembers(
			[...new Set(lines.flatMap((line) => (line.home === null ? [] : [line.home.type])))],
			["issue", "project", "channel", "doc", "row", "table", "automation", "code_session", "label"],
		)
		assert.isFalse(lines.some((line) => line.home === null))
		assert.isFalse(lines.some((line) => line.gone))
	})

	it("rejects a changed group without undoing even one of the changes", () => {
		const made = board()
		const group = { by: ADA, from: 0, until: 100 }
		made.issues.file({ id: "a", title: "A" }, ada(2), "a")
		const plan = made.undoGroups.plan(group, ada(3))
		assert.strictEqual(made.lastLine(), 1)
		made.issues.file({ id: "b", title: "B" }, ada(4), "b")
		assert.strictEqual(made.lastLine(), 2)
		refused("Changed", () => made.undoGroups.run(plan, ada(5), "u1"))
		assert.deepStrictEqual(
			[made.lastLine(), made.issues.get("a")?.archived, made.issues.get("b")?.archived],
			[2, false, false],
		)
	})

	it("matches the reviewed sequences even when an undo and replacement leave the count unchanged", () => {
		const made = board()
		const group = { by: ADA, from: 0, until: 100 }
		made.issues.file({ id: "a", title: "A" }, ada(2), "a")
		const first = made.undoGroups.plan(group, ada(3))
		made.undo(1, ada(4), "individual")
		made.issues.file({ id: "b", title: "B" }, ada(5), "b")
		const second = made.undoGroups.plan(group, ada(6))
		assert.deepStrictEqual([first.run.lines[0]?.seq, second.run.lines[0]?.seq], [1, 3])
		refused("Changed", () => made.undoGroups.run(first, ada(7), "u"))
		assert.deepStrictEqual(
			[made.lastLine(), made.issues.get("a")?.archived, made.issues.get("b")?.archived],
			[3, true, false],
		)
		assert.deepStrictEqual(made.undoGroups.run(second, ada(8), "u"), second.run)
		assert.strictEqual(made.lastLine(), 4)
		refused("IdTaken", () => made.undoGroups.run(first, ada(9), "u"))
	})
	it("rolls back a stale outcome and refresh hints, then accepts the reviewed mix despite unrelated work", () => {
		const made = board()
		const { issues, messages, undoGroups } = made
		made.people.invite(BEN, ada(1))
		made.people.join(BEN, "Ben", person(BEN, 2))
		issues.file({ id: "a", title: "A" }, ada(3), "a")
		messages.post(
			{ id: "theirs", homeType: "issue", home: "a", body: "before" },
			person(BEN, 4),
			"theirs",
		)
		messages.edit("theirs", "body", "before", "after", person(BEN, 10), "change")
		issues.edit("a", "title", "A", "B", ada(11), "title")
		messages.post({ id: "mine", homeType: "issue", home: "a", body: "mine" }, ada(12), "mine")
		made.toNudge()
		const group = { from: 10, until: 13 }
		const before = undoGroups.plan(group, ada(15))
		assert.deepStrictEqual(made.toNudge(), [])
		issues.edit("a", "title", "B", "C", person(BEN, 16), "new")
		const seq = made.lastLine()
		refused("Changed", () => undoGroups.run(before, ada(17), "retry"))
		assert.deepStrictEqual(
			[made.lastLine(), messages.get("mine")?.archived, made.toNudge()],
			[seq, false, []],
		)
		const after = undoGroups.plan(group, ada(18))
		assert.deepStrictEqual(
			after.run.lines.map((line) => line.outcome),
			["reverted", "conflict", "cannot"],
		)
		issues.file({ id: "other", title: "Elsewhere" }, ada(20), "elsewhere")
		assert.deepStrictEqual(undoGroups.run(after, ada(21), "retry"), after.run)
		assert.deepStrictEqual(made.toNudge(), ["a"])
		const refusedOnly = undoGroups.plan(group, ada(22))
		assert.strictEqual(refusedOnly.run.undone, 0)
		assert.deepStrictEqual(undoGroups.run(refusedOnly, ada(23), "refused"), refusedOnly.run)
		refused("IdTaken", () => undoGroups.run(after, ada(24), "refused"))
	})
	it("binds empty reviews to each person, the optional group fields and the key", () => {
		const made = board()
		made.people.invite(BEN, ada(1))
		made.people.join(BEN, "Ben", person(BEN, 2))
		const group = { from: 20, until: 30 }
		const preview = made.undoGroups.plan(group, ada(3))
		refused("Changed", () =>
			made.undoGroups.run(
				{ reviewed: { ...preview.reviewed, group: { ...group, door: "import" } } },
				ada(4),
				"u",
			),
		)
		assert.deepStrictEqual(made.undoGroups.run(preview, ada(5), "u"), {
			undone: 0,
			left: 0,
			lines: [],
		})
		refused("Changed", () => made.undoGroups.run(preview, person(BEN, 6), "u"))
		made.issues.file({ id: "a", title: "A" }, ada(21), "a")
		assert.deepStrictEqual(made.undoGroups.run(preview, ada(22), "u"), preview.run)
		refused("IdTaken", () =>
			made.undoGroups.run(made.undoGroups.plan(group, ada(23)), ada(24), "u"),
		)
		assert.isFalse(made.issues.get("a")?.archived)
	})
	it("stories 3 and 4: five issues changed, one edited since: four go back, one conflicts; then that undo is undone", () => {
		const made = board()
		const { issues, undoGroups } = made
		const names = ["a", "b", "c", "d", "e"]
		for (const id of names) {
			issues.file({ id, title: `Issue ${id}` }, ada(1), `f${id}`)
		}
		// this morning Ada retitles all five; then someone else changes one of them again
		for (const id of names) {
			issues.edit(id, "title", `Issue ${id}`, `Morning ${id}`, ada(100), `m${id}`)
		}
		made.people.invite(BEN, ada(101))
		made.people.join(BEN, "Ben", person(BEN, 102))
		issues.edit("c", "title", "Morning c", "Ben's c", person(BEN, 150), "bc")
		const morning = { by: ADA, from: 50, until: 200 }
		refused("PeopleOnly", () => undoGroups.plan(morning, bot(300)))
		const preview = undoGroups.plan(morning, ada(300))
		const plan = preview.run
		assert.deepStrictEqual([plan.undone, plan.left], [4, 1])
		assert.strictEqual(
			plan.lines.find((line) => line.outcome === "conflict")?.why?.includes("changed"),
			true,
		)
		assert.strictEqual(issues.get("a")?.title, "Morning a")
		// the list the preview shows: the plan's lines, oldest first, each on its issue
		refused("PeopleOnly", () => undoGroups.changes(morning, bot(300)))
		const listed = undoGroups.changes(morning, ada(300))
		assert.deepStrictEqual(
			listed.map((line) => line.seq),
			plan.lines.map((line) => line.seq).toReversed(),
		)
		assert.deepStrictEqual(
			listed.map((line) => [line.home?.title, line.standing]),
			names.map((id) => [id === "c" ? "Ben's c" : `Morning ${id}`, true]),
		)
		const ran = undoGroups.run(preview, ada(301), "undo-1")
		assert.deepStrictEqual(ran.lines, plan.lines)
		assert.deepStrictEqual(
			names.map((id) => issues.get(id)?.title),
			["Issue a", "Issue b", "Ben's c", "Issue d", "Issue e"],
		)
		assert.deepStrictEqual(undoGroups.run(preview, ada(302), "undo-1"), ran)
		// story 4: the undo itself is undone, by its key
		const back = undoGroups.run({ undo: "undo-1" }, ada(400), "undo-2")
		assert.deepStrictEqual([back.undone, back.left], [4, 0])
		assert.deepStrictEqual(
			names.map((id) => issues.get(id)?.title),
			["Morning a", "Morning b", "Ben's c", "Morning d", "Morning e"],
		)
	})

	it("applies only the reviewed differences and remembers a whole restore across reopen", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", ada(1))
		const { goBack, issues } = made
		issues.file({ id: "a", title: "Original", priority: "low" }, ada(2), "k1")
		const version = made.lastLine()
		issues.edit("a", "title", "Original", "Other", ada(3), "k2")
		const stale = goBack.plan("issue", "a", version, ada(4))
		issues.edit("a", "priority", "low", "high", ada(5), "k3")
		const before = made.lastLine()
		refused("Changed", () => goBack.run("issue", "a", stale.reviewed, ada(6), "g"))
		assert.strictEqual(made.lastLine(), before)
		const plan = goBack.plan("issue", "a", version, ada(7))
		issues.file({ id: "b", title: "Unrelated" }, ada(8), "other")
		assert.deepStrictEqual(goBack.run("issue", "a", plan.reviewed, ada(9), "g"), plan.lines)
		issues.edit("a", "title", "Original", "Later", ada(10), "later")
		const after = made.lastLine()
		assert.deepStrictEqual(
			makeBoard(sql).goBack.run("issue", "a", plan.reviewed, ada(11), "g"),
			plan.lines,
		)
		assert.strictEqual(made.lastLine(), after)
		assert.strictEqual(issues.get("a")?.title, "Later")
		refused("IdTaken", () => goBack.run("issue", "a", stale.reviewed, ada(12), "g"))
	})
	it("remembers an empty project restore and rejects old confirmations when dates change", () => {
		const made = board()
		const { projects, goBack } = made
		projects.create({ id: "p", title: "Launch" }, ada(1), "p")
		const seq = made.lastLine()
		const empty = goBack.plan("project", "p", seq, ada(2))
		assert.deepStrictEqual(goBack.run("project", "p", empty.reviewed, ada(3), "empty"), [])
		projects.edit("p", "title", "Launch", "Release", ada(4), "title")
		const plan = goBack.plan("project", "p", seq, ada(5))
		projects.edit("p", "target", null, 20_261_231, ada(6), "target")
		const before = made.lastLine()
		refused("Changed", () => goBack.run("project", "p", plan.reviewed, ada(7), "stale"))
		assert.deepStrictEqual(goBack.run("project", "p", empty.reviewed, ada(8), "empty"), [])
		assert.strictEqual(made.lastLine(), before)
	})
	it("an issue goes back to an earlier version: each differing field set back, each undoable", () => {
		const made = board()
		const { issues, goBack } = made
		issues.file({ id: "a", title: "One", priority: "low" }, ada(1), "k1")
		issues.edit("a", "title", "One", "Two", ada(2), "k2")
		const version = made.history("issue", "a").at(-1)?.seq ?? 0
		issues.edit("a", "title", "Two", "Three", ada(3), "k3")
		issues.edit("a", "priority", "low", "high", ada(4), "k4")
		issues.edit("a", "status", "backlog", "todo", ada(5), "k5")
		issues.edit("a", "status", "todo", "backlog", ada(6), "k6")
		refused("PeopleOnly", () => goBack.plan("issue", "a", version, bot(7)))
		refused("NotFound", () => goBack.plan("issue", "a", 999_999, ada(7)))
		const pulse = made.pulse()
		const plan = goBack.plan("issue", "a", version, ada(7))
		// status ended where it was then, so it isn't listed
		assert.deepStrictEqual(
			plan.lines.map((line) => [line.field, line.outcome]),
			[
				["title", "reverted"],
				["priority", "reverted"],
			],
		)
		assert.strictEqual(made.pulse(), pulse)
		assert.strictEqual(issues.get("a")?.title, "Three")
		assert.deepStrictEqual(goBack.run("issue", "a", plan.reviewed, ada(8), "g"), plan.lines)
		assert.deepStrictEqual([issues.get("a")?.title, issues.get("a")?.priority], ["Two", "low"])
		// going back is itself in history: undo its title line and the title is Three again
		const line = made.history("issue", "a").find((each) => each.field === "title" && each.at === 8)
		made.undo(line?.seq ?? 0, ada(9), "u")
		assert.strictEqual(issues.get("a")?.title, "Three")
	})

	it("issues are filtered by whose sub-issue they are, and by holding words from outside", () => {
		const { issues } = board()
		const ids = (filter: Parameters<typeof issues.list>[0]) =>
			issues
				.list(filter, { take: 10 })
				.entries.map((issue) => issue.id)
				.toSorted()
		issues.file({ id: "top", title: "Top" }, ada(1), "k1")
		issues.file({ id: "sub", title: "Sub", parent: "top" }, ada(2), "k2")
		issues.file({ id: "out", title: "From outside" }, { ...bot(3), outside: true }, "k3")
		assert.deepStrictEqual(ids({ parent: "top" }), ["sub"])
		assert.deepStrictEqual(ids({ parent: null }), ["out", "top"])
		assert.deepStrictEqual(ids({ outside: true }), ["out"])
		assert.deepStrictEqual(ids({ outside: false }), ["sub", "top"])
		// a person retitles it, but what it was made with still came from outside
		issues.edit("out", "title", "From outside", "Checked", ada(4), "k4")
		assert.deepStrictEqual(ids({ outside: true }), ["out"])
	})

	// KIR-1085: the Trust switch said an untrusted bot's new issues go to triage; they are filed as
	// anyone's are, marked as from outside, and its words say only that
	it("an untrusted bot's new issue is filed where it asks, marked as from outside", () => {
		const { issues } = board()
		issues.file({ id: "out", title: "From outside" }, { ...bot(3), outside: true }, "k3")
		assert.strictEqual(issues.get("out")?.status, "backlog")
	})

	it("holds back the lines of history its reader may not read, as a backup does", () => {
		const BOB = "bob@example.com"
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.people.invite(BOB, person(ADA, 1))
		made.people.join(BOB, "Bob", person(BOB, 1))
		made.bots.connect(CLAUDE_ID, "Claude", ada(2))
		made.docs.remember(CLAUDE_ID, "Claude", 3)
		made.issues.file({ id: "a", title: "First" }, bot(D1 + 20), "k2")
		// what the bot wrote its memory doc before it kept notes: the doc was its person's, and so were its lines
		const memoryDoc = `memory_${CLAUDE_ID.replace(/^agent_/u, "")}`
		sql.run(
			`INSERT INTO changes (key, type, record, field, was, now, by, kind, on_behalf, door, at, undoes, outside)
			 VALUES ('memory, from before', 'doc', ?, 'body', '"She likes tea."', '"She likes coffee."', ?, 'agent', NULL, 'mcp', ?, NULL, 0)`,
			memoryDoc,
			CLAUDE_ID,
			D1 + 10,
		)
		assert.deepStrictEqual(
			made.undoGroups.changes(today, person(BOB, D1 + 30)).map((line) => [line.record, line.field]),
			[["a", "created"]],
		)
		assert.deepStrictEqual(
			made.undoGroups.changes(today, person(ADA, D1 + 30)).map((line) => [line.record, line.field]),
			[
				["a", "created"],
				[memoryDoc, "body"],
			],
		)
	})

	// SEEN (KIR-1475): an automation's saved versions stood as changes to undo, counted toward the twenty
	// that need a yes and offered an Undo that answered "This can't be undone."
	it("counts as standing only the changes an undo can put back", () => {
		const made = board()
		made.bots.connect(CLAUDE_ID, "Claude", ada(2))
		made.issues.file({ id: "a", title: "First" }, bot(D1 + 1), "t1")
		made.automations.create({ id: "auto", title: "Nightly" }, bot(D1 + 2), "a1")
		made.automations.saveDraft(
			"auto",
			0,
			{
				trigger: { kind: "manual" },
				start: "look",
				steps: { look: { kind: "agent", prompt: "Say hello.", next: null } },
				bot: CLAUDE_ID,
				budget: 100,
			},
			bot(D1 + 3),
			"v1",
		)
		made.issues.edit("a", "priority", "none", "high", bot(D1 + 4), "e1")
		const { did } = made.timeline.of({ bot: CLAUDE_ID, kind: "changes", take: 10 }, ada(D1 + 5))
		assert.deepStrictEqual(
			did.flatMap((each) =>
				each._tag === "Changed"
					? [[each.line.type, each.line.field, each.line.standing, each.line.fixed]]
					: [],
			),
			[
				["issue", "priority", true, false],
				["automation", "latest", false, true],
				["automation", "created", true, false],
				["issue", "created", true, false],
			],
		)
		assert.strictEqual(made.standingCalledBy(CLAUDE_ID, D1, D1 + 86_400_000).length, 3)
		// the list a person puts back by lists only what can go back, so its count and Undo all agree
		assert.deepStrictEqual(
			made.undoGroups.changes(today, ada()).map((line) => [line.type, line.field]),
			[
				["issue", "created"],
				["automation", "created"],
				["issue", "priority"],
			],
		)
	})

	// SEEN (KIR-1169): a milestone a bot made was "Can't be shown here", with no project to name it under
	it("says a milestone's line is on the project it belongs to", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, bot(D1 + 1), "p1")
		made.milestones.create({ id: "ms", project: "p", name: "Beta" }, bot(D1 + 2), "ms1")
		assert.deepStrictEqual(
			made.undoGroups.changes(today, ada()).map((line) => [line.type, line.home?.title]),
			[
				["project", "Launch"],
				["milestone", "Launch"],
			],
		)
	})

	it("says what issue or project each line is on: a message's is the issue it sits on", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, bot(D1 + 1), "p1")
		made.issues.file({ id: "a", title: "First" }, bot(D1 + 2), "t1")
		made.messages.post(
			{ id: "m", homeType: "issue", home: "a", body: "Done soon" },
			bot(D1 + 3),
			"m1",
		)
		assert.deepStrictEqual(
			made.undoGroups.changes(today, ada()).map((line) => [line.type, line.home]),
			[
				[
					"project",
					{ type: "project", id: "p", number: null, title: "Launch", kind: "project", table: null },
				],
				[
					"issue",
					{ type: "issue", id: "a", number: 1, title: "First", kind: "issue", table: null },
				],
				[
					"message",
					{ type: "issue", id: "a", number: 1, title: "First", kind: "issue", table: null },
				],
			],
		)
		// put back by Ada: there is no longer that line to put back
		made.undo(made.undoGroups.changes(today, ada())[2]?.seq ?? 0, ada(D1 + 4), "u1")
		assert.deepStrictEqual(
			made.undoGroups.changes(today, ada()).map((line) => line.type),
			["project", "issue"],
		)
	})
})

/** What the import job sends: through the import door, at the original time. */
const door = (at: number): Actor => ({ ...person(ADA, at), door: "import" })
const started = () => {
	const made = board()
	made.people.invite(BEN, ada(2))
	made.people.join(BEN, "Ben", person(BEN, 3))
	made.imports.start("i1", "tracker", ada(10))
	made.imports.offer("i1", {
		people: [
			{ id: "u1", name: "Ben There", email: BEN },
			{ id: "u2", name: "Cy Outside", email: "cy@elsewhere.example" },
		],
		private: [{ id: "t9", name: "Secret team", seenBy: ["Ben There"] }],
	})
	return made
}

describe("an import", () => {
	it("moves only along its states, and only a person starts, matches or stops it", () => {
		const made = started()
		const { imports } = made
		refused("PeopleOnly", () => imports.start("i2", "tracker", claude))
		refused("PeopleOnly", () => imports.confirm("i1", {}, [], claude))
		assert.strictEqual(imports.start("i1", "tracker", ada(11)).startedAt, 10)
		refused("NotAllowedHere", () => imports.progress("i1", 1, 5))
		refused("BadInput", () => imports.confirm("i1", { u2: "cy@elsewhere.example" }, [], ada(12)))
		refused("BadInput", () => imports.confirm("i1", {}, ["t1"], ada(12)))
		const running = imports.confirm("i1", { u1: BEN, u2: null }, ["t9"], ada(12))
		assert.deepStrictEqual(
			[running.state, running.people, running.ticked],
			["running", { u1: BEN, u2: null }, ["t9"]],
		)
		refused("NotAllowedHere", () => imports.offer("i1", { people: [], private: [] }))
		imports.progress("i1", 3, 10)
		imports.progress("i1", 2, 10)
		assert.deepStrictEqual([imports.existing("i1").done, imports.existing("i1").total], [3, 10])
		const stale = imports.existing("i1")
		imports.progress("i1", 3, 10, { issues: 3 })
		assert.deepStrictEqual(
			imports.commit(stale, () => imports.finish("i1", { counts: stale.counts }, 19)),
			{ _tag: "Superseded" },
		)
		assert.deepStrictEqual(imports.existing("i1").counts, { issues: 3 })
		imports.finish("i1", { counts: { issues: 3 } }, 20)
		refused("NotAllowedHere", () => imports.stop("i1", ada(21)))
		assert.deepStrictEqual(
			[imports.existing("i1").state, imports.existing("i1").endedAt, imports.existing("i1").counts],
			["done", 20, { issues: 3 }],
		)
		imports.start("i3", "tracker", ada(30))
		assert.strictEqual(imports.stop("i3", ada(31)).state, "stopped")
		refused("NotFound", () => imports.stop("nope", ada(32)))
	})

	it("brings issues in quietly, oldest first, found by their old keys; a second run adds nothing", () => {
		const made = started()
		const { imports, issues, messages, contacts } = made
		made.issues.file({ id: "mine", title: "Here before" }, ada(5), "f0")
		imports.confirm("i1", { u1: BEN, u2: null }, [], ada(12))
		const bring = (run: string) => {
			const added = [
				{ id: "tracker:a", title: "Oldest", oldKey: "ENG-1", filedAt: 100, assignee: BEN },
				{ id: "tracker:b", title: "Newer", oldKey: "ENG-2", filedAt: 200 },
			].map((issue) => issues.import(issue, door(issue.filedAt), `import:${run}:${issue.id}`).added)
			const cy = contacts.mirror(
				{ source: "tracker", sourceId: "u2", name: "Cy Outside" },
				door(250),
				`import:${run}:u2`,
			)
			const message = messages.import(
				{
					id: "tracker:c1",
					homeType: "issue",
					home: "tracker:a",
					body: "From outside",
					author: cy.id,
					postedAt: 300,
				},
				door(300),
				`import:${run}:c1`,
			)
			return [...added, message.added]
		}
		assert.deepStrictEqual(bring("i1"), [true, true, true])
		assert.deepStrictEqual(
			[issues.get("tracker:a")?.number, issues.get("tracker:b")?.number],
			[2, 3],
		)
		assert.deepStrictEqual(
			issues.list({ text: "eng-2" }, { take: 5 }).entries.map((issue) => issue.id),
			["tracker:b"],
		)
		// assigned through the import door: nobody is told
		assert.strictEqual(made.notices.inbox(BEN).entries.length, 0)
		imports.finish("i1", { counts: { issues: 2, messages: 1 } }, 400)
		// a year of history is not unread, for a member now or one who joins later
		assert.strictEqual(made.notices.unreadIn(BEN, "issue", "tracker:a"), 0)
		made.people.invite("cat@example.com", ada(500))
		made.people.join("cat@example.com", "Cat", person("cat@example.com", 501))
		assert.strictEqual(made.notices.unreadIn("cat@example.com", "issue", "tracker:a"), 0)
		// another run of the same source brings nothing twice
		imports.start("i2", "tracker", ada(600))
		imports.confirm("i2", { u1: BEN, u2: null }, [], ada(601))
		assert.deepStrictEqual(bring("i2"), [false, false, false])
		// its record shows one line for the import
		issues.edit("tracker:a", "priority", "none", "high", ada(700), "after")
		assert.deepStrictEqual(
			made.activity("issue", "tracker:a").map((line) => [line.door, line.field]),
			[
				["import", "created"],
				["screen", "priority"],
			],
		)
	})

	// KIR-229: an import's comments and the contacts made for their authors go with its issues
	it("takes back the comments and the contacts it brought in too", () => {
		const made = started()
		const { imports, issues, messages, undoGroups } = made
		imports.confirm("i1", {}, [], ada(12))
		issues.import({ id: "tracker:x", title: "x", filedAt: 100 }, door(100), "import:i1:x")
		const cy = made.contacts.mirror(
			{ source: "tracker", sourceId: "u2", name: "Cy Outside" },
			door(101),
			"import:i1:contact:u2",
		)
		messages.import(
			{
				id: "tracker:c1",
				homeType: "issue",
				home: "tracker:x",
				body: "Seen too.",
				author: cy.id,
				postedAt: 102,
			},
			door(102),
			"import:i1:c1",
		)
		imports.finish("i1", { counts: { issues: 1, messages: 1 } }, 200)
		const ran = undoGroups.run(undoGroups.plan({ import: "i1" }, ada(301)), ada(301), "undo-import")
		assert.deepStrictEqual([ran.undone, ran.left], [3, 0])
		assert.deepStrictEqual(undoGroups.changes({ import: "i1" }, ada(302)), [])
		const restored = undoGroups.run({ undo: "undo-import" }, ada(303), "restore-import")
		assert.deepStrictEqual(restored.left, 0, JSON.stringify(restored.lines))
		assert.strictEqual(messages.get("tracker:c1")?.archived, false)
	})

	it("restores a member's imported post without giving the importer control of it", () => {
		const { channels, imports, messages, undoGroups } = started()
		imports.confirm("i1", { u1: BEN }, [], ada(12))
		channels.create({ id: "c1", title: "handoff" }, door(100), "import:i1:channel")
		messages.import(
			{ id: "m1", homeType: "channel", home: "c1", body: "From Ben", author: BEN, postedAt: 101 },
			door(101),
			"import:i1:m1",
		)
		imports.finish("i1", { counts: { channels: 1, messages: 1 } }, 200)
		const preview = undoGroups.plan({ import: "i1" }, ada(300))
		undoGroups.run(preview, ada(301), "back")
		assert.strictEqual(messages.get("m1")?.archived, true)
		const restored = undoGroups.run({ undo: "back" }, ada(302), "restore")
		assert.strictEqual(restored.undone, 2, JSON.stringify(restored.lines))
		assert.strictEqual(messages.get("m1")?.archived, false)
		refused("NotYours", () => messages.edit("m1", "archived", false, true, ada(303), "hide"))
	})

	it("leaves an imported channel open for posts added after import", () => {
		const { channels, imports, messages, undoGroups } = started()
		imports.confirm("i1", {}, [], ada(12))
		channels.create({ id: "c1", title: "handoff" }, door(100), "import:i1:channel")
		messages.import(
			{ id: "m1", homeType: "channel", home: "c1", body: "Older", author: ADA, postedAt: 101 },
			door(101),
			"import:i1:m1",
		)
		imports.finish("i1", { counts: { channels: 1, messages: 1 } }, 200)
		messages.post(
			{ id: "m2", homeType: "channel", home: "c1", body: "Follow up" },
			person(BEN, 201),
			"post",
		)
		const preview = undoGroups.plan({ import: "i1" }, ada(300))
		assert.strictEqual(preview.run.left, 1)
		const run = undoGroups.run(preview, ada(301), "back")
		assert.strictEqual(run.undone, 1)
		assert.strictEqual(channels.get("c1")?.archived, false)
		assert.strictEqual(messages.get("m1")?.archived, true)
		assert.strictEqual(messages.get("m2")?.archived, false)
	})

	it("is taken back by one group undo, read as its own key range", () => {
		const made = started()
		const { imports, issues, undoGroups } = made
		imports.confirm("i1", {}, [], ada(12))
		for (const [index, id] of ["x", "y", "z"].entries()) {
			issues.import(
				{ id: `tracker:${id}`, title: id, filedAt: 100 + index },
				door(100 + index),
				`import:i1:${id}`,
			)
		}
		// a key that only starts the same way is not this import's
		issues.file({ id: "near", title: "Near" }, ada(150), "import:i10:x")
		imports.finish("i1", { counts: { issues: 3 } }, 200)
		refused("NotFound", () => undoGroups.plan({ import: "nope" }, ada(300)))
		refused("PeopleOnly", () => undoGroups.changes({ import: "i1" }, claude))
		assert.deepStrictEqual(
			undoGroups.changes({ import: "i1" }, ada(300)).map((line) => line.record),
			["tracker:x", "tracker:y", "tracker:z"],
		)
		const ran = undoGroups.run(undoGroups.plan({ import: "i1" }, ada(301)), ada(301), "undo-import")
		assert.deepStrictEqual([ran.undone, ran.left], [3, 0])
		// what is already put back is not taken again
		assert.deepStrictEqual(undoGroups.changes({ import: "i1" }, ada(302)), [])
		assert.strictEqual(
			undoGroups.run(undoGroups.plan({ import: "i1" }, ada(303)), ada(303), "undo-import-2").undone,
			0,
		)
		assert.deepStrictEqual(
			["tracker:x", "tracker:y", "tracker:z", "near"].map((id) => issues.get(id)?.archived),
			[true, true, true, false],
		)
	})

	it("a key with this workspace's own prefix finds its own issue, not one imported with that key", () => {
		const made = started()
		made.settings.setPrefix("ENG")
		made.issues.file({ id: "one", title: "One" }, ada(5), "f1")
		made.issues.file({ id: "two", title: "Two" }, ada(6), "f2")
		made.imports.confirm("i1", {}, [], ada(12))
		made.issues.import(
			{ id: "tracker:t", title: "Theirs", oldKey: "ENG-2", filedAt: 50 },
			door(50),
			"import:i1:t",
		)
		made.issues.import(
			{ id: "tracker:o", title: "Ops", oldKey: "OPS-1", filedAt: 60 },
			door(60),
			"import:i1:o",
		)
		const found = (text: string) =>
			made.issues.list({ text }, { take: 5 }).entries.map((issue) => issue.id)
		assert.deepStrictEqual(found("ENG-2"), ["two"])
		assert.deepStrictEqual(found("ops-1"), ["tracker:o"])
		assert.deepStrictEqual(found("OPS-3"), ["tracker:t"])
	})
})

/** A document as a source reads it, with some fields changed. */
const document = (id: string, more: Partial<TrackerDocument>): TrackerDocument => ({
	id,
	title: ` Doc ${id} `,
	content: `Words of ${id}`,
	createdAt: 40,
	creatorId: "u1",
	projectId: null,
	issueId: null,
	teamId: null,
	...more,
})

/** An issue as a source reads it, with some fields changed. */
const issue = (id: string, more: Partial<TrackerIssue>): TrackerIssue => ({
	id,
	key: `ENG-${id}`,
	title: `Issue ${id}`,
	description: "Words",
	createdAt: 20,
	creatorId: "u1",
	group: "started",
	priority: 2,
	assigneeId: "u1",
	projectId: "p",
	parentId: null,
	teamId: "open",
	...more,
})

describe("a tracker import's pages", () => {
	it("checks both issues against this import's selection even if both are here already", () => {
		const made = started()
		const offered = made.imports.existing("i1").offered
		made.imports.confirm("i1", {}, ["t9"], ada(12))
		makeTrackerImport(made, "i1", 100).page("issues", [
			issue("1", { teamId: "t9" }),
			issue("2", {}),
		])
		made.imports.finish("i1", { counts: { issues: 2 } }, 110)
		const begin = (id: string, ticked: ReadonlyArray<string>) => {
			made.imports.start(id, "tracker", ada(120))
			made.imports.offer(id, offered)
			made.imports.confirm(id, {}, ticked, ada(121))
			return makeTrackerImport(made, id, 122)
		}
		const excluded = begin("i2", [])
		const relations = [
			{ id: "r1", kind: "blocks", from: "1", fromTeamId: "t9", to: "2", toTeamId: "open" },
			{ id: "r2", kind: "duplicate", from: "2", fromTeamId: "open", to: "1", toTeamId: "t9" },
		]
		const before = made.lastLine()
		assert.deepStrictEqual(excluded.page("relations", relations), {
			counts: { relations: 0 },
			left: [],
		})
		assert.deepStrictEqual(made.links.of("issue", "tracker:1"), [])
		assert.isNull(made.issues.get("tracker:2")?.original)
		assert.strictEqual(made.lastLine(), before)
		made.imports.finish("i2", { counts: {} }, 130)
		const included = begin("i3", ["t9"])
		assert.deepStrictEqual(included.page("relations", relations).counts, { relations: 2 })
		assert.strictEqual(made.issues.get("tracker:2")?.original, "tracker:1")
		assert.deepStrictEqual(included.page("relations", relations).counts, { relations: 0 })
	})

	it("keeps excluded projects and their documents out while bringing in shared projects", () => {
		const made = started()
		made.imports.confirm("i1", {}, [], ada(12))
		made.projects.create({ id: "tracker:earlier", title: "Earlier" }, ada(13), "earlier")
		made.issues.file({ id: "tracker:1", title: "Here" }, ada(14), "here")
		const run = makeTrackerImport(made, "i1", 100)
		const project = { name: "Plan", description: "", createdAt: 20, creatorId: null, leadId: null }
		const shared = ["t9", "open"]
		assert.deepStrictEqual(
			run.page("projects", [
				{ ...project, id: "private", teamIds: ["t9"] },
				{ ...project, id: "shared", name: "Shared", teamIds: shared },
			]),
			{ counts: { projects: 1 }, left: [] },
		)
		assert.isUndefined(made.projects.get("tracker:private"))
		assert.deepStrictEqual(
			run.page("documents", [
				{ ...document("a", { issueId: "1" }), issueTeamId: "t9" },
				{ ...document("b", { projectId: "earlier" }), projectTeamIds: ["t9"] },
				{ ...document("c", { projectId: "shared" }), projectTeamIds: shared },
			]),
			{ counts: { documents: 1, files: 0 }, left: [] },
		)
		assert.isUndefined(made.docs.get("tracker:a"))
		assert.isUndefined(made.docs.get("tracker:b"))
		assert.strictEqual(made.docs.get("tracker:c")?.project, "tracker:shared")
		run.page("issues", [
			{
				...issue("2", { parentId: "1", projectId: "earlier" }),
				parentTeamId: "t9",
				projectTeamIds: ["t9"],
			},
		])
		assert.isNull(made.issues.get("tracker:2")?.parent)
		assert.isNull(made.issues.get("tracker:2")?.project)
	})

	it("checks for a live channel name even when it matches an archived id", () => {
		const made = started()
		made.imports.confirm("i1", {}, [], ada(12))
		made.channels.create({ id: "c1", title: "Old" }, ada(13), "old")
		made.channels.edit("c1", "archived", false, true, ada(14), "away")
		made.channels.create({ id: "c2", title: "C1" }, ada(15), "live")
		const run = makeTrackerImport(made, "i1", 100)
		run.page("channels", [
			{ id: "new", name: "c1", description: "", createdAt: 20, creatorId: null, teamId: null },
		])
		assert.strictEqual(made.channels.get("tracker:new")?.title, "c1 (imported)")
	})

	it("names a writer the source did not list by the name its comment gives", () => {
		const made = started()
		made.imports.confirm("i1", { u1: BEN, u2: null }, [], ada(12))
		const run = makeTrackerImport(made, "i1", 100)
		run.page("issues", [issue("1", { projectId: null })])
		run.page("comments", [
			{
				id: "c1",
				issueId: "1",
				body: "Seen it",
				authorId: "passer",
				authorName: "passer",
				createdAt: 30,
				parentId: null,
			},
			{ id: "c2", issueId: "1", body: "Me too", authorId: "ghost", createdAt: 31, parentId: null },
		])
		const [first, second] = made.messages.thread("issue", "tracker:1")
		assert.deepStrictEqual(
			[made.contacts.get(first?.author ?? "")?.name, made.contacts.get(second?.author ?? "")?.name],
			["passer", "Someone"],
		)
	})

	it("maps the source's records, leaves an unticked private team out, and marks outside words", () => {
		const made = started()
		made.imports.confirm("i1", { u1: BEN, u2: null }, [], ada(12))
		const run = makeTrackerImport(made, "i1", 100)
		assert.deepStrictEqual(
			run.page("projects", [
				{
					id: "p",
					name: " Launch ",
					description: "",
					createdAt: 10,
					creatorId: "u1",
					leadId: "u1",
				},
			]),
			{ counts: { projects: 1 }, left: [] },
		)
		assert.deepStrictEqual(
			run.page("issues", [
				issue("1", {}),
				issue("2", {
					parentId: "1",
					assigneeId: "u2",
					creatorId: "u2",
					group: "completed",
					priority: 0,
				}),
				issue("3", { teamId: "t9" }),
				issue("4", { group: "canceled" }),
			]),
			{ counts: { issues: 3 }, left: [] },
		)
		const [one, two, four] = ["1", "2", "4"].map((id) => made.issues.get(`tracker:${id}`))
		assert.deepStrictEqual(
			[one?.status, one?.priority, one?.assignee, one?.project, one?.title],
			["in_progress", "high", BEN, "tracker:p", "Issue 1"],
		)
		assert.deepStrictEqual(
			[two?.parent, two?.project, two?.status, two?.priority, two?.assignee],
			["tracker:1", "tracker:p", "done", "none", null],
		)
		assert.strictEqual(made.issues.get("tracker:3"), undefined)
		assert.strictEqual(four?.status, "canceled")
		// a member's words are inside; someone else's are outside
		assert.deepStrictEqual(made.outside("issue", "tracker:1"), [])
		assert.deepStrictEqual(made.outside("issue", "tracker:2"), ["created"])
		assert.deepStrictEqual(
			run.page("comments", [
				{ id: "c1", issueId: "1", body: "Mine", authorId: "u1", createdAt: 30, parentId: null },
				{ id: "c2", issueId: "1", body: "Theirs", authorId: "u2", createdAt: 31, parentId: "c1" },
				{ id: "c3", issueId: "3", body: "Left out", authorId: "u1", createdAt: 32, parentId: null },
			]),
			{ counts: { comments: 2 }, left: [] },
		)
		const thread = made.messages.thread("issue", "tracker:1")
		assert.deepStrictEqual(
			thread.map((message) => [message.author, message.parent]),
			[
				[BEN, null],
				["tracker:u2", "tracker:c1"],
			],
		)
		assert.deepStrictEqual(
			run.page("relations", [
				{ id: "r1", kind: "blocks", from: "1", to: "4" },
				{ id: "r2", kind: "duplicate", from: "4", to: "1" },
			]),
			{ counts: { relations: 2 }, left: [] },
		)
		assert.strictEqual(made.issues.get("tracker:4")?.original, "tracker:1")
		// every page again: nothing twice
		assert.deepStrictEqual(run.page("issues", [issue("1", {}), issue("4", {})]), {
			counts: { issues: 0 },
			left: [],
		})
	})

	it("brings documents in where they sat: on a project, under an issue, or at the top; a private team's stay out", () => {
		const made = started()
		made.imports.confirm("i1", { u1: BEN, u2: null }, [], ada(12))
		const run = makeTrackerImport(made, "i1", 100)
		run.page("projects", [
			{ id: "p", name: "Launch", description: "", createdAt: 10, creatorId: "u1", leadId: "u1" },
		])
		// issue 3 is the private team's, and it is not ticked in
		run.page("issues", [issue("1", {}), issue("3", { teamId: "t9" })])
		const page = [
			document("a", { projectId: "p" }),
			document("b", { issueId: "1", creatorId: "u2" }),
			document("c", {}),
			// what must stay out: on the private team's issue, of the private team itself, on a project that never came
			document("x", { issueId: "3" }),
			document("y", { teamId: "t9" }),
			document("z", { projectId: "never" }),
		]
		assert.deepStrictEqual(run.page("documents", page), {
			counts: { documents: 3, files: 0 },
			left: [],
		})
		const [a, b, c] = ["a", "b", "c"].map((id) => made.docs.get(`tracker:${id}`))
		assert.deepStrictEqual(
			[a?.title, a?.text, a?.home, a?.project, a?.createdAt],
			["Doc a", "Words of a", null, "tracker:p", 40],
		)
		// a doc on an issue names no project of its own: it shows its issue's
		assert.deepStrictEqual([b?.home, b?.project], ["issue:tracker:1", null])
		assert.deepStrictEqual([c?.home, c?.project], [null, null])
		for (const id of ["x", "y", "z"]) {
			assert.isUndefined(made.docs.get(`tracker:${id}`), id)
		}
		// nothing of the left-out documents is anywhere on the board
		assert.isFalse(JSON.stringify(made.backup().tables).includes("Words of x"))
		assert.isFalse(JSON.stringify(made.backup().tables).includes("Words of y"))
		// a member's words are inside; someone else's are outside, as an imported issue's are
		assert.deepStrictEqual(made.outside("doc", "tracker:a"), [])
		assert.deepStrictEqual(made.outside("doc", "tracker:b"), ["created"])
		// quiet: nobody is told
		assert.strictEqual(made.notices.inbox(BEN).entries.length, 0)
		assert.strictEqual(made.notices.inbox(ADA).entries.length, 0)
		// a second run adds nothing, and leaves a doc edited here since as it is
		const edited = made.docs.save("tracker:a", a?.body ?? "", "Edited here.", ada(500), "edit-a")
		assert.deepStrictEqual(
			run.page("documents", [document("a", { projectId: "p", content: "Changed there" })]),
			{ counts: { documents: 0 }, left: [] },
		)
		assert.deepStrictEqual(run.page("documents", page), { counts: { documents: 0 }, left: [] })
		assert.strictEqual(made.docs.get("tracker:a")?.text, edited.text)
		// the import's undo takes the docs back with the rest
		made.undoGroups.run(made.undoGroups.plan({ import: "i1" }, ada(600)), ada(600), "undo-docs")
		assert.deepStrictEqual(
			["b", "c"].map((id) => made.docs.get(`tracker:${id}`)?.archived),
			[true, true],
		)
		assert.strictEqual(made.issues.get("tracker:1")?.archived, true)
	})

	it("brings a sub-issue too deep in under its nearest ancestor, linked to its old parent; the undo takes all back", () => {
		const made = started()
		made.imports.confirm("i1", { u1: BEN }, [], ada(12))
		const run = makeTrackerImport(made, "i1", 100)
		run.page("projects", [
			{
				id: "p",
				name: "Launch",
				description: "Ship it.",
				createdAt: 10,
				creatorId: "u1",
				leadId: null,
				initiatives: ["Growth", "Q1"],
			},
		])
		assert.strictEqual(
			made.projects.get("tracker:p")?.description,
			"Ship it.\n\nInitiative: Growth, Q1",
		)
		// a chain seven deep: kira takes five
		const chain = ["1", "2", "3", "4", "5", "6", "7"].map((id, at) =>
			issue(id, { parentId: at === 0 ? null : String(at), createdAt: 20 + at }),
		)
		assert.deepStrictEqual(run.page("issues", chain), { counts: { issues: 7 }, left: [] })
		assert.deepStrictEqual(
			["5", "6", "7"].map((id) => made.issues.get(`tracker:${id}`)?.parent),
			["tracker:4", "tracker:4", "tracker:4"],
		)
		const moved = (id: string, was: string) =>
			made.links
				.of("issue", `tracker:${id}`)
				.some((link) => link.kind === "refs" && link.other.id === `tracker:${was}` && link.on)
		assert.deepStrictEqual([moved("6", "5"), moved("7", "6"), moved("5", "4")], [true, true, false])
		// once more: nothing twice
		assert.deepStrictEqual(run.page("issues", chain), { counts: { issues: 0 }, left: [] })
		made.undoGroups.run(made.undoGroups.plan({ import: "i1" }, ada(400)), ada(400), "undo-deep")
		assert.isFalse(moved("6", "5"))
		assert.strictEqual(made.issues.get("tracker:7")?.archived, true)
	})
})

describe("stars as an answer carries them", () => {
	it("leave out a star of a type this side doesn't know, and keep the rest", () => {
		const decode = Schema.decodeUnknownSync(StarredList)
		const known = {
			type: "doc",
			id: "d",
			title: "Plan",
			number: null,
			status: "",
			archived: false,
		} as const
		assert.deepStrictEqual(
			decode([known, { ...known, type: "dashboard", id: "x" }, { ...known, id: 5 }]),
			[known],
		)
	})
})

// A new workspace starts empty: claiming sets the prefix and adds the first person, and makes no
// channel and no bot for anyone.
describe("claiming a workspace", () => {
	it("makes no channel and no bot, and the backup of a new workspace holds neither", () => {
		const made = makeBoard(memory())
		const first = person("ada@example.com", 1)
		made.claim("KIR", "ada@example.com", "Ada", first)
		assert.lengthOf(made.channels.list("ada@example.com"), 0)
		assert.lengthOf(made.hosted.of("ada@example.com"), 0)
		// the backup of it holds no channel and no bot either
		const kept = made.backup()
		assert.lengthOf(kept.tables["channels"] ?? [], 0)
		assert.lengthOf(kept.tables["hosted_bots"] ?? [], 0)
		assert.lengthOf(kept.tables["hosted_bot_defaults"] ?? [], 0)
		made.people.invite("ben@example.com", person("ada@example.com", 2))
		made.people.join("ben@example.com", "Ben", person("ben@example.com", 3))
		assert.lengthOf(made.channels.list("ben@example.com"), 0)
		// a refused claim leaves nothing behind
		const other = makeBoard(memory())
		other.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
		assert.throws(
			() => other.claim("KIR", "cat@example.com", "Cat", person("cat@example.com", 2)),
			"Only the person claiming the workspace picks its prefix.",
		)
		assert.lengthOf(other.channels.list("ada@example.com"), 0)
	})
})
