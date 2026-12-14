import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { iconPaths } from "./ui/uicontext/components/icons/paths.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// A channel's mark before its name, wherever a screen writes one: a private channel's lock, any
// other's "#". The one place that chooses between them, so the sidebar, Chat's list, a channel's
// header and its first page all say the same. A direct conversation has its avatar instead. And
// the mark after the name of a conversation its reader muted: a bell struck through.

const styles = stylex.create({
	mark: {
		display: "flex",
		justifyContent: "center",
		inlineSize: 15,
		flexShrink: 0,
		textAlign: "center",
		color: color.faint,
	},
	named: {
		display: "inline-flex",
		alignItems: "center",
		gap: 4,
		minWidth: 0,
		verticalAlign: "bottom",
	},
	name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
})

/** A private channel's lock where another has its "#": only its people read it. */
export const channelMark = <M>(h: Html.H<M>, channel: { readonly private: boolean }) =>
	channel.private
		? h.span
				.attrs({ "aria-label": "Private", role: "img", ...sx(styles.mark) })
				.children(FrameIcon(h, "lock", 13))
		: h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }).children("#")

/**
 * A conversation its reader muted, after its name: it tells them only of a mention. The kit's bell,
 * struck through as its other "off" marks are.
 */
export const mutedMark = <M>(h: Html.H<M>) =>
	h.span.attrs({ "aria-label": "Muted", role: "img", ...sx(styles.mark) }).children(
		h.svg
			.attrs({
				width: "13",
				height: "13",
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "1.65",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
				"aria-hidden": "true",
			})
			.children(h.path.attr("d", `${iconPaths.bell}M3 3l18 18`)),
	)

/** A channel's name after its mark, as a header or a line of words shows it: "# general". */
export const markedName = <M>(
	h: Html.H<M>,
	/** muted: the reader muted it, and a header says so; a line of words leaves it out */
	channel: { readonly title: string; readonly private: boolean; readonly muted?: boolean },
) =>
	h.span
		.attrs(sx(styles.named))
		// the space keeps the words "# general" when read as text; the gap draws it
		.children(
			channelMark(h, channel),
			" ",
			h.span.attrs(sx(styles.name)).children(channel.title),
			channel.muted === true && mutedMark(h),
		)
