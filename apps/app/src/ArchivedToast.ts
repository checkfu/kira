import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { manySettledFields, together } from "./kira/Edits.ts"
import { failedToast } from "./Toasts.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { onToastAction, showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

/** What Undo on the notice of archived issues sends, with their ids and numbers, to the page that archived them. */
const UNDO_ARCHIVE = "issue:undo-archive"

/** An issue archived, as an archive names it and Undo needs it: its id and its number. */
export type Archived = { readonly id: string; readonly number: number }

/**
 * The notice of issues just archived, "Archived 2 issues", with Undo to bring them back. It stays
 * as long as any notice with an action, for the one who archived the wrong one.
 */
export const archivedToast = (issues: ReadonlyArray<Archived>, key: string) =>
	showToast({
		id: `archived:${issues.map(({ id }) => id).join(",")}`,
		title: issues.length === 1 ? `Archived ${key}` : `Archived ${issues.length} issues`,
		variant: "success",
		// an issue is its id and its number, one after the other
		action: {
			label: "Undo",
			event: UNDO_ARCHIVE,
			detail: issues.flatMap(({ id, number }) => [id, String(number)]),
		},
	})

/** The issues an Undo's detail names: the pairs of `archivedToast`, a number that is not one left out. */
export const archivedBy = (detail: ReadonlyArray<string>): ReadonlyArray<Archived> =>
	Array.from({ length: Math.floor(detail.length / 2) }, (_, at) => ({
		id: detail[at * 2] ?? "",
		number: Number(detail[at * 2 + 1]),
	})).filter(({ id, number }) => id !== "" && Number.isInteger(number))

const BULK = /^bulk:(.*):(\d+)$/u

/**
 * The ids of the issues a list's last archive kept, once every one of its requests has answered: so
 * one notice says it, not one for each. Empty while any is on its way, or when the board kept none.
 */
export const archivedOnce = (
	outcomes: ReadonlyArray<Outcome>,
	request: string,
): ReadonlyArray<string> => {
	const batch = BULK.exec(request)?.[2]
	const made = outcomes.filter((outcome) => BULK.exec(outcome.request)?.[2] === batch)
	return made.some((outcome) => outcome._tag === "Pending")
		? []
		: made.flatMap((outcome) =>
				outcome._tag === "Accepted" ? [BULK.exec(outcome.request)?.[1] ?? ""] : [],
			)
}

/** The outcomes with the answer to one request put in its place: kept, or refused for a reason. */
export const answered = (
	outcomes: ReadonlyArray<Outcome>,
	request: string,
	reason: string | null,
): ReadonlyArray<Outcome> =>
	outcomes.map((outcome) =>
		outcome.request !== request
			? outcome
			: reason === null
				? accepted(request)
				: refused(request, reason),
	)

/** The list shows its latest batch. A toast answers only the batch it offered. */
export const bulkRefusal = (
	outcomes: ReadonlyArray<Outcome>,
	batch = BULK.exec(outcomes.at(-1)?.request ?? "")?.[2],
): string | null => {
	if (batch === undefined) {
		return null
	}
	const made = outcomes.filter((outcome) => BULK.exec(outcome.request)?.[2] === batch)
	const refusedOnes = made.flatMap((outcome) =>
		outcome._tag === "Refused" ? [outcome.reason] : [],
	)
	const first = refusedOnes[0]
	if (first === undefined || made.some((outcome) => outcome._tag === "Pending")) {
		return null
	}
	const count =
		made.length === 1
			? "This issue was not changed."
			: `${refusedOnes.length} of ${made.length} issues were not changed.`
	return refusedOnes.every((reason) => reason === first)
		? `${count} ${first}`
		: `${count} The first: ${first}`
}

const UndoMessage = UiSchema.TaggedEnum({
	Pressed: { issues: Schema.Array(Schema.Struct({ id: Schema.String, number: Schema.Int })) },
	ManySettled: manySettledFields,
})

/** The archive notice outlives the page that posted it. */
export const UndoArchive = Html.component({
	name: "UndoArchive",
	model: Schema.Struct({ next: Schema.Int, outcomes: Schema.Array(Outcome) }),
	message: UndoMessage,
}).make({
	init: () => ({ next: 0, outcomes: [] }),
	subscriptions: () => [
		onToastAction(UNDO_ARCHIVE, (detail) => {
			const issues = archivedBy(detail)
			return issues.length === 0 ? undefined : UndoMessage.Pressed({ issues })
		}),
	],
	update: ($, message) =>
		UndoMessage.match(message, {
			Pressed: ({ issues }) => {
				const edits = issues.map(({ id, number }) => ({
					request: `bulk:${id}:${$.model.next}`,
					id,
					number,
					field: "archived" as const,
					was: true,
					to: false,
				}))
				return $.evolve({
					next: (n) => n + 1,
					outcomes: (o) => [...o, ...edits.map(({ request }) => pending(request))],
				}).run(...together(edits, false).map(({ run }) => run))
			},
			ManySettled: ({ settled }) => {
				const outcomes = settled.reduce(
					(each, { request, reason }) => answered(each, request, reason),
					$.model.outcomes,
				)
				const batch = BULK.exec(settled[0]?.request ?? "")?.[2]
				const belongs = (outcome: Outcome) => BULK.exec(outcome.request)?.[2] === batch
				if (batch === undefined || outcomes.some((o) => belongs(o) && o._tag === "Pending")) {
					return $.evolve({ outcomes: () => outcomes })
				}
				const reason = bulkRefusal(outcomes, batch)
				const finished = $.evolve({ outcomes: () => outcomes.filter((o) => !belongs(o)) })
				return reason === null
					? finished
					: finished.send(ToastProvider, failedToast(`restore:${batch}`, reason))
			},
		}),
	view: (h) => h.span.attrs({ hidden: true }),
})
