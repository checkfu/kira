import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { parseCronExpression } from "cron-schedule"
import { nextSlot, parseCron } from "../src/Cron.ts"

// KIR-563: the next slot of a line, against a reference cron library (cron-schedule, pinned), over lines
// generated from every field's forms, in zones whose clocks do not change and in zones whose do.
//
// The reference knows no zones: it finds the next time a line names on one wall clock, which the test
// reads in the zone at the moment asked from, and turns back into a moment at the zone's own offset. So
// the two are asked the same thing where the offset is the same throughout: in a zone that never changes
// it, and in one that does, on days well away from a change. Near a change they differ by design (the
// clocks skip or repeat what the line names), and CronProperty.test.ts holds what is true there.
//
// Where they differ otherwise, the difference is one of these, each with its test below:
// - 31L is ours alone: the reference has no such day, so lines with it are not generated here.

// the reference reads the wall clock with the process's own: UTC, so it counts on the one the test builds
process.env["TZ"] = "UTC"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Zones whose clocks do not change in the year, and zones whose do, by an hour and by half of one. */
const STEADY = ["UTC", "Asia/Kolkata", "Asia/Kathmandu", "America/Phoenix", "Asia/Tokyo"] as const
const CHANGING = [
	"America/New_York",
	"Europe/Berlin",
	"America/Santiago",
	"Australia/Lord_Howe",
] as const

const formats = new Map<string, Intl.DateTimeFormat>(
	[...STEADY, ...CHANGING].map((zone) => [
		zone,
		new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
		}),
	]),
)

/** What a zone's clock reads at a moment, as that reading in UTC fields: its offset is what it differs by. */
const wallOf = (zone: string, at: number): number => {
	const parts = Object.fromEntries(
		(formats.get(zone)?.formatToParts(at) ?? []).map((part) => [part.type, Number(part.value)]),
	)
	return Date.UTC(
		parts["year"] ?? 0,
		(parts["month"] ?? 1) - 1,
		parts["day"] ?? 1,
		parts["hour"] ?? 0,
		parts["minute"] ?? 0,
	)
}
const offsetAt = (zone: string, at: number) =>
	wallOf(zone, at - (at % MINUTE)) - (at - (at % MINUTE))

/** Hours whose offset differs from the previous hour, stopping at the first when only presence matters. */
function* changesOf(zone: string, from: number, to: number) {
	let previous = offsetAt(zone, from - HOUR)
	for (let at = from; at < to; at += HOUR) {
		const current = offsetAt(zone, at)
		if (current !== previous) {
			yield at
		}
		previous = current
	}
}

/** The next slot by the reference: on the zone's wall clock as it reads at `after`, at its offset then. */
const reference = (line: string, zone: string, after: number): number | undefined => {
	const offset = offsetAt(zone, after)
	try {
		const wall = parseCronExpression(line).getNextDate(new Date(wallOf(zone, after)))
		return wall.getTime() - offset
	} catch {
		// the reference says so when a line names no day at all (the 30th of February)
		return undefined
	}
}

const minutes = Schema.Literals(["*", "0", "30", "*/15", "5,35", "10-20/5", "59", "0,30"])
const hours = Schema.Literals(["*", "0", "3", "2", "*/6", "9-17", "1,13", "23", "8-10"])
const days = Schema.Literals(["*", "1", "15", "28", "*/10", "29-31", "1,15", "30", "31", "10-20"])
const months = Schema.Literals(["*", "1-3", "6", "*/3", "12", "2", "3,9"])
const weekdays = Schema.Literals(["*", "0", "1-5", "6", "1,3", "0,6", "5"])
const Asked = Schema.Struct({
	minute: minutes,
	hour: hours,
	day: days,
	month: months,
	weekday: weekdays,
	/** the moment asked from, in days from 2026-01-01 and minutes into the day */
	dayOf: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 360 })),
	minuteOf: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 24 * 60 - 1 })),
})

const YEAR_START = Date.UTC(2026, 0, 1)
const YEAR_END = Date.UTC(2027, 0, 1)

describe("the next slot of a line, against the reference", () => {
	it.prop(
		"is the reference's, in zones whose clocks do not change",
		[Asked, Schema.Literals(STEADY)],
		([asked, zone]) => {
			const line = `${asked.minute} ${asked.hour} ${asked.day} ${asked.month} ${asked.weekday}`
			const after = YEAR_START + asked.dayOf * DAY + asked.minuteOf * MINUTE
			const cron = parseCron(line)
			assert.isDefined(cron, line)
			const ours = cron === undefined ? undefined : nextSlot(cron, zone, after)
			const theirs = reference(line, zone, after)
			// a line that names nothing within our year of looking has no answer from us
			if (ours === undefined) {
				assert.isTrue(
					theirs === undefined || theirs - after > 300 * DAY,
					`${line} in ${zone} from ${new Date(after).toISOString()}`,
				)
				return
			}
			if (theirs === undefined) {
				assert.fail(
					`the reference names no day for ${line}, we name one: ${new Date(ours).toISOString()}`,
				)
			}
			assert.strictEqual(
				new Date(ours).toISOString(),
				new Date(theirs).toISOString(),
				`${line} in ${zone} from ${new Date(after).toISOString()}`,
			)
		},
		{ arbitrary: { runs: 500 } },
	)

	it.prop(
		"is the reference's, in zones whose clocks change, away from the changes",
		[Asked, Schema.Literals(CHANGING)],
		([asked, zone]) => {
			const line = `${asked.minute} ${asked.hour} ${asked.day} ${asked.month} ${asked.weekday}`
			const after = YEAR_START + asked.dayOf * DAY + asked.minuteOf * MINUTE
			const cron = parseCron(line)
			assert.isDefined(cron, line)
			const ours = cron === undefined ? undefined : nextSlot(cron, zone, after)
			const theirs = reference(line, zone, after)
			if (ours === undefined || theirs === undefined) {
				// none within our year of looking, or none at all: nothing to compare
				return
			}
			// the offset is the one the reference used throughout, from the moment asked to the slot, and
			// a day either side of it: nothing the clocks do in between is in what is compared
			const near = changesOf(zone, Math.min(after, ours) - 2 * DAY, Math.max(after, ours) + 2 * DAY)
			if (!near.next().done) {
				return
			}
			assert.strictEqual(
				new Date(ours).toISOString(),
				new Date(theirs).toISOString(),
				`${line} in ${zone} from ${new Date(after).toISOString()}`,
			)
		},
		{ arbitrary: { runs: 500 } },
	)

	it("reads a year of clock changes as the years' offsets say, so the comparison above leaves out real ones", () => {
		// a check on the test's own method: New York's clocks change twice in the year, Phoenix's never
		assert.lengthOf([...changesOf("America/New_York", YEAR_START, YEAR_END)], 2)
		assert.lengthOf([...changesOf("America/Phoenix", YEAR_START, YEAR_END)], 0)
	})

	it("has a last day that the reference has none of: 31L is the 31st, or the last day of a shorter month", () => {
		// a line the reference cannot read, so no comparison: ours alone, by the days it names
		const cron = parseCron("0 9 31L * *")
		assert.isDefined(cron)
		const from = Date.UTC(2026, 1, 1)
		assert.strictEqual(
			new Date(cron === undefined ? 0 : (nextSlot(cron, "UTC", from) ?? 0)).toISOString(),
			"2026-02-28T09:00:00.000Z",
		)
	})
})
