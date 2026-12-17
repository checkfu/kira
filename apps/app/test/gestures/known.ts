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

export const known = {
	"a 2px divider is moved, not resized": {
		reason:
			"KIR-819: pressed in the middle, the browser picks another layer and the divider does not move by the drag",
		where: "browser",
	},
	"an line at 10% is picked from 4px beside it": {
		reason: "KIR-820: the judge sees the line's point change by a hair, 'unasked'",
		where: "browser",
	},
	"a press on the zoom buttons over a frame picks nothing, and zooms": {
		reason:
			"KIR-821: the design's zoom is a menu, it has no Zoom in button for the scenario to press",
		where: "browser",
	},
	"a path drawn with the pen on empty canvas is moved by dragging it straight after": {
		reason:
			"KIR-821: the pen adds a point by click and keeps the path on Enter; the scenario drags",
		where: "browser",
	},
} satisfies Record<string, Open>

/** Whether a scenario is listed as failing in this runner. */
export const listed = (name: string, runner: "browser" | "reducer"): boolean => {
	const open = new Map<string, Open>(Object.entries(known)).get(name)
	return open !== undefined && (open.where === "both" || open.where === runner)
}
