import type { OwnTheme } from "@kira/board/Preferences"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CopyText } from "../Clipboard.ts"
import { failureText, SetPreferences } from "../Kira.ts"
import { hardToRead, PICKED, READY, readable, themeIn, themeText, WORDS } from "../OwnTheme.ts"
import type { Picked } from "../OwnTheme.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ColorPicker } from "../ui/uicontext/components/canvas/ColorPicker.ts"
import { inNotation, parseColor, writeColor } from "../ui/uicontext/components/canvas/CssColor.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, corner, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { ownColorsLabels } from "./locale/en/ownColors.ts"
import { failed, part, row } from "./parts.ts"

const { t: say } = wordsOf(ownColorsLabels)

// The three colors of a person's own theme, under Appearance while they have it on: ready-made
// ones to start from, a picker for each, what is hard to read, and the theme as text.

const Which = Schema.Literals(PICKED)
type Which = typeof Which.Type

const NAMES = {
	background: "settings.ownColors.background",
	text: "settings.ownColors.text",
	accent: "settings.ownColors.accent",
} as const satisfies Record<Which, string>
const HINTS = {
	background: "settings.ownColors.backgroundHint",
	text: "settings.ownColors.textHint",
	accent: "settings.ownColors.accentHint",
} as const satisfies Record<Which, string>
const PICKS = {
	background: "settings.ownColors.pickBackground",
	text: "settings.ownColors.pickText",
	accent: "settings.ownColors.pickAccent",
} as const satisfies Record<Which, string>

const Colors = Schema.Struct({
	background: Schema.String,
	text: Schema.String,
	accent: Schema.String,
})

const Message = UiSchema.TaggedEnum({
	ClickedSwatch: { which: Which },
	Picked: { which: Which, color: Schema.String, live: Schema.Boolean },
	Took: { colors: Colors },
	Pasted: { text: Schema.String },
	Saved: { reason: Schema.NullOr(Schema.String) },
	ClickedCopy: {},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	Ignored: {},
})

/** A color as the picker writes it, in any of CSS's notations, as the hex a theme is kept in. */
const hexOf = (css: string): string | null => {
	const read = parseColor(css)
	return read === null ? null : writeColor(inNotation(read, "hex")).slice(0, 7).toLowerCase()
}

const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	ready: {
		display: "grid",
		gridTemplateColumns: {
			default: "repeat(3, minmax(0, 1fr))",
			[NARROW]: "repeat(2, minmax(0, 1fr))",
		},
		gap: 8,
	},
	sample: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: 8,
		minHeight: 44,
		paddingInline: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.controlLine,
		borderRadius: corner.card,
		fontFamily: "inherit",
		fontSize: font.base,
		fontWeight: 500,
		cursor: "pointer",
		outlineOffset: 2,
		outlineWidth: { default: 0, ":focus-visible": 2 },
		outlineStyle: "solid",
		outlineColor: color.focusRing,
	},
	worn: { borderColor: color.accent, boxShadow: `0 0 0 1px ${color.accent}` },
	drawn: (background: string, ink: string) => ({ backgroundColor: background, color: ink }),
	filled: (fill: string) => ({ backgroundColor: fill }),
	dot: { flexShrink: 0, width: 12, height: 12, borderRadius: 6 },
	pick: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 44,
		paddingInline: 4,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
		fontSize: font.meta,
		cursor: "pointer",
		outlineWidth: { default: 0, ":focus-visible": 2 },
		outlineStyle: "solid",
		outlineColor: color.focusRing,
	},
	chip: {
		width: 24,
		height: 24,
		boxSizing: "border-box",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.controlLine,
		borderRadius: corner.control,
	},
	picker: { maxWidth: 280, paddingBlock: 4, paddingInline: 14, paddingBlockEnd: 14 },
	paste: { flexGrow: 1, minWidth: 0 },
})

export const OwnColors = Html.component({
	name: "SettingsOwnColors",
	reads: { locale: localeSource },
	props: Colors,
	model: Schema.Struct({
		/** what is shown while it is dragged or on its way to be kept */
		draft: Schema.NullOr(Colors),
		/** whose picker is open */
		open: Schema.NullOr(Which),
		/** words pasted that hold no theme */
		pasted: Schema.String,
		error: Schema.NullOr(Schema.String),
	}),
	message: Message,
})
	.make({
		init: () => ({ draft: null, open: null, pasted: "", error: null }),
		update: ($, message) => {
			const now: Picked = $.model.draft ?? $.props
			const keep = ({ background, text, accent }: Picked) => {
				const theme: OwnTheme = { on: true, background, text, accent }
				return $.evolve({ draft: { background, text, accent }, pasted: "", error: null }).run(
					SetPreferences.make({ theme }).pipe(
						Command.match({
							onSuccess: () => Message.Saved({ reason: null }),
							onFailure: (failure) => Message.Saved({ reason: failureText(failure) }),
						}),
					),
				)
			}
			return Message.match(message, {
				ClickedSwatch: ({ which }) => $.evolve({ open: $.model.open === which ? null : which }),
				Picked: ({ which, color: css, live }) => {
					const hex = hexOf(css)
					if (hex === null) {
						return $.model
					}
					const next = { ...now, [which]: hex }
					return live ? $.evolve({ draft: next }) : keep(next)
				},
				Took: ({ colors }) => keep(colors),
				Pasted: ({ text }) => {
					const found = themeIn(text)
					return found === null ? $.evolve({ pasted: text }) : keep(found)
				},
				// not kept: the colors go back to those that are
				Saved: ({ reason }) =>
					reason === null ? $.model : $.evolve({ draft: null, error: reason }),
				ClickedCopy: () =>
					$.run(
						CopyText.make({ text: themeText(now), title: say($, "settings.ownColors.copied") }),
					),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: "copy-theme", title, variant: copied ? "success" : "danger" }),
					),
				Ignored: () => $.model,
			})
		},
		view: (h, model) => {
			const now: Picked = model.draft ?? h.props
			const poor = hardToRead(now)
			return h.div.attrs(sx(part.section)).children(
				h.h3.attrs(sx(part.heading)).children(say(h, "settings.ownColors.title")),
				h.div
					.attrs({
						role: "group",
						"aria-label": say(h, "settings.ownColors.ready"),
						...sx(styles.ready),
					})
					.children(
						...READY.map((each) => {
							const worn = PICKED.every((which) => each[which] === now[which])
							return h.button
								.key(each.name)
								.attrs({
									type: "button",
									"aria-pressed": worn ? "true" : "false",
									...sx(
										styles.sample,
										styles.drawn(each.background, each.text),
										worn && styles.worn,
									),
								})
								.on(
									"click",
									Message.Took({
										colors: { background: each.background, text: each.text, accent: each.accent },
									}),
								)
								.children(
									each.name,
									h.span.attrs({
										"aria-hidden": "true",
										...sx(styles.dot, styles.filled(each.accent)),
									}),
								)
						}),
					),
				h.div.attrs(sx(part.card)).children(
					...PICKED.flatMap((which) => [
						row(
							h,
							say(h, NAMES[which]),
							h.span.attrs(sx(part.hint, part.hintWrap)).children(say(h, HINTS[which])),
							h.button
								.attrs({
									type: "button",
									"aria-label": say(h, PICKS[which], { color: now[which] }),
									"aria-expanded": model.open === which ? "true" : "false",
									...sx(styles.pick),
								})
								.on("click", Message.ClickedSwatch({ which }))
								.children(h.span.attrs(sx(styles.chip, styles.filled(now[which]))), now[which]),
						),
						model.open === which &&
							h.div
								.key(`picker:${which}`)
								.attrs(sx(styles.picker))
								.children(
									ColorPicker(h, {
										key: which,
										props: { value: now[which], alpha: false },
										onEmit: {
											RequestedColor: ({ color: css, live }) =>
												Message.Picked({ which, color: css, live }),
											// no tokens are offered here
											RequestedToken: () => Message.Ignored(),
										},
									}),
								),
					]),
				),
				poor.length > 0 &&
					h.div.attrs({ role: "status", ...sx(part.note) }).children(
						h.p.attrs(sx(part.noteText)).children(
							poor
								.map(({ which, ratio }) =>
									say(h, "settings.ownColors.hardToRead", {
										name: say(h, NAMES[which]),
										ratio: ratio.toFixed(1),
										enough: WORDS,
									}),
								)
								.join(" "),
						),
						// in the colors it offers: the theme's own text can't be read here
						Button(h, {
							size: "sm",
							emphasis: "outline",
							style: styles.drawn(now.background, readable(now).text),
						})
							.on(
								"click",
								Message.Took({
									colors: readable({
										background: now.background,
										text: now.text,
										accent: now.accent,
									}),
								}),
							)
							.children(say(h, "settings.ownColors.makeReadable")),
					),
				h.div.attrs(sx(part.note)).children(
					Input(h, { size: "sm", style: styles.paste })
						.attrs({
							"aria-label": say(h, "settings.ownColors.paste"),
							placeholder: say(h, "settings.ownColors.paste"),
							autocomplete: "off",
							spellcheck: "false",
						})
						.value(model.pasted)
						.on("input", ({ value }) => Message.Pasted({ text: value })),
					Button(h, { size: "sm", emphasis: "outline" })
						.on("click", Message.ClickedCopy())
						.children(say(h, "settings.ownColors.copy")),
				),
				model.pasted !== "" &&
					h.p
						.attrs({ role: "status", ...sx(part.noteText) })
						.children(say(h, "settings.ownColors.noTheme", { theme: themeText(now) })),
				failed(h, model.error),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))
