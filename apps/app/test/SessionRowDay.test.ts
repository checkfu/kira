import type { Session } from "@kira/board/Sessions"
import { assert, describe, it } from "vitest"
import { changesWords, sessionRow, standingWords } from "../src/bots/Sessions.ts"
import { botSessionHref } from "../src/routes.ts"
import { BEA } from "./world.ts"

// SEEN: at 16:00 Pacific, Bots › Sessions read "Tri for Ben · 2026-12-15": the board's day, UTC's,
// which is tomorrow here every afternoon. A row says the day of its last change where the reader
// is; the board still groups by UTC's day, and the row's address keeps that one.

const MAX = `agent_${"d".repeat(32)}`
const TRI = `agent_${"e".repeat(32)}`
const KAI = `agent_${"f".repeat(32)}`

// moments in the reader's own time zone, so the scene reads the same wherever it runs
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime()
const NOW = at(14, 16)

const session = (bot: string, client: string, day: string, last: number): Session => ({
	bot,
	client,
	day,
	for: BEA,
	changes: 1,
	standing: 1,
	first: last,
	last,
	reviewed: false,
	readOutside: null,
})

// a time as the app says one: "4:26 PM" here, as the reader's locale has it elsewhere
const timeOf = (moment: number) =>
	new Date(moment).toLocaleTimeString(undefined, { timeStyle: "short" })

/** The day a row says, and where it goes. */
const dayAndHref = (one: Session) => {
	const row = sessionRow(one, "", NOW)
	return [row.values["day"], row.href]
}

describe("a bot's session on Bots › Sessions", () => {
	it("says its day where the reader is: today, yesterday, else the date; its address keeps the board's day", () => {
		assert.deepStrictEqual(dayAndHref(session(MAX, "Max", "2026-12-15", at(14, 9))), [
			`today, ${timeOf(at(14, 9))}`,
			botSessionHref(MAX, "2026-12-15"),
		])
		assert.deepStrictEqual(dayAndHref(session(TRI, "Tri", "2026-12-14", at(13, 20))), [
			`yesterday, ${timeOf(at(13, 20))}`,
			botSessionHref(TRI, "2026-12-14"),
		])
		const [day, href] = dayAndHref(session(KAI, "Kai", "2026-12-12", at(12, 10)))
		assert.match(String(day), /^Dec 12/u)
		assert.strictEqual(href, botSessionHref(KAI, "2026-12-12"))
	})

	// two of one bot's UTC days can both be today here: each says when it last changed
	it("says the time of its last change when that was today or yesterday", () => {
		assert.deepStrictEqual(dayAndHref(session(TRI, "Tri", "2026-12-15", at(14, 16) + 1_560_000)), [
			`today, ${timeOf(at(14, 16) + 1_560_000)}`,
			botSessionHref(TRI, "2026-12-15"),
		])
		assert.deepStrictEqual(dayAndHref(session(TRI, "Tri", "2026-12-14", at(14, 9) + 600_000)), [
			`today, ${timeOf(at(14, 9) + 600_000)}`,
			botSessionHref(TRI, "2026-12-14"),
		])
	})

	it("says its changes and what still stands of them in their own columns", () => {
		const one = session(MAX, "Max", "2026-12-15", at(14, 9))
		assert.deepStrictEqual(
			sessionRow({ ...one, reviewed: true, readOutside: "KIR-4" }, "Max for Bea", NOW),
			{
				id: `${MAX}:2026-12-15`,
				title: "Max for Bea",
				href: botSessionHref(MAX, "2026-12-15"),
				values: {
					bot: MAX,
					day: `today, ${timeOf(at(14, 9))}`,
					changes: "1 change",
					standing: "kept",
					reviewed: "Reviewed",
					outside: "KIR-4",
				},
			},
		)
		assert.strictEqual(sessionRow(one, "", NOW).values["reviewed"], "Not reviewed")
		assert.strictEqual(changesWords({ changes: 2 }), "2 changes")
		assert.strictEqual(standingWords({ changes: 2, standing: 2 }), "all kept")
		assert.strictEqual(standingWords({ changes: 2, standing: 1 }), "1 undone")
		assert.strictEqual(standingWords({ changes: 3, standing: 0 }), "all undone")
		assert.strictEqual(standingWords({ changes: 1, standing: 0 }), "1 undone")
	})
})
