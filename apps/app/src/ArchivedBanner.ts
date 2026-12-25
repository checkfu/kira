import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

// The one line every archived record's page says above it: an issue's, a doc's, a project's, a
// table's, a row's, an automation's, a channel's, a coding session's. One sentence, one place, and
// Restore in it when the person may bring the record back.

const styles = stylex.create({
	actions: { display: "inline-flex", alignItems: "center", gap: space.sm, flexShrink: 0 },
})

/** What an archived record's page says: "This issue is archived." */
export const archivedWords = (what: string): string => `This ${what} is archived.`

interface ArchivedBannerOptions<M> {
	/** what the record is called: "issue", "doc", "conversation" */
	readonly what: string
	/** what archiving it did that a reader would not know, in a sentence */
	readonly note?: string
	/** Restore, when the person may bring it back: what a press sends, and whether it waits now */
	readonly restore?: { readonly pressed: M; readonly busy?: boolean }
	/** what else is said or offered after Restore: why it can't be restored here, Delete for good */
	readonly more?: View.Content<M>
}

/** "This <what> is archived.", with Restore beside it when the person may restore it. */
export const ArchivedBanner = <M>(
	h: Html.H<M>,
	options: ArchivedBannerOptions<M>,
): View.Content<M> =>
	InlineNotice(h, {
		text:
			options.note === undefined
				? archivedWords(options.what)
				: `${archivedWords(options.what)} ${options.note}`,
		// SEEN across the apps: the sentence keeps one line and gives way with "…", Restore beside it.
		// With a note there are two, and all of both is shown
		oneLine: options.note === undefined,
		...(options.restore === undefined && options.more === undefined
			? {}
			: {
					action: h.span.attrs(sx(styles.actions)).children(
						options.restore !== undefined &&
							Button(h, { size: "sm", emphasis: "outline" })
								.attrs({ disabled: options.restore.busy === true ? "" : undefined })
								.on("click", options.restore.pressed)
								.children("Restore"),
						options.more,
					),
				}),
	})
