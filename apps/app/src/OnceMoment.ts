// The one moment a schedule runs at, written as a wall-clock time in the schedule's own time zone
// ("2027-01-15T09:00") and kept as milliseconds from the epoch.

/** The wall clock of `at` in `zone`, as the milliseconds it would be if it were UTC. */
const wallOf = (at: number, zone: string): number | undefined => {
	try {
		const parts = new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		}).formatToParts(at)
		const of = (type: string) => Number(parts.find((part) => part.type === type)?.value)
		return Date.UTC(of("year"), of("month") - 1, of("day"), of("hour"), of("minute"), of("second"))
	} catch {
		return undefined
	}
}

/** The moment a wall-clock time stands for in `zone`; undefined for a time that is none or a zone that is none. */
export const momentOf = (local: string, zone: string): number | undefined => {
	const found = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(local)
	if (found === null) {
		return undefined
	}
	const [, year, month, day, hour, minute] = found.map(Number)
	const asUtc = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0)
	const first = wallOf(asUtc, zone)
	if (first === undefined) {
		return undefined
	}
	// the zone's offset at that moment, found twice so a time near a change of the clocks lands right
	const guess = asUtc - (first - asUtc)
	const second = wallOf(guess, zone)
	return second === undefined ? undefined : asUtc - (second - guess)
}

/** The wall-clock time of a moment in `zone`, in the form a time field holds; "" where there is none. */
export const localOf = (moment: number, zone: string): string => {
	const wall = wallOf(moment, zone)
	return wall === undefined ? "" : new Date(wall).toISOString().slice(0, 16)
}
