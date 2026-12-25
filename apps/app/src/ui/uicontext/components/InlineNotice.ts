import { Effect } from "effect"
import { Component, Mount } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { iconStroke } from "./IconStroke.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import "./Truncated.ts"
import { color, font, space } from "./tokens.stylex.ts"

// InlineNotice: one line under a form, a list or a button that says what just happened or what's
// wrong: "Saved 2 minutes ago", "Couldn't reach the server. Retrying in 10s.", "3 rows skipped".
// It's a live region, so a screen reader says it when the text changes: politely for news, at once
// for an error. Keep it in the page while empty, so the first message is heard too. For a message
// that stands apart, with a title and actions, Callout is the bigger fit.
//
//   InlineNotice(h, { tone: "success", text: model.savedAt === null ? "" : `Saved at ${model.savedAt}` })
//   InlineNotice(h, { tone: "danger", text: "Couldn't save. Check your connection and try again." })

const styles = stylex.create({
	root: {
		display: "flex",
		alignItems: "flex-start",
		gap: space.xs,
		margin: 0,
		fontSize: font.sm,
		lineHeight: 1.45,
		color: color.muted,
		textWrap: "pretty",
	},
	// a line held for the first message. With one, a least height would let a full column press it to that
	empty: { minBlockSize: "1.45em" },
	sm: { fontSize: font.xs },
	icon: { flexShrink: 0, marginBlockStart: "0.18em" },
	neutral: { color: color.muted },
	info: { color: color.info },
	success: { color: color.success },
	warning: { color: color.warning },
	danger: { color: color.danger },
	text: { color: color.fg },
	quiet: { color: color.muted },
	// one line: the text gives way first, ending in "…", and the action stays right after it
	oneLine: { alignItems: "center", minInlineSize: 0 },
	cut: { minInlineSize: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

type Tone = "neutral" | "info" | "success" | "warning" | "danger"

const paths: Record<Exclude<Tone, "neutral">, string> = {
	info: "M8 7.2v3.6M8 5.2v.01M14 8A6 6 0 112 8a6 6 0 0112 0z",
	success: "M5.2 8.2l1.9 1.9 3.7-4M14 8A6 6 0 112 8a6 6 0 0112 0z",
	warning:
		"M8 6v3M8 11.2v.01M7.1 2.6L1.7 12a1 1 0 00.9 1.5h10.8a1 1 0 00.9-1.5L8.9 2.6a1 1 0 00-1.8 0z",
	danger: "M8 4.8v3.8M8 11v.01M14 8A6 6 0 112 8a6 6 0 0112 0z",
}

export interface InlineNoticeOptions<M> {
	/** What happened or what's wrong. Empty draws only the live region, so the next text is heard. */
	readonly text: string
	/** `danger` is announced at once; the others wait for a pause. */
	readonly tone?: Tone
	/** Something to do about it, after the text: a Retry button, a link. */
	readonly action?: View.Content<M>
	readonly size?: "sm" | "md"
	/** Keep it to one line: text with no room ends in "…" (whole on hover), the action beside it. */
	readonly oneLine?: boolean
	/** It answers a press that may be far down the page: it comes into view as it is drawn. */
	readonly comesIntoView?: boolean
	/** An id, for the field whose `aria-describedby` points here. */
	readonly id?: string
	readonly style?: Style
}

const ComeIntoView = Mount.make("InlineNotice.ComeIntoView", {}, (node: HTMLElement) =>
	Effect.sync(() => {
		// a page drawn where nothing scrolls (a test's) has no such method
		node.scrollIntoView?.({ block: "nearest" })
		return Component.noop
	}),
)

/** One line that says what just happened or what's wrong, announced when it changes. */
export const InlineNotice = <M>(h: Html.H<M>, options: InlineNoticeOptions<M>): View.Content<M> => {
	const tone = options.tone ?? "neutral"
	const line = options.comesIntoView === true ? h.p.onMount(ComeIntoView()) : h.p
	return line
		.attrs({
			...(options.id === undefined ? {} : { id: options.id }),
			role: tone === "danger" ? "alert" : "status",
			...sx(
				styles.root,
				options.text === "" && styles.empty,
				options.size === "sm" && styles.sm,
				styles[tone],
				options.oneLine === true && styles.oneLine,
				options.style,
			),
		})
		.children(
			options.text === "" || tone === "neutral"
				? null
				: h.svg
						.attrs({
							width: "14",
							height: "14",
							viewBox: "0 0 16 16",
							fill: "none",
							"aria-hidden": "true",
							...sx(styles.icon),
						})
						.children(
							h.path.attrs({
								d: paths[tone],
								stroke: "currentColor",
								"stroke-width": "1.5",
								"stroke-linecap": "round",
								"stroke-linejoin": "round",
								...sx(iconStroke.w150),
							}),
						),
			options.text === ""
				? null
				: h.span
						.attrs({
							dir: "auto",
							...sx(
								tone === "neutral" ? styles.quiet : styles.text,
								options.oneLine === true && styles.cut,
							),
						})
						.children(options.text),
			options.text === "" || options.action === undefined ? null : options.action,
		)
}
