// The scenarios that fail on the code as it stands, by their own name: each is listed with why,
// and where it fails. Whoever fixes one takes its line out, in the same change, and says so in the
// body. A runner fails on a failure this file does not list, and on a listed scenario that holds
// again (its fix has landed, and the line is past due). Empty is the goal.

/** Where a listed scenario fails: in the real browser, through the reducer alone, or in both. */
export type Where = "browser" | "reducer" | "both"

export interface Open {
	readonly reason: string
	readonly where: Where
}

export const known = {} satisfies Record<string, Open>

/** Whether a scenario is listed as failing in this runner. */
export const listed = (name: string, runner: "browser" | "reducer"): boolean => {
	const open = new Map<string, Open>(Object.entries(known)).get(name)
	return open !== undefined && (open.where === "both" || open.where === runner)
}
