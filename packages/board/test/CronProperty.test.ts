import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { nextSlot, parseCron } from "../src/Cron.ts"

// The next slot of any line, in zones whose clocks change by an hour, by half an hour, at midnight
// and not at all. It is after the moment asked from. Asked again from any moment before it, the
// answer is the same one, so no slot between is passed over. And a clock there reads a time the line
// names; where the clocks skip that time, one later by what they skipped, never earlier.

const MINUTE = 60_000
const ZONES = [
	"UTC",
	"America/New_York",
	"America/Santiago",
	"Europe/Berlin",
	"Asia/Kolkata",
	"Australia/Lord_Howe",
] as const
/** The days around which those clocks change, and a plain one. */
const DAYS = [
	"2026-03-07",
	"2026-03-28",
	"2026-04-04",
	"2026-06-15",
	"2026-09-05",
	"2026-10-03",
	"2026-10-24",
	"2026-10-31",
] as const

const clocks = new Map(
	ZONES.map((zone) => [
		zone,
		new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			hour: "numeric",
			minute: "numeric",
		}),
	]),
)
/** What a clock in the zone reads, in minutes since its midnight. */
const reads = (zone: (typeof ZONES)[number], at: number): number => {
	const [hour = 0, minute = 0] = (clocks.get(zone)?.format(at) ?? "").split(":").map(Number)
	return hour * 60 + minute
}
/** The minutes the clocks of the zone skipped in the hours before a moment: 0 on most days. */
const skipped = (zone: (typeof ZONES)[number], at: number): number => {
	const BACK = 6 * 60
	const moved = (reads(zone, at) - reads(zone, at - BACK * MINUTE) + 24 * 60) % (24 * 60)
	return Math.max(0, moved - BACK)
}

/**
 * The times named that a clock reads, for the first time that day, after one moment and before
 * another: looked for a minute at a time, as someone watching the clock would.
 */
const passedOver = (
	zone: (typeof ZONES)[number],
	named: ReadonlyArray<number>,
	after: number,
	slot: number,
): ReadonlyArray<string> => {
	const seen = new Set<number>()
	const found: Array<string> = []
	for (let at = slot - 6 * 60 * MINUTE; at < slot; at += MINUTE) {
		const read = reads(zone, at)
		if (at > after && named.includes(read) && !seen.has(read)) {
			found.push(new Date(at).toISOString())
		}
		seen.add(read)
	}
	return found
}

const within = (minimum: number, maximum: number) =>
	Schema.Int.check(Schema.isBetween({ minimum, maximum }))
const some = (minimum: number, maximum: number) =>
	Schema.Array(within(minimum, maximum)).check(Schema.isMinLength(1), Schema.isMaxLength(3))
const Asked = Schema.Struct({
	minutes: some(0, 59),
	hours: some(0, 4),
	weekdays: Schema.Literals(["*", "0", "1-5", "0,6"]),
	zone: Schema.Literals(ZONES),
	day: Schema.Literals(DAYS),
	/** how long into those days it is asked */
	minute: within(0, 2 * 24 * 60),
	/** how far from there to the slot it is asked again, in hundredths */
	again: within(0, 99),
})

describe("the next slot of any line", () => {
	it.prop(
		"is after the moment asked from, and the same asked again from any moment before it",
		[Asked],
		([asked]) => {
			const line = `${asked.minutes.join(",")} ${asked.hours.join(",")} * * ${asked.weekdays}`
			const cron = parseCron(line)
			assert.isDefined(cron, line)
			const after = Date.parse(`${asked.day}T00:00:00Z`) + asked.minute * MINUTE
			const slot = nextSlot(cron, asked.zone, after)
			assert.isDefined(slot, line)
			assert.isAbove(slot, after)
			const between = after + Math.floor(((slot - after) * asked.again) / 100)
			const told = `${line} in ${asked.zone} after ${new Date(between).toISOString()}`
			assert.strictEqual(nextSlot(cron, asked.zone, between), slot, told)
			assert.strictEqual(nextSlot(cron, asked.zone, slot - 1), slot, told)
			const read = reads(asked.zone, slot)
			const named = asked.hours.flatMap((hour) => asked.minutes.map((minute) => hour * 60 + minute))
			assert.deepStrictEqual(passedOver(asked.zone, named, after, slot), [], told)
			assert.isTrue(
				named.includes(read) || named.includes(read - skipped(asked.zone, slot)),
				`${told}: ${new Date(slot).toISOString()}`,
			)
		},
		{ arbitrary: { runs: 2000 } },
	)
})
