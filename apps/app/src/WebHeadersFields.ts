import * as stylex from "@stylexjs/stylex"
import { HEADERS_MOST } from "@kira/board/WebHeaders"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { HeaderRow, HeadersEdit } from "./WebHeadersForm.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { field as kit, Input } from "./ui/uicontext/components/FormControls.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A web request's headers in its step's settings: a line each, its name and its value, with what
// can fill the value in when it runs.

const styles = stylex.create({
	list: { margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: space.sm },
	line: {
		listStyle: "none",
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xs,
	},
	name: { flexGrow: 1, flexBasis: "8rem", inlineSize: "auto", minInlineSize: "6rem" },
	value: { flexGrow: 2, flexBasis: "10rem", inlineSize: "auto", minInlineSize: "8rem" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

export interface WebHeadersOptions<M> {
	readonly rows: ReadonlyArray<HeaderRow>
	/** the step they are on, by its name in words */
	readonly of: string
	/** what can fill a value in: a step before, or a field of what started the run */
	readonly fills: ReadonlyArray<{ readonly text: string; readonly words: string }>
	readonly edit: (edit: HeadersEdit) => M
}

export const WebHeadersFields = <M>(h: Html.H<M>, options: WebHeadersOptions<M>): View.Content<M> =>
	h.div
		.attrs({ role: "group", "aria-label": `${options.of}'s headers`, ...sx(kit.label) })
		.children(
			h.span.children("Headers"),
			options.rows.length > 0 &&
				h.ul.attrs(sx(styles.list)).children(
					options.rows.map((row, at) => {
						const called = row.name.trim() === "" ? `header ${at + 1}` : row.name.trim()
						return h.li
							.key(String(at))
							.attrs(sx(styles.line))
							.children(
								Input(h, { size: "sm", style: styles.name })
									.attrs({
										"aria-label": `Name of header ${at + 1}`,
										placeholder: "Content-Type",
										spellcheck: "false",
										autocapitalize: "off",
									})
									.value(row.name)
									.on("input", ({ value }) => options.edit({ _tag: "Named", at, name: value })),
								Input(h, { size: "sm", style: styles.value })
									.attrs({
										"aria-label": `Value of ${called}`,
										placeholder: "application/json",
										spellcheck: "false",
										autocapitalize: "off",
									})
									.value(row.value)
									.on("input", ({ value }) => options.edit({ _tag: "Valued", at, value })),
								options.fills.length > 0 &&
									Menu(h, {
										key: `fill-header-${at}`,
										props: {
											label: `Fill in ${called} from the run`,
											title: `Fill in ${called} from the run`,
											iconOnly: true,
											icon: "+",
											emphasis: "ghost",
											size: "sm",
											entries: options.fills.map((each) => ({
												_tag: "Item" as const,
												value: each.text,
												label: each.words,
											})),
										},
										onEmit: only({
											RequestedPick: ({ value }) =>
												options.edit({ _tag: "Filled", at, text: value }),
										}),
									}),
								Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
									.attrs({ "aria-label": `Remove ${called}`, title: `Remove ${called}` })
									.on("click", options.edit({ _tag: "Removed", at }))
									.children(FrameIcon(h, "trash")),
							)
					}),
				),
			options.rows.length < HEADERS_MOST &&
				h.div.children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", options.edit({ _tag: "Added" }))
						.children("+ Add a header"),
				),
			options.rows.length > 0 &&
				h.p
					.attrs(sx(styles.note))
					.children(
						"Everyone here can read a saved automation: don't type a key or a password here.",
					),
		)
