import type { TriggerKept } from "@kira/board/Automations"
import type { Html } from "effect/ui/html"
import { ago } from "./Dates.ts"
import { quietList } from "./QuietRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The triggers that started no run: skipped or dropped, and why. Many come at once when an
// automation is busy, so those in a row with one reason are one line.

export interface TurnedAway {
	readonly outcome: "dropped" | "skipped"
	readonly why: string
	readonly count: number
	/** when the newest of them came */
	readonly at: number
}

/** The triggers kept, the newest first, as lines: those in a row turned away for one reason together. */
export const turnedAway = (kept: ReadonlyArray<TriggerKept>): ReadonlyArray<TurnedAway> => {
	const lines: Array<TurnedAway> = []
	for (const { outcome, why, at } of kept) {
		if (outcome === "admitted") {
			continue
		}
		const words = why ?? "It came while it was busy."
		const last = lines.at(-1)
		if (last !== undefined && last.outcome === outcome && last.why === words) {
			lines[lines.length - 1] = { ...last, count: last.count + 1 }
		} else {
			lines.push({ outcome, why: words, count: 1, at })
		}
	}
	return lines
}

const HOW = { dropped: "Dropped", skipped: "Skipped" } as const

export const TurnedAwayList = <M>(
	h: Html.H<M>,
	lines: ReadonlyArray<TurnedAway>,
	now: number | null,
) =>
	h.ol.attrs({ "aria-label": "Did not start", ...sx(quietList.list) }).children(
		lines.map((line, index) =>
			h.li
				.key(`${line.at}:${index}`)
				.attrs(sx(quietList.row))
				.children(
					h.span
						.attrs(sx(quietList.title))
						.children(
							`${HOW[line.outcome]}${line.count === 1 ? "" : `, ${line.count} times`}: ${line.why}`,
						),
					h.span.attrs(sx(quietList.state)).children(ago(line.at, now)),
				),
		),
	)
