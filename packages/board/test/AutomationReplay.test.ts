import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { runInput } from "../src/AutomationFill.ts"
import { graphOf, OUTPUT_MOST, SECRET_SHOWN } from "../src/AutomationGraph.ts"
import type { Definition } from "../src/Automations.ts"
import { ranStep, withWritten } from "../src/AutomationTrace.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { ranScript } from "./scripts.ts"

// A run's page reads what started it and each step filled in, and runs it again with the same
// delivery or a changed one.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)

const triage: Definition = {
	trigger: { kind: "webhook" },
	start: "read",
	steps: {
		read: {
			kind: "agent",
			prompt: "Read {{trigger.body.title}} by {{trigger.body.who.name}}.",
			next: "file",
		},
		file: {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/{{trigger.body.who.name}}",
			headers: { "X-Api-Key": "Bearer {{trigger.body.token}}" },
			body: "{{nodes.read.output.text}} {{nodes.read.output.tags}} {{nodes.read.output.gone}}",
			next: null,
		},
	},
	bot: BOT,
	budget: 100,
}
/** Its first step alone: with no web request, nothing it reads by itself is from outside. */
const asksOnly: Definition = {
	...triage,
	steps: {
		read: { kind: "agent", prompt: "Read {{trigger.body.title}}.", next: null },
	},
}
const delivered = { title: "Crash", who: { name: "Bea" }, token: "whsec_123", n: 2 }
const ran = {
	id: "a1.1",
	automation: "a1",
	cause: { kind: "webhook" },
	forPerson: ADA,
	outside: true,
}
const trigger = runInput(ran, JSON.stringify(delivered))
const read = { text: "It crashed.", tags: ["a", "b"] }

/** The automation on, with one webhook run that ended as asked. */
const ended = (how: "failed" | "done" = "done", definition: Definition = triage) => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.automations.create({ id: "a1", title: "Triage" }, ada(3), "a1")
	const saved = made.automations.saveDraft("a1", 0, definition, ada(4), "d1")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(5), "on")
	const admitted = made.automations.admit(
		"a1",
		{ key: "hook:1", cause: { kind: "webhook" }, outside: true, input: JSON.stringify(delivered) },
		6,
	)
	assert.strictEqual(admitted.outcome, "admitted")
	made.automations.ended("a1.1", how, 0, 8)
	/** What a run was given, as kept: nothing hidden. */
	const given = (run: string) =>
		rows(
			sql,
			Schema.Struct({ input: Schema.NullOr(Schema.String) }),
			"SELECT input FROM automation_runs WHERE id = ?",
			run,
		)[0]?.input
	return { ...made, given }
}
type Board = ReturnType<typeof ended>
const words = (made: Board, run: string) => {
	const { started } = made.automations.runRead(run)
	return started.kind === "input" ? started.words : started.kind
}
const refused = (run: () => void): string => {
	try {
		run()
	} catch (error) {
		if (isRefused(error)) {
			return error.message
		}
		throw error
	}
	return "not refused"
}

describe("a step filled in as kira reads it", () => {
	it("fills from what started it and the steps before, with credentials hidden", () => {
		const steps = withWritten(
			triage,
			[ranStep({ step: "read", output: read }), ranStep({ step: "file" })],
			trigger,
		)
		assert.deepStrictEqual(
			steps.map((step) => step.filled),
			[
				"Read Crash by Bea.",
				`POST https://hooks.example.com/Bea\nX-Api-Key: ${SECRET_SHOWN}\n\nIt crashed. ["a","b"] `,
			],
		)
	})

	it("fills a request as the host's own script does", () => {
		const made = graphOf(triage, () => false, {}, { dry: true })
		assert.ok("graph" in made)
		const script = made.graph.nodes["file"]?.["script"]
		assert.ok(typeof script === "string")
		// the script Checkfu runs for a try, run here: what kira fills must be what it would send
		const sent = Schema.decodeUnknownSync(
			Schema.Struct({ would_send: Schema.Struct({ url: Schema.String, body: Schema.String }) }),
		)(ranScript(script, { body: trigger }, { read: { output: read } })).would_send
		const [, filed] = withWritten(
			triage,
			[ranStep({ step: "read", output: read }), ranStep({ step: "file" })],
			trigger,
		)
		assert.strictEqual(
			filed?.filled,
			`POST ${sent.url}\nX-Api-Key: ${SECRET_SHOWN}\n\n${sent.body}`,
		)
	})

	it("leaves as written what it does not hold, and fills from an output too long to show", () => {
		const alone = withWritten(triage, [ranStep({ step: "file" })], trigger)
		assert.include(alone[0]?.filled, "{{nodes.read.output.text}}")
		const long = { text: "short", more: "x".repeat(OUTPUT_MOST * 2) }
		const [first, second] = withWritten(
			triage,
			[ranStep({ step: "read", output: long }), ranStep({ step: "file" })],
			trigger,
		)
		assert.isString(first?.output)
		assert.include(second?.filled, "\n\nshort ")
	})

	it("says nothing is filled where the words hold nothing to fill", () => {
		const plain: Definition = {
			...triage,
			steps: { read: { kind: "agent", prompt: "Read it.", next: null } },
		}
		assert.isNull(withWritten(plain, [ranStep({ step: "read" })], trigger)[0]?.filled)
	})
})

describe("running it again", () => {
	it("starts a new run of the live version with the same delivery, as many times as asked", () => {
		const made = ended()
		const next = { ...triage, budget: 50 }
		const saved = made.automations.saveDraft("a1", 1, next, ada(9), "d2")
		made.automations.turnOn("a1", 2, saved.digest, {}, ada(10), "on2")
		const first = made.automations.runAgain("a1.1", ada(11), "g1")
		const second = made.automations.runAgain("a1.1", ada(12), "g2")
		assert.deepStrictEqual(
			[first, second],
			[
				{ outcome: "admitted", run: "a1.2" },
				{ outcome: "admitted", run: "a1.3" },
			],
		)
		assert.deepStrictEqual(made.given("a1.2"), JSON.stringify(delivered))
		const again = made.automations.run("a1.2")
		assert.deepStrictEqual(
			[again?.version, again?.cause.kind, again?.outside, again?.forPerson],
			[2, "webhook", true, ADA],
		)
		// KIR-1092: what it was had from is kept as a value, not read out of its key
		assert.deepStrictEqual(again?.from, { _tag: "Again", of: "a1.1" })
		assert.deepStrictEqual(made.automations.run("a1.1")?.from, null)
	})

	it("shows what it was given with credentials hidden, and puts them back when it is changed", () => {
		const made = ended()
		const shown = words(made, "a1.1")
		assert.include(shown, SECRET_SHOWN)
		assert.notInclude(shown, "whsec_123")
		made.automations.runAgain("a1.1", ada(11), "g1", shown.replace("Crash", "Crash on save"))
		assert.deepStrictEqual(JSON.parse(made.given("a1.2") ?? ""), {
			...delivered,
			title: "Crash on save",
		})
	})

	it("refuses words that are no JSON, and a secret where none was hidden", () => {
		const made = ended()
		assert.include(
			refused(() => made.automations.runAgain("a1.1", ada(11), "g1", "{title:")),
			"isn't JSON",
		)
		assert.include(
			refused(() =>
				made.automations.runAgain("a1.1", ada(12), "g2", JSON.stringify({ title: SECRET_SHOWN })),
			),
			SECRET_SHOWN,
		)
		assert.isUndefined(made.automations.run("a1.2"))
	})

	it("counts words a teammate changed as from outside, and nobody else's", () => {
		const made = ended("done", asksOnly)
		// one of Ada's own: nothing from outside in it
		made.automations.admit(
			"a1",
			{ key: "own:1", cause: { kind: "manual" }, outside: false, input: '{"title":"Crash"}' },
			9,
		)
		made.automations.ended("a1.2", "done", 0, 10)
		const again = (
			was: string,
			actor: ReturnType<typeof person>,
			key: string,
			changed?: string,
		) => {
			const admitted = made.automations.runAgain(was, actor, key, changed)
			assert.strictEqual(admitted.outcome, "admitted")
			const run = admitted.outcome === "admitted" ? admitted.run : ""
			made.automations.ended(run, "done", 0, actor.at)
			return { run, outside: made.automations.run(run)?.outside }
		}
		assert.isFalse(again("a1.2", ada(11), "g1", '{"title":"Mine"}').outside)
		assert.isFalse(again("a1.2", ben(12), "g2").outside)
		// what he was shown, sent back as it was
		assert.isFalse(again("a1.2", ben(13), "g3", words(made, "a1.2")).outside)
		const his = again("a1.2", ben(14), "g4", '{"title":"His"}')
		assert.isTrue(his.outside)
		assert.strictEqual(made.automations.run(his.run)?.forPerson, ADA)
		// had again by Ada, they are still his words
		assert.isTrue(again(his.run, ada(15), "g5").outside)
	})

	it("is anyone's, and refused while paused, while off, and before it ends", () => {
		const made = ended()
		// Ben asks, and it runs as Ada
		made.automations.runAgain("a1.1", ben(12), "g2")
		assert.strictEqual(
			made.automations.run("a1.2")?.forPerson,
			made.automations.run("a1.1")?.forPerson,
		)
		assert.include(
			refused(() => made.automations.runAgain("a1.2", ada(13), "g3")),
			"end",
		)
		made.automations.pause(true, ada(14), "p")
		assert.include(
			refused(() => made.automations.runAgain("a1.1", ada(15), "g4")),
			"paused",
		)
		made.automations.pause(false, ada(16), "p2")
		made.automations.turnOff("a1", ada(17), "off")
		assert.include(
			refused(() => made.automations.runAgain("a1.1", ada(18), "g5")),
			"Turn it on",
		)
	})

	it("keeps a try a try", () => {
		const made = ended()
		made.automations.runNow("a1", ada(9), "t", { dry: true, version: 1 })
		made.automations.ended("a1.2", "done", 0, 10)
		made.automations.runAgain("a1.2", ada(11), "g1")
		assert.isTrue(made.automations.run("a1.3")?.dry)
	})

	it("runs a scheduled slot again, and retries one that failed", () => {
		const daily: Definition = {
			...triage,
			trigger: { kind: "schedule", cron: "0 9 * * *", timezone: "UTC" },
			steps: { read: { kind: "agent", prompt: "Read it.", next: null } },
		}
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", ada(1))
		made.bots.connect(BOT, "Claude", ada(2))
		made.automations.create({ id: "a1", title: "Daily" }, ada(3), "a1")
		const saved = made.automations.saveDraft("a1", 0, daily, ada(4), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(5), "on")
		const slot = { key: "slot:9", cause: { kind: "schedule", slot: 9 }, outside: false } as const
		made.automations.admit("a1", slot, 9)
		made.automations.ended("a1.1", "failed", 0, 10)
		assert.strictEqual(made.automations.runAgain("a1.1", ada(11), "g1").outcome, "admitted")
		made.automations.ended("a1.2", "done", 0, 12)
		assert.strictEqual(made.automations.retry("a1.1", ada(13), "r1"), "a1.3")
	})
})
