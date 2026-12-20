import { assert, describe, it } from "vitest"
import { cronFault, cronFaultWords, isZone, nextSlot, parseCron } from "../src/Cron.ts"

// Schedules: a cron line read, and the next slot it names after a moment, in a time zone.

const at = (iso: string) => Date.parse(iso)
const next = (line: string, zone: string, after: string) => {
	const cron = parseCron(line)
	assert.isDefined(cron)
	const slot = cron === undefined ? undefined : nextSlot(cron, zone, at(after))
	return slot === undefined ? undefined : new Date(slot).toISOString()
}

const days = (line: string, zone: string, from: string) => {
	const found: Array<string> = []
	let after = from
	for (let slot = 0; slot < 4; slot += 1) {
		after = next(line, zone, after) ?? after
		found.push(after.slice(0, 10))
	}
	return found
}

describe("cron", () => {
	it("reads the five fields, and refuses what isn't a line", () => {
		assert.isDefined(parseCron("*/15 9-17 * * 1-5"))
		assert.isDefined(parseCron("0 0 1,15 * 7"))
		for (const bad of [
			"",
			"* * * *",
			"60 * * * *",
			"* 24 * * *",
			"* * 0 * *",
			"* * 0L * *",
			"* * 32L * *",
			"* * L * *",
			"* 5L * * *",
			"5-1 * * * *",
			"a * * * *",
		]) {
			assert.isUndefined(parseCron(bad), bad)
		}
	})

	it("finds the next slot after a moment, never the moment itself", () => {
		assert.strictEqual(next("0 9 * * *", "UTC", "2026-12-12T08:00:00Z"), "2026-12-12T09:00:00.000Z")
		assert.strictEqual(next("0 9 * * *", "UTC", "2026-12-12T09:00:00Z"), "2026-12-13T09:00:00.000Z")
		assert.strictEqual(
			next("*/15 * * * *", "UTC", "2026-12-12T10:07:00Z"),
			"2026-12-12T10:15:00.000Z",
		)
	})

	it("runs later, never earlier and never not at all, at a time the clocks skip", () => {
		const york = (line: string, after: string) => next(line, "America/New_York", after)
		// 02:00 to 03:00 on 8 March is not on a clock there: 02:30 is 03:30 that day
		assert.strictEqual(york("30 2 * * *", "2026-03-07T12:00:00Z"), "2026-03-08T07:30:00.000Z")
		assert.strictEqual(york("0 2 * * *", "2026-03-08T06:30:00Z"), "2026-03-08T07:00:00.000Z")
		assert.strictEqual(
			next("30 2 * * *", "Europe/Berlin", "2026-03-28T12:00:00Z"),
			"2026-03-29T01:30:00.000Z",
		)
	})

	it("passes over no time beside one the clocks skip", () => {
		// 02:00 to 02:30 is skipped there: 02:10 is 02:40, after 02:35
		const howe = (after: string) => next("10,35 2 * * *", "Australia/Lord_Howe", after)
		assert.strictEqual(howe("2026-10-03T12:00:00Z"), "2026-10-03T15:35:00.000Z")
		assert.strictEqual(howe("2026-10-03T15:35:00Z"), "2026-10-03T15:40:00.000Z")
	})

	it("falls on the last day of a month too short for the day it names", () => {
		const from = "2027-01-15T00:00:00Z"
		assert.deepStrictEqual(days("0 9 31L * *", "UTC", from), [
			"2027-01-31",
			"2027-02-28",
			"2027-03-31",
			"2027-04-30",
		])
		// a leap year has the 29th
		assert.deepStrictEqual(days("0 9 29L * *", "UTC", "2028-01-30T00:00:00Z").slice(0, 2), [
			"2028-02-29",
			"2028-03-29",
		])
		// the month is the zone's: nine in the morning in Auckland is the evening before in UTC
		assert.deepStrictEqual(days("0 9 30L * *", "Pacific/Auckland", from).slice(0, 2), [
			"2027-01-29",
			"2027-02-27",
		])
		// beside plain days, and without the L the short months are left out
		assert.deepStrictEqual(days("0 9 15,31L * *", "UTC", "2027-02-01T00:00:00Z").slice(0, 2), [
			"2027-02-15",
			"2027-02-28",
		])
		assert.deepStrictEqual(days("0 9 31 * *", "UTC", from).slice(0, 2), [
			"2027-01-31",
			"2027-03-31",
		])
	})

	it("keeps to weekdays, months and days of the month", () => {
		// 2026-12-12 is a Saturday: the next weekday nine o'clock is Monday's
		assert.strictEqual(
			next("0 9 * * 1-5", "UTC", "2026-12-12T12:00:00Z"),
			"2026-12-14T09:00:00.000Z",
		)
		assert.strictEqual(
			next("30 6 1 3 *", "UTC", "2026-12-12T00:00:00Z"),
			"2027-03-01T06:30:00.000Z",
		)
		// both a day of the month and of the week: either counts
		assert.strictEqual(
			next("0 0 20 * 0", "UTC", "2026-12-12T01:00:00Z"),
			"2026-12-13T00:00:00.000Z",
		)
		// 7 is Sunday too
		assert.strictEqual(next("0 0 * * 7", "UTC", "2026-12-12T01:00:00Z"), "2026-12-13T00:00:00.000Z")
	})

	it("reads the hour in the schedule's own time zone, across a clock change", () => {
		// London is on GMT in December, and on BST (UTC+1) in July
		assert.strictEqual(
			next("0 9 * * *", "Europe/London", "2026-12-12T00:00:00Z"),
			"2026-12-12T09:00:00.000Z",
		)
		assert.strictEqual(
			next("0 9 * * *", "Europe/London", "2026-07-01T00:00:00Z"),
			"2026-07-01T08:00:00.000Z",
		)
		assert.strictEqual(
			next("0 9 * * *", "America/New_York", "2026-12-12T00:00:00Z"),
			"2026-12-12T14:00:00.000Z",
		)
		// the morning the clocks go forward in London, 29 March 2026
		assert.strictEqual(
			next("0 9 * * *", "Europe/London", "2026-03-29T00:00:00Z"),
			"2026-03-29T08:00:00.000Z",
		)
	})

	it("says none for a day that never comes, and knows a zone from a word", () => {
		assert.isUndefined(next("0 0 31 2 *", "UTC", "2026-12-12T00:00:00Z"))
		assert.isTrue(isZone("Asia/Tokyo"))
		assert.isFalse(isZone("Nowhere/Land"))
	})
})

// SEEN (KIR-1250): "61 25 * * *" was refused as not "a cron line of five fields", though it has
// five; what is wrong is named, the first field out of its range
describe("what is wrong with a line that isn't a cron line", () => {
	it("names its count of fields, or its first field out of range", () => {
		const said = (line: string) => {
			const fault = cronFault(line)
			return fault === null ? null : cronFaultWords(fault)
		}
		assert.strictEqual(said("61 25 * * *"), "its minute, 61, isn't 0–59")
		assert.strictEqual(said("0 25 * * *"), "its hour, 25, isn't 0–23")
		assert.strictEqual(said("0 9 32 * *"), "its day of the month, 32, isn't 1–31")
		assert.strictEqual(said("0 9 40L * *"), "its day of the month, 40L, isn't 1–31")
		assert.strictEqual(said("0 9 * 13 *"), "its month, 13, isn't 1–12")
		assert.strictEqual(said("0 9 * * mon"), "its day of the week, mon, isn't 0–7")
		assert.strictEqual(said("every day"), "it has 2 fields, not 5")
		assert.strictEqual(said("0 9 * * 1-5"), null)
		assert.strictEqual(said("0 9 31L * *"), null)
		// a fault exactly where the reader finds no line
		for (const line of [
			"61 25 * * *",
			"*/0 * * * *",
			"0 9 * * 1-5",
			"",
			"5-1 * * * *",
			"0 9 1,31L * *",
		]) {
			assert.strictEqual(cronFault(line) === null, parseCron(line) !== undefined, line)
		}
	})
})

it("detects impossible dates without ruling out leap days or weekday alternatives", () => {
	assert.isNotNull(cronFault("0 0 31 2 *"))
	for (const line of ["0 0 29 2 *", "0 0 31 2 1", "0 0 31L 2 *", "0 0 31 2,3 *"]) {
		assert.isNull(cronFault(line))
	}
})
