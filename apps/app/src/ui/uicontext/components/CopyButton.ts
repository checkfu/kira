import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "./Button.ts"
import { copyMark, iconPaths } from "./icons/paths.ts"
import { sx, visuallyHidden } from "./Sx.ts"
import { touchArea } from "./touch.stylex.ts"
import { color, font, icon, space } from "./tokens.stylex.ts"
import { labels } from "./Locale.ts"
import { copyButtonLabels } from "./locale/en/copyButton.ts"
import { browserClipboardLayer } from "./BrowserClipboard.ts"
import { CopyButtonLogic, CopyButtonMessage } from "./CopyButton.core.ts"

const { t } = labels(copyButtonLabels)

const styles = stylex.create({
	root: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	// both labels share one cell, so the button keeps the width of the longer and nothing moves
	labels: { display: "inline-grid" },
	label: {
		gridRow: "1",
		gridColumn: "1",
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		gap: space.xs,
	},
	hidden: { visibility: "hidden" },
	check: { width: 12, height: 12, flexShrink: 0, color: color.success },
	glyph: { width: 14, height: 14, flexShrink: 0 },
	stroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: `calc(${icon.stroke} * 1.75 / 1.5)`,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	failed: { color: color.danger, fontSize: font.sm },
	// the size and outline of a record bar's round buttons: star, follow, archive
	round: {
		width: 28,
		height: 28,
		minWidth: 28,
		padding: 0,
		borderRadius: 999,
		color: { default: color.muted, ":hover": color.fg },
	},
	// among other facts it takes their size and color, and inks on hover
	// a finger gets the full 44px around the short quiet button
	quiet: {
		position: "relative",
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
		height: { default: 22, "@media (pointer: coarse)": 32 },
		paddingInline: space.xs,
		fontSize: font.xs,
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
	},
})

export const CopyButton = /* @__PURE__ */ Html.component(CopyButtonLogic)
	.make({
		view: (h, { feedback }) => {
			const copied = feedback === "copied"
			const check = h.svg
				.attrs({ viewBox: "0 0 12 12", ...sx(styles.check) })
				.children(h.path.attrs({ d: "M2.5 6.25l2.25 2.25 4.75-5", ...sx(styles.stroke) }))
			const iconOnly = h.props.iconOnly === true
			return h.span.attrs(sx(styles.root)).children(
				Button(h, {
					size: "sm",
					emphasis: h.props.emphasis === "quiet" ? "ghost" : (h.props.emphasis ?? "outline"),
					iconOnly,
					...(h.props.round === true && iconOnly
						? { style: styles.round }
						: h.props.emphasis === "quiet"
							? { style: styles.quiet }
							: {}),
				})
					.attr(
						"aria-label",
						iconOnly ? (h.props.accessibleName ?? h.props.label) : h.props.accessibleName,
					)
					.attr("title", iconOnly ? h.props.label : undefined)
					.on("click", CopyButtonMessage.ClickedCopy())
					.children(
						iconOnly
							? h.span
									.attrs({ "aria-hidden": "true", ...sx(styles.labels) })
									.children(
										h.span
											.attrs(sx(styles.label, copied && styles.hidden))
											.children(
												h.svg
													.attrs({ viewBox: "0 0 24 24", ...sx(styles.glyph) })
													.children(
														h.path.attrs({
															d: h.props.glyph === "link" ? iconPaths.link : copyMark,
															...sx(styles.stroke),
														}),
													),
											),
										h.span.attrs(sx(styles.label, !copied && styles.hidden)).children(check),
									)
							: h.span
									.attrs(sx(styles.labels))
									.children(
										h.span
											.attrs({
												"aria-hidden": copied ? "true" : undefined,
												...sx(styles.label, copied && styles.hidden),
											})
											.children(h.props.label),
										h.span
											.attrs({
												"aria-hidden": "true",
												...sx(styles.label, !copied && styles.hidden),
											})
											.children(check, t(h, "copyButton.copied")),
									),
					),
				h.span
					.attrs({ role: "status", ...sx(feedback === "failed" ? styles.failed : visuallyHidden) })
					.children(
						copied
							? t(h, "copyButton.copied")
							: feedback === "failed"
								? t(h, "copyButton.couldnTCopySelect")
								: "",
					),
			)
		},
	})
	.pipe(Component.provide(browserClipboardLayer))
