import type { Session } from "@kira/board/Sessions"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { Sessions } from "../src/bots/Sessions.ts"
import { NowKey } from "../src/Now.ts"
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

const row = (words: RegExp) => HtmlLocator.role("link", { name: words })

// a time as the app says one: "4:26 PM" here, as the reader's locale has it elsewhere
const timeOf = (moment: number) =>
	new Date(moment).toLocaleTimeString(undefined, { timeStyle: "short" })
const escaped = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)

describe("a bot's session on Bots › Sessions", () => {
	it("says its day where the reader is: today, yesterday, else the date; its address keeps the board's day", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Sessions, {}), (s) => {
					s.shared(NowKey, NOW)
						.loaded("people", [])
						.loaded("bots", [])
						.loaded("hosted", [])
						.loaded("shared", [])
						.loaded("sessions", [
							session(MAX, "Max", "2026-12-15", at(14, 9)),
							session(TRI, "Tri", "2026-12-14", at(13, 20)),
							session(KAI, "Kai", "2026-12-12", at(12, 10)),
						])
						.expect(row(/Max for bea · today/u))
						.toHaveAttribute("href", botSessionHref(MAX, "2026-12-15"))
						.expect(row(/Tri for bea · yesterday/u))
						.toHaveAttribute("href", botSessionHref(TRI, "2026-12-14"))
						.expect(row(/Kai for bea · Dec 12/u))
						.toHaveAttribute("href", botSessionHref(KAI, "2026-12-12"))
						.expect(row(/2026-12-1/u))
						.toHaveCount(0)
				}),
			),
		)
	})

	// two of one bot's UTC days can both be today here: each says when it last changed
	it("says the time of its last change when that was today or yesterday", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Sessions, {}), (s) => {
					s.shared(NowKey, NOW)
						.loaded("people", [])
						.loaded("bots", [])
						.loaded("hosted", [])
						.loaded("shared", [])
						.loaded("sessions", [
							session(TRI, "Tri", "2026-12-15", at(14, 16) + 26 * 60_000),
							session(TRI, "Tri", "2026-12-14", at(14, 9) + 10 * 60_000),
							session(MAX, "Max", "2026-12-14", at(13, 21)),
						])
						.expect(
							row(
								new RegExp(
									`Tri for bea · today, ${escaped(timeOf(at(14, 16) + 26 * 60_000))}`,
									"u",
								),
							),
						)
						.toHaveAttribute("href", botSessionHref(TRI, "2026-12-15"))
						.expect(
							row(
								new RegExp(`Tri for bea · today, ${escaped(timeOf(at(14, 9) + 10 * 60_000))}`, "u"),
							),
						)
						.toHaveAttribute("href", botSessionHref(TRI, "2026-12-14"))
						.expect(row(new RegExp(`Max for bea · yesterday, ${escaped(timeOf(at(13, 21)))}`, "u")))
						.toHaveCount(1)
				}),
			),
		)
	})
})
