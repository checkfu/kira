import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { lookingOf } from "./Looking.ts"
import type { Looks } from "./Looking.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

// The one line every archived record's page says above it: an issue's, a doc's, a project's, a
// table's, a row's, an automation's, a channel's, a coding session's. One sentence, one place, and
// Restore in it when the person may bring the record back. Whether they may is asked here: a page
// says what is archived, and a reader who only looks is neither offered the way back nor told of it.

const styles = stylex.create({
	actions: { display: "inline-flex", alignItems: "center", gap: space.sm, flexShrink: 0 },
})

/** What an archived record's page says: "This issue is archived." */
export const archivedWords = (what: string): string => `This ${what} is archived.`

/** Why a record takes no change from its reader now, or undefined where it takes one. */
export const lockedWords = (from: Looks, what: string, archived: boolean): string | undefined => {
	const looking = lookingOf(from)
	if (archived) {
		return looking ? archivedWords(what) : `${archivedWords(what)} Restore it to change it.`
	}
	return looking ? "Only members can change this." : undefined
}

interface ArchivedBannerOptions<M> {
	/** what the record is called: "issue", "doc", "conversation" */
	readonly what: string
	/** what archiving it did that a reader would not know, in a sentence */
	readonly note?: string
	/** Restore, where it is brought back from here: what a press sends, and whether it waits now */
	readonly restore?: { readonly pressed: M; readonly busy?: boolean }
	/** what it was archived with, and comes back with alone: "the archived doc Plan" */
	readonly cameWith?: string
	/** what else is offered after Restore: Delete for good */
	readonly more?: View.Content<M>
}

/** "This <what> is archived.", with Restore beside it for a reader who may change things. */
export const ArchivedBanner = <M>(
	h: Html.H<M> & Looks,
	options: ArchivedBannerOptions<M>,
): View.Content<M> => {
	const looking = lookingOf(h)
	const restore = looking ? undefined : options.restore
	const more = looking ? undefined : options.more
	const { cameWith } = options
	return InlineNotice(h, {
		text:
			options.note === undefined
				? archivedWords(options.what)
				: `${archivedWords(options.what)} ${options.note}`,
		// SEEN across the apps: the sentence keeps one line and gives way with "…", Restore beside it.
		// With a note there are two, and all of both is shown
		oneLine: options.note === undefined,
		...(restore === undefined && more === undefined && cameWith === undefined
			? {}
			: {
					action: h.span.attrs(sx(styles.actions)).children(
						cameWith !== undefined &&
							h.span.children(
								`It came with ${cameWith}${looking ? "." : ": restore that one to bring it back."}`,
							),
						restore !== undefined &&
							Button(h, { size: "sm", emphasis: "outline" })
								.attrs({ disabled: restore.busy === true ? "" : undefined })
								.on("click", restore.pressed)
								.children("Restore"),
						more,
					),
				}),
	})
}
