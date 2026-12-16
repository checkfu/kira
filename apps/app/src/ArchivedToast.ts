import type { Outcome } from "./ui/uicontext/components/domain/Outcome.ts"
import { onToastAction, showToast } from "./ui/uicontext/components/Toast.ts"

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

/** Hears Undo on an archive's notice: one listener a page, by the page that archives there. */
export const onUndoArchive = <M>(message: (issues: ReadonlyArray<Archived>) => M) =>
	onToastAction(UNDO_ARCHIVE, (detail) => {
		const issues = archivedBy(detail)
		return issues.length === 0 ? undefined : message(issues)
	})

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
