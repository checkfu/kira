import { Option, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { copyRefused, folderRefused, foldersOf, SetupAnswer } from "../src/SetupWords.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What makes a new worktree ready on a person's machine: anyone may write it, and only the machine's
// owner says that it may run there.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"a".repeat(32)}`
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)
const PLAN = { script: "bun install", copy: ".env\nconfig/*.json" } as const
const COPIED = { names: [".env"], count: 1 }

/** Ada's session on her machine, not started there yet, in a project whose setup Ben wrote. */
const asked = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	made.machines.saidAcp(MINI, true)
	made.projects.create({ id: "p1", title: "Launch" }, ada(2), "p1")
	made.projects.edit("p1", "setup_script", null, PLAN.script, ben(3), "p2")
	made.projects.edit("p1", "copy_files", null, PLAN.copy, ben(3), "p3")
	made.code.start(
		{ id: "s1", title: "Fix login", machine: MINI, harness: "acp", project: "p1" },
		ada(4),
		"k1",
	)
	made.codeSetup.told("s1", { _tag: "Asks" }, 4)
	return { made, sql, setup: made.codeSetup }
}
const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("what makes a worktree ready", () => {
	it("is answered by the machine's owner alone, as a person", () => {
		const { setup } = asked()
		const no = { _tag: "No", plan: PLAN } as const
		assert.strictEqual(
			refusedAs(() => setup.answer("s1", no, ben(5))),
			"NotYours",
		)
		assert.strictEqual(
			refusedAs(() => setup.answer("s1", no, { ...ada(5), kind: "agent" })),
			"PeopleOnly",
		)
		assert.isNull(setup.wanted("s1").answer)
		assert.deepStrictEqual(setup.shown("s1", ben(5)), {
			state: { _tag: "Asks" },
			asked: null,
			yours: false,
		})
		assert.deepStrictEqual(setup.shown("s1", ada(5)).asked, PLAN)
		assert.deepStrictEqual(setup.answer("s1", no, ada(6)), { machine: MINI })
		assert.deepStrictEqual(setup.wanted("s1").answer, no)
	})

	it("is gone without as it was read: one character changed is refused, and the no given stays for the old text", () => {
		const { made, setup } = asked()
		const no = { _tag: "No", plan: PLAN } as const
		setup.answer("s1", no, ada(5))
		made.projects.edit("p1", "setup_script", PLAN.script, "bun install;", ben(6), "p4")
		assert.strictEqual(
			refusedAs(() => setup.answer("s1", no, ada(7))),
			"Changed",
		)
		// what its machine reads: the new text beside a no that is not for it
		const wanted = setup.wanted("s1")
		assert.strictEqual(wanted.plan.script, "bun install;")
		assert.deepStrictEqual(wanted.answer, no)
	})

	it("takes no yes: that is said on the machine, and one kept from before reads as none", () => {
		const { sql, setup } = asked()
		const yes = JSON.stringify({ _tag: "Yes", plan: PLAN })
		assert.isTrue(Option.isNone(Schema.decodeUnknownOption(SetupAnswer)(JSON.parse(yes))))
		sql.run("UPDATE code_sessions SET setup_answer = ? WHERE id = 's1'", yes)
		assert.isNull(setup.wanted("s1").answer)
	})

	it("is run again, or gone without, for the run that failed and no other", () => {
		const { sql, setup } = asked()
		const failed = (run: number) =>
			setup.told("s1", { _tag: "Failed", run, code: 1, copied: COPIED, output: "no network" }, 5)
		const again = { _tag: "RunAgain", run: 1 } as const
		assert.strictEqual(
			refusedAs(() => setup.answer("s1", again, ada(5))),
			"Changed",
		)
		failed(1)
		setup.answer("s1", again, ada(6))
		failed(2)
		assert.strictEqual(
			refusedAs(() => setup.answer("s1", again, ada(7))),
			"Changed",
		)
		setup.answer("s1", { _tag: "StartAnyway", run: 2 }, ada(8))
		// what the script wrote is for the machine's owner alone, and in no backup
		assert.include(JSON.stringify(setup.shown("s1", ada(9))), "no network")
		assert.notInclude(JSON.stringify(setup.shown("s1", ben(9))), "no network")
		const kept = JSON.stringify(backup(sql))
		assert.include(kept, "Fix login")
		assert.notInclude(kept, "no network")
	})

	it("keeps its session in its machine's sight while the script runs, also once archived", () => {
		const { made, setup } = asked()
		setup.told("s1", { _tag: "Running", run: 1, copied: COPIED, output: "" }, 5)
		assert.strictEqual(
			refusedAs(() => made.code.steered("s1", ada(5))),
			"Unavailable",
		)
		made.code.edit("s1", "archived", false, true, ada(5), "a1")
		assert.deepStrictEqual(
			made.code.onMachine(MINI).map(({ id, endAskedAt }) => [id, endAskedAt]),
			[["s1", 5]],
		)
		setup.told("s1", { _tag: "Failed", run: 1, code: null, copied: COPIED, output: "" }, 6)
		assert.deepStrictEqual(made.code.onMachine(MINI), [])
	})

	it("ends a setup first reported after archive", () => {
		const { made, setup } = asked()
		made.code.edit("s1", "archived", false, true, ada(5), "a1")
		assert.deepStrictEqual(made.code.onMachine(MINI), [])
		setup.told("s1", { _tag: "Running", run: 1, copied: COPIED, output: "" }, 6)
		assert.deepStrictEqual(
			made.code.onMachine(MINI).map(({ endAskedAt }) => endAskedAt),
			[5],
		)
	})

	it("tells its machine's owner alone, once each, until it doesn't, and lists no row", () => {
		const { made, setup } = asked()
		const unread = (who: string) =>
			made.notices
				.inbox(who)
				.entries.flatMap(({ state, excerpt }) => (state === "unread" ? [excerpt] : []))
		const listed = () => made.code.list(ADA, {}, { take: 5 }).entries[0]?.setupWaits
		const run = (tag: "Running" | "Failed", of: number, output = "", at = 9) => {
			const how = { run: of, copied: COPIED, output }
			setup.told(
				"s1",
				tag === "Failed" ? { _tag: tag, ...how, code: 1 } : { _tag: tag, ...how },
				at,
			)
		}
		// the telling is the owner's alone, and takes no row: its machine reads the asking
		assert.deepStrictEqual([unread(ADA), listed()], [[], "asks"])
		// allowed there: what they were told is settled, and nobody is told it runs
		run("Running", 1)
		assert.deepStrictEqual([unread(ADA), listed()], [[], null])
		run("Failed", 1, "no network")
		assert.deepStrictEqual([unread(ADA), listed()], [[], "failed"])
		// the same run said again: said once
		run("Failed", 1, "no network at all", 11)
		assert.deepStrictEqual(unread(ADA), [])
		// answered: it is the machine's turn. The next run that fails is told anew
		setup.answer("s1", { _tag: "RunAgain", run: 1 }, ada(12))
		assert.isNull(listed())
		run("Running", 2, "", 13)
		run("Failed", 2, "no network", 14)
		assert.deepStrictEqual([unread(ADA), listed()], [[], "failed"])
		setup.answer("s1", { _tag: "StartAnyway", run: 2 }, ada(15))
		assert.deepStrictEqual(unread(ADA), [])
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		// what it wrote is in no notice
		assert.notInclude(JSON.stringify(made.notices.inbox(ADA)), "no network")
	})

	it("tells nobody of a script cut off because its owner ended the session", () => {
		const { made, setup } = asked()
		setup.told("s1", { _tag: "Running", run: 1, copied: COPIED, output: "" }, 5)
		made.code.askEnd("s1", 6)
		setup.told("s1", { _tag: "Failed", run: 1, code: null, copied: COPIED, output: "" }, 7)
		const { entries } = made.notices.inbox(ADA)
		assert.deepStrictEqual(
			entries.filter(({ state }) => state === "unread"),
			[],
		)
		assert.isNull(made.code.get("s1")?.setupWaits)
	})

	it("copies files from inside the repository only", () => {
		const { made } = asked()
		for (const name of [".env", ".env*", "config/*.json", "apps/web/.env.local", "a..b"]) {
			assert.isNull(copyRefused(name), name)
		}
		for (const [at, name] of [
			"../other/.env",
			"config/../../.env",
			"..",
			"/etc/passwd",
			"~/.ssh/id_ed25519",
			String.raw`C:\keys`,
			String.raw`a\..\b`,
			"!.env",
			"--exclude-from=/etc/passwd",
		].entries()) {
			assert.isNotNull(copyRefused(name), name)
			assert.strictEqual(
				refusedAs(() =>
					made.projects.edit("p1", "copy_files", PLAN.copy, `.env\n${name}`, ben(6), `b${at}`),
				),
				"BadInput",
			)
		}
	})
	it("checks out folders of the repository by plain paths only", () => {
		const { made } = asked()
		assert.isNull(made.projects.get("p1")?.checkout_paths ?? null)
		made.projects.edit("p1", "checkout_paths", null, "apps/web/\n\npackages/ü i", ben(5), "c1")
		const held = made.projects.get("p1")?.checkout_paths ?? ""
		assert.deepStrictEqual(foldersOf(held), ["apps/web", "packages/ü i"])
		for (const [at, name] of [
			"../other",
			"apps/../..",
			"/etc",
			"./apps",
			"apps//web",
			"~/code",
			"--stdin",
			"!apps",
			"apps/*",
			String.raw`apps\web`,
			'"apps"',
			"a".repeat(201),
		].entries()) {
			assert.isNotNull(folderRefused(name), name)
			assert.strictEqual(
				refusedAs(() =>
					made.projects.edit("p1", "checkout_paths", held, `docs\n${name}`, ben(6), `f${at}`),
				),
				"BadInput",
			)
		}
	})
})
