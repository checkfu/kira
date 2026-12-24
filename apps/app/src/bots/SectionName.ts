import { SECTION_NAME_MOST } from "@kira/board/BotPlaces"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"

/** Asks what a section of the Bots sidebar is called: a new one, or one that has a name. */
export const sectionName = <M>(
	h: Html.H<M>,
	given: {
		readonly title: string
		readonly save: string
		/** what is typed; null while it is not asked */
		readonly typed: string | null
		readonly onTyped: (name: string) => M
		readonly onSaved: M
		readonly onClosed: M
	},
) => {
	const { typed } = given
	return Dialog(h, {
		key: "section-name",
		size: "sm",
		open: typed !== null,
		onOpenChange: (open) => (open ? undefined : given.onClosed),
		title: given.title,
		onSubmit: given.onSaved,
		// drawn only while asked: every row of the sidebar has this dialog
		children:
			typed !== null &&
			DialogBody(
				h,
				FormField(h, { id: "section-name", label: "Name" }, (attrs) =>
					Input(h, { size: "sm" })
						.attrs({ ...attrs, maxLength: String(SECTION_NAME_MOST), autofocus: "" })
						.value(typed)
						.on("input", ({ value }) => given.onTyped(value)),
				),
			),
		footer: [
			Button(h, { size: "sm", emphasis: "ghost" }).on("click", given.onClosed).children("Cancel"),
			Button(h, { size: "sm", tone: "primary", type: "submit" })
				.disabled((typed ?? "").trim() === "")
				.children(given.save),
		],
	})
}
