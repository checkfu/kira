import * as stylex from "@stylexjs/stylex"
import { NOTIFY_USUAL, ToldEnd } from "@kira/board/AutomationTells"
import type { Notify } from "@kira/board/AutomationTells"
import type { Channel } from "@kira/board/Channels"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { listed } from "./ScheduleWords.ts"
import { field as kit, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Who hears how a run ends, as the builder asks it: which ends, and the channel they are told in.
// A run's end is no inbox news: a failing run shows on the automation, and one turned off for
// failing is told in the inbox. The form keeps the ends by name with commas between, in one
// order, so the same choice is the same words.

interface Told {
	/** the ends told, by name with commas between; left out or empty, none */
	readonly tells?: string | undefined
	/** the channel they are told in, by its id; left out or empty, none is picked yet */
	readonly tellsIn?: string | undefined
}

/** What a definition says of it: nothing, while it is the usual. */
interface Notifies {
	readonly notify?: Notify
}

const ENDS = ToldEnd.literals
const written = (on: ReadonlyArray<ToldEnd>): string =>
	ENDS.filter((end) => on.includes(end)).join(",")
/** What a definition that says nothing tells: nothing. */
const USUAL = written(NOTIFY_USUAL.on)
/** A run that did not do its work: the first choice once one is told at all. */
const FAILURES = written(["failed", "over_budget"])

/**
 * What a definition says of it, as the form keeps it. One that says nothing is left saying nothing,
 * and so is an older one's inbox: it tells nobody.
 */
export const tellsOf = (notify: Notify | undefined): Told =>
	notify === undefined || notify.to.kind !== "channel"
		? {}
		: { tells: written(notify.on), tellsIn: notify.to.channel }

/** What the form says of it, for the definition: left out while it tells nobody. */
export const notifyOf = (form: Told): Notifies => {
	const tells = form.tells ?? USUAL
	const channel = form.tellsIn ?? ""
	if (tells === "" || channel === "") {
		return {}
	}
	const names = tells.split(",")
	return {
		notify: {
			on: ENDS.filter((end) => names.includes(end)),
			to: { kind: "channel", channel },
		},
	}
}

/** The channels a run's end can be told in: those everyone reads, by name. */
export const openChannels = (
	channels: ReadonlyArray<Channel>,
): ReadonlyArray<{ readonly id: string; readonly name: string }> =>
	channels.flatMap((each) =>
		each.direct || each.archived ? [] : [{ id: each.id, name: each.title }],
	)

const END_WORDS = {
	failed: "it fails",
	over_budget: "it goes over its budget",
	done: "it is done",
} as const satisfies Record<ToldEnd, string>

const OFFERED = ["", FAILURES, written(ENDS), "done"]

/** A choice of ends in words: "When it fails or goes over its budget". */
const wordsOf = (tells: string): string => {
	const names = tells.split(",")
	const ends = ENDS.filter((end) => names.includes(end))
	return tells === FAILURES
		? "When it fails"
		: ends.length === ENDS.length
			? "Every time one ends"
			: ends.length === 0
				? "Never"
				: `When ${listed(ends.map((end) => END_WORDS[end]))}`
}

const styles = stylex.create({ cell: { minInlineSize: 0 } })

const options = <M>(
	h: Html.H<M>,
	all: ReadonlyArray<readonly [string, string]>,
	picked: string,
): ReadonlyArray<View.Content<M>> =>
	all.map(([value, words]) =>
		h.option
			.key(value)
			.attrs({ value, selected: value === picked ? "" : undefined })
			.children(words),
	)

/** The two fields: when to tell, and where. Never told, there is nowhere to pick. */
export const TellsFields = <M>(
	h: Html.H<M>,
	given: {
		readonly form: Told
		readonly channels: ReadonlyArray<{ readonly id: string; readonly name: string }>
		readonly set: (field: "tells" | "tellsIn", value: string) => M
	},
): View.Input<M, never> => {
	const tells = given.form.tells ?? USUAL
	const where = given.form.tellsIn ?? ""
	const offered = OFFERED.includes(tells) ? OFFERED : [tells, ...OFFERED]
	const named = given.channels.map((each) => [each.id, `#${each.name}`] as const)
	return [
		h.label
			.key("tells")
			.attrs(sx(kit.label, styles.cell))
			.children(
				"Tell about a run",
				Select(h)
					.on("change", ({ value }) => given.set("tells", value))
					.children(
						options(
							h,
							offered.map((each) => [each, wordsOf(each)] as const),
							tells,
						),
					),
			),
		tells !== "" &&
			h.label
				.key("tells-in")
				.attrs(sx(kit.label, styles.cell))
				.children(
					"Tell it in",
					Select(h)
						.on("change", ({ value }) => given.set("tellsIn", value))
						.children(
							options(
								h,
								[
									["", "Pick a channel"],
									// one put away since stays listed: another shown in its place would say what isn't saved
									...(where !== "" && !given.channels.some((each) => each.id === where)
										? [[where, "A channel that is gone"] as const]
										: []),
									...named,
								],
								where,
							),
						),
				),
	]
}
