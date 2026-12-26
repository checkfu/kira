import { shortMoment } from "./Dates.ts"

interface Machine {
	readonly id: string
	readonly name: string
	readonly connectedAt: number
}

/** The name a person typed stays separate from the label they pick the machine by. */
export const namedApart = <M extends Machine>(machines: ReadonlyArray<M>) =>
	machines.map((each) => {
		const others = machines.filter((other) => other.id !== each.id && other.name === each.name)
		if (others.length === 0) {
			return { ...each, label: each.name }
		}
		const when = shortMoment(each.connectedAt)
		const tied = others.filter((other) => shortMoment(other.connectedAt) === when)
		let length = 4
		while (tied.some((other) => other.id.slice(-length) === each.id.slice(-length))) {
			length++
		}
		const suffix = tied.length === 0 ? "" : ` · ${each.id.slice(-length)}`
		return { ...each, label: `${each.name}${suffix} (connected ${when})` }
	})
