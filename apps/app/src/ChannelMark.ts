import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// A channel's mark before its name, wherever a screen writes one: a private channel's lock, any
// other's "#". The one place that chooses between them, so the sidebar, Chat's list, a channel's
// header and its first page all say the same. A direct conversation has its avatar instead.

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

/** A channel's name after its mark, as a header or a line of words shows it: "# general". */
export const markedName = <M>(
	h: Html.H<M>,
	channel: { readonly title: string; readonly private: boolean },
) =>
	h.span
		.attrs(sx(styles.named))
		// the space keeps the words "# general" when read as text; the gap draws it
		.children(channelMark(h, channel), " ", h.span.attrs(sx(styles.name)).children(channel.title))
