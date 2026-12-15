import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import { color, corner, font, leading, space, stroke, weight } from "./tokens.stylex.ts"
import type { Tone } from "./variants.ts"
import { labels, localeSource } from "./Locale.ts"
import { calloutLabels } from "./locale/en/callout.ts"

const { t } = labels(calloutLabels)

// Callout: a short message beside the content it's about: why a setting is read-only, that a run
// was refused, what an import skipped. The tone shows in a small dot; a danger callout is an alert,
// announced when it appears, and draws its frame in red. A message about the whole product, across
// the top, is a Banner.
//
//   Callout(h, { tone: "danger", href: "/settings/billing", linkLabel: "Update payment" }, "The last payment failed.")

const styles = stylex.create({
	base: {
		display: "flex",
		alignItems: "flex-start",
		gap: space.md,
		margin: 0,
		paddingBlock: space.md,
		paddingInline: space.lg,
		fontSize: font.sm,
		lineHeight: leading.body,
		color: color.fg,
		overflowWrap: "anywhere",
		backgroundColor: color.raised,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
	},
	// a refusal is a hairline card with a red edge, never a red-filled box
	danger: { backgroundColor: color.panel, borderColor: tint.dangerEdge },
	// centered on the first line: half of what the line height leaves around the 6px dot
	dot: {
		flexShrink: 0,
		inlineSize: 6,
		blockSize: 6,
		marginBlockStart: "calc((1.45em - 6px) / 2)",
		marginInlineEnd: `calc(-1 * ${space.xxs})`,
		borderRadius: corner.pill,
	},
	text: { flexGrow: 1, minInlineSize: 0 },
	title: { display: "block", fontWeight: weight.semibold, marginBlockEnd: space.xxs },
	link: {
		color: color.accent,
		textUnderlineOffset: 2,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
})

const dots = stylex.create({
	neutral: { backgroundColor: color.muted },
	accent: { backgroundColor: color.accent },
	danger: { backgroundColor: color.danger },
	warning: { backgroundColor: color.warning },
	success: { backgroundColor: color.success },
	info: { backgroundColor: color.info },
})

export interface CalloutOptions {
	/** A few words above the message, in bold: "Couldn't reach the ledger". */
	readonly title?: string | undefined
	/** What it means: the dot's color, and `danger` makes it an alert; `neutral`, with no dot, by default. */
	readonly tone?: Tone | undefined
	/** A page or setting that helps, linked after the message. */
	readonly href?: string | undefined
	/** The link's words; "Learn more" by default. */
	readonly linkLabel?: string | undefined
	/** StyleX styles applied after the callout's own. */
	readonly style?: Style | undefined
}

export const Callout = <M, C extends View.Input<M, unknown>>(
	h: Pick<Html.H<M>, "div" | "span" | "strong" | "a">,
	options: CalloutOptions,
	content: C,
) => {
	const tone = options.tone ?? "neutral"
	return h.div
		.attrs({
			role: tone === "danger" ? "alert" : "status",
			...sx(styles.base, tone === "danger" && styles.danger, options.style),
		})
		.children(
			tone !== "neutral" && h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot, dots[tone]) }),
			h.span
				.attrs(sx(styles.text))
				.children(
					options.title !== undefined && h.strong.attrs(sx(styles.title)).children(options.title),
					content,
					options.href !== undefined && " ",
					options.href !== undefined &&
						h.a
							.attrs({ href: options.href, ...sx(styles.link) })
							.children(options.linkLabel ?? t(h, "callout.learnMore")),
				),
		)
}
