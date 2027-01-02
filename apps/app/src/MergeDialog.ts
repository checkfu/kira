import { checksSentence } from "@kira/board/PullMerge"
import type { MergeMethod } from "@kira/board/PullMerge"
import type { PullRequest } from "@kira/board/PullRequests"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { laterWords, mergeQuestion, mergeWords } from "./CodeLanding.ts"
import type { MergedBy } from "./CodeLanding.ts"
import type { MergeStep } from "./MergeStep.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog, Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

/**
 * The question before merging, by what the code host says at this moment. Until it has, and when it
 * can't, there is nothing to press that merges: only the pull request's own page.
 */
export const mergeDialog = <M>(
	h: Html.H<M>,
	action: MergeStep,
	pull: Pick<PullRequest, "number" | "url">,
	method: MergeMethod,
	by: MergedBy,
	on: { readonly canceled: M; readonly confirmed: M; readonly later: M },
) => {
	switch (action._tag) {
		case "LookingToMerge":
		case "CannotMerge": {
			const looking = action._tag === "LookingToMerge"
			return Dialog(h, {
				key: "merge-look",
				open: true,
				size: "sm",
				title: `Merge pull request #${pull.number}?`,
				onOpenChange: (open) => (open ? undefined : on.canceled),
				children: DialogBody(
					h,
					h.p
						.attrs({ role: "status", ...sx(styles.note) })
						.children(looking ? "Reading it from GitHub…" : action.reason),
				),
				footer: [
					Button(h, { size: "sm" })
						.on("click", on.canceled)
						.children(looking ? "Cancel" : "Close"),
					ButtonLink(h, pull.url, { size: "sm", emphasis: "outline" })
						.attrs({ target: "_blank", rel: "noopener noreferrer", "data-outside": "" })
						.children("Open it on GitHub"),
				],
			})
		}
		case "ConfirmingMerge": {
			if (action.now.checks === "running" && action.now.later === "can" && !action.again) {
				return Dialog(h, {
					key: "merge",
					open: true,
					size: "sm",
					title: mergeQuestion(action.now),
					description: laterWords(action.now, method, by),
					onOpenChange: () => on.canceled,
					children: [],
					footer: [
						Button(h, {}).on("click", on.canceled).children("Cancel"),
						Button(h, {}).on("click", on.confirmed).children("Merge now"),
						Button(h, { tone: "accent" }).on("click", on.later).children("Merge when checks pass"),
					],
				})
			}
			return ConfirmDialog(h, {
				key: "merge",
				open: true,
				...(action.again
					? {
							title: `Merge #${action.now.number} anyway?`,
							description: `${checksSentence(action.now.checks)} ${mergeQuestion(action.now)}`,
							confirmLabel: "Merge anyway",
						}
					: {
							title: mergeQuestion(action.now),
							description: mergeWords(action.now, method, by),
							confirmLabel: "Merge",
						}),
				onCancel: on.canceled,
				onConfirm: on.confirmed,
			})
		}
	}
}
