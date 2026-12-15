import * as stylex from "@stylexjs/stylex"
import { AT_ONCE_MOST, QUEUE_MOST, WAITING_MOST, WhenBusy } from "@kira/board/AutomationPace"
import type { Definition } from "@kira/board/Automations"
import { Schema } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { field as kit, Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// How many of its runs go at once, how many triggers may wait, and what becomes of one that comes
// while it is busy: as the builder asks it, and as its page and its versions say it.

type Paced = Pick<Definition, "concurrency" | "queueMost" | "whenBusy">

interface PaceForm {
	/** how many runs go at once; left out, one */
	readonly atOnce?: string | undefined
	/** how many triggers may wait, as typed; left out or empty, the usual */
	readonly queueMost?: string | undefined
	/** what becomes of a trigger that comes while it is busy; left out or empty, the usual */
	readonly whenBusy?: string | undefined
}

const BUSY_WORDS = {
	queue: "It waits its turn",
	skip: "It is skipped",
	drop: "It is dropped, and the inbox says so",
} as const satisfies Record<WhenBusy, string>
const BUSY_USUAL = "It waits; a schedule's is skipped"

/** What a definition says of it, as the form keeps it: nothing for the usual. */
export const paceOf = (definition: Paced): PaceForm => ({
	...(definition.concurrency === undefined ? {} : { atOnce: String(definition.concurrency) }),
	...(definition.queueMost === undefined ? {} : { queueMost: String(definition.queueMost) }),
	...(definition.whenBusy === undefined ? {} : { whenBusy: definition.whenBusy }),
})

/** What a form's pace comes to. */
type PaceWritten = { readonly pace: Paced } | { readonly why: string }

/** What the form says of it, for the definition, or why it can't be written. The usual is left out. */
export const paceWritten = (form: PaceForm): PaceWritten => {
	const atOnce = Number(form.atOnce ?? "1")
	const typed = form.queueMost?.trim() ?? ""
	const most = typed === "" ? WAITING_MOST : Number(typed)
	if (!(Number.isInteger(most) && most >= WAITING_MOST && most <= QUEUE_MOST)) {
		return { why: `How many may wait takes a whole number from ${WAITING_MOST} to ${QUEUE_MOST}.` }
	}
	return {
		pace: {
			...(atOnce === 1 ? {} : { concurrency: atOnce }),
			...(most === WAITING_MOST ? {} : { queueMost: most }),
			...(Schema.is(WhenBusy)(form.whenBusy) ? { whenBusy: form.whenBusy } : {}),
		},
	}
}

/** How many of its runs go at once, in words. */
export const atOnceWords = (definition: Paced): string =>
	(definition.concurrency ?? 1) === 1
		? "One run at a time"
		: `${definition.concurrency} runs at once`

/** How many triggers may wait, in words. */
export const waitingWords = (definition: Paced): string =>
	`${definition.queueMost ?? WAITING_MOST} may wait`

/** What becomes of a trigger that comes while it is busy, in words. */
export const busyWords = (definition: Paced): string =>
	definition.whenBusy === undefined ? BUSY_USUAL : BUSY_WORDS[definition.whenBusy]

const styles = stylex.create({ cell: { minInlineSize: 0 } })

/**
 * The three fields. What comes while it is busy is asked only of one that starts by itself: a
 * queue's record, and a run someone asks for, always wait their turn.
 */
export const PaceFields = <M>(
	h: Html.H<M>,
	given: {
		readonly form: PaceForm
		/** the kind of trigger it starts by */
		readonly starts: string
		readonly set: (field: "atOnce" | "queueMost" | "whenBusy", value: string) => M
	},
): View.Input<M, never> => {
	const options = (all: ReadonlyArray<readonly [string, string]>, picked: string) =>
		all.map(([value, words]) =>
			h.option
				.key(value)
				.attrs({ value, selected: value === picked ? "" : undefined })
				.children(words),
		)
	return [
		h.label
			.key("at-once")
			.attrs(sx(kit.label, styles.cell))
			.children(
				"Runs at once, at most",
				Select(h)
					.on("change", ({ value }) => given.set("atOnce", value))
					.children(
						options(
							Array.from(
								{ length: AT_ONCE_MOST },
								(_, n) => [String(n + 1), String(n + 1)] as const,
							),
							given.form.atOnce ?? "1",
						),
					),
			),
		h.label
			.key("queue-most")
			.attrs(sx(kit.label, styles.cell))
			.children(
				"How many may wait for their run",
				Input(h)
					.attrs({ placeholder: String(WAITING_MOST), inputmode: "numeric" })
					.value(given.form.queueMost ?? "")
					.on("input", ({ value }) => given.set("queueMost", value)),
			),
		given.starts !== "queue" &&
			given.starts !== "manual" &&
			h.label
				.key("when-busy")
				.attrs(sx(kit.label, styles.cell))
				.children(
					"When one comes while it is busy",
					Select(h)
						.on("change", ({ value }) => given.set("whenBusy", value))
						.children(
							options(
								[
									["", BUSY_USUAL],
									...WhenBusy.literals.map((each) => [each, BUSY_WORDS[each]] as const),
								],
								given.form.whenBusy ?? "",
							),
						),
				),
	]
}
