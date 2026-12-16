import { onToastAction, showToast } from "../ui/uicontext/components/Toast.ts"

// The notice of a message just deleted, with Undo to bring it back: as the notice of an archived
// issue says it (ArchivedToast.ts). Undo is heard by the thread the message is in.

const UNDO_DELETE = "message:undo-delete"

/** The notice: where the message is, and which, so Undo finds it. */
export const deletedToast = (homeType: string, home: string, id: string) =>
	showToast({
		id: `deleted:${id}`,
		title: "Message deleted",
		variant: "success",
		action: { label: "Undo", event: UNDO_DELETE, detail: [homeType, home, id] },
	})

/** The id of a message an Undo names, when it was deleted in this thread; none for another's. */
export const deletedHere = (
	detail: ReadonlyArray<string>,
	homeType: string,
	home: string,
): string | undefined => {
	const [type, where, id] = detail
	return type === homeType && where === home && id !== undefined && id !== "" ? id : undefined
}

/** Hears Undo on a deleted message's notice, for the thread that holds the message. */
export const onUndoDelete = <M>(homeType: string, home: string, message: (id: string) => M) =>
	onToastAction(UNDO_DELETE, (detail) => {
		const id = deletedHere(detail, homeType, home)
		return id === undefined ? undefined : message(id)
	})
