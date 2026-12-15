import { TEXT_STYLE_PARTS } from "@kira/board/Canvas"
import type { TextStyleValue } from "@kira/board/Designs"
import { kindOf, resolved, TOKEN_KINDS } from "@kira/board/TokenKinds"
import type { TokenKind, Tokened } from "@kira/board/TokenKinds"
import type { View } from "effect/ui"
import { Html as HtmlMake, type Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { FONT_FILES, fontStack } from "./Fonts.ts"
import { styles } from "./InspectorStyles.ts"
import { side } from "./SideRows.ts"

// What a design shares by name, beside its pages and layers: its tokens by kind, its text styles
// and its fonts. One changed here changes everything that uses it.

const theme = stylex.create({
	group: { display: "flex", flexDirection: "column", gap: 2 },
	headed: { display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 28 },
	count: { marginInlineStart: 6, opacity: 0.7, fontVariantNumeric: "tabular-nums" },
	row: { display: "flex", alignItems: "center", gap: 4, paddingInlineStart: 8 },
	// the name is read first, the value beside it: each takes what the narrow side can give
	part: { flexBasis: 0, flexGrow: 1 },
	// what can be done with a row, out of the way until it is pointed at or the keys reach it
	asked: {
		display: "flex",
		flexShrink: 0,
		opacity: {
			default: 0,
			":focus-within": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			"@media (hover: none)": 1,
		},
	},
	named: { paddingInline: 8, display: "flex", flexDirection: "column", gap: 4 },
	none: { margin: 0, paddingInline: 8, color: color.muted, lineHeight: 1.5 },
})

/** What each part of a text style is called beside its field. */
const PART_WORDS = {
	fontFamily: "Font",
	fontSize: "Size",
	fontWeight: "Weight",
	lineHeight: "Line height",
	letterSpacing: "Letter spacing",
} as const satisfies Record<keyof TextStyleValue, string>

export interface ThemeTo<M> {
	readonly searched: (query: string) => M
	/** a token takes a value; null deletes it */
	readonly tokenSet: (name: string, value: string | null) => M
	readonly tokenAdded: (kind: TokenKind) => M
	readonly tokenRenamed: (from: string, to: string) => M
	readonly tokenCopied: (name: string) => M
	/** a text style takes these values; null deletes it, its texts keeping their type */
	readonly textStyleSet: (name: string, value: TextStyleValue | null) => M
	readonly textStyleAdded: () => M
	/** font files were picked to carry in the design */
	readonly fontsPicked: (
		files: ReadonlyArray<{ readonly name: string; readonly type: string; readonly uri: string }>,
	) => M
	/** the design stops carrying a font */
	readonly fontRemoved: (family: string) => M
}

/** The field that finds in the theme: what ⌘F goes to. */
export const ThemeSearchRef = HtmlMake.ref("DesignTheme.search", "input")

/** Whether a search finds something by any of its words. */
const finds = (query: string, ...words: ReadonlyArray<string>): boolean => {
	const asked = query.trim().toLowerCase()
	return asked === "" || words.some((each) => each.toLowerCase().includes(asked))
}

/** The Theme tab: what the side shows in place of the pages and layers. */
export const Theme = <M>(
	h: Html.H<M>,
	options: {
		readonly locked: boolean
		readonly query: string
		readonly tokens: ReadonlyArray<Tokened>
		readonly textStyles: ReadonlyArray<TextStyleValue & { readonly name: string }>
		readonly fonts: ReadonlyArray<{ readonly family: string }>
		readonly to: ThemeTo<M>
	},
): ReadonlyArray<View.Content<M>> => {
	const { locked, query, tokens, to } = options
	const searching = query.trim() !== ""

	/** A heading with how many there are, and its "+". */
	const headed = (label: string, count: number, add: View.Content<M> | false, says?: string) =>
		h.div
			.attrs(sx(theme.headed))
			.children(
				h.h3
					.attrs({ title: says, ...sx(side.heading) })
					.children(label, count > 0 && h.span.attrs(sx(theme.count)).children(String(count))),
				!locked && add,
			)
	const plus = (label: string, on: M) =>
		Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
			.attrs({ "aria-label": label, title: label })
			.on("click", on)
			.children(FrameIcon(h, "plus"))

	const row = (token: Tokened, kind: TokenKind | undefined) =>
		h.div
			.key(token.name)
			.attrs(sx(theme.row, stylex.defaultMarker()))
			.children(
				kind === "color" &&
					h.span.attrs({
						"aria-hidden": "true",
						...sx(styles.swatch, styles.shade(resolved(token.value, tokens))),
					}),
				Input(h, { size: "sm", style: [styles.control, theme.part] })
					.key(`name:${token.name}`)
					.attrs({
						"aria-label": `Name of ${token.name}`,
						title: `--${token.name}`,
						value: token.name,
						disabled: locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value }) => to.tokenRenamed(token.name, value)),
				Input(h, { size: "sm", style: [styles.control, theme.part] })
					.key(`token:${token.name}:${token.value}`)
					.attrs({
						"aria-label": `Token ${token.name}`,
						title: token.value,
						value: token.value,
						disabled: locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value }) =>
						to.tokenSet(token.name, value.trim() === "" ? null : value.trim()),
					),
				!locked &&
					h.div.attrs(sx(theme.asked)).children(
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.attrs({ "aria-label": `Duplicate token ${token.name}`, title: "Duplicate" })
							.on("click", to.tokenCopied(token.name))
							.children(FrameIcon(h, "copy")),
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.attrs({ "aria-label": `Delete token ${token.name}`, title: "Delete" })
							.on("click", to.tokenSet(token.name, null))
							.children("×"),
					),
			)

	const kinds = new Map(tokens.map((token) => [token.name, kindOf(token, tokens)]))
	const group = (
		label: string,
		kind: TokenKind | undefined,
		add: View.Content<M> | false,
	): View.Content<M> | false => {
		const held = tokens.filter((token) => kinds.get(token.name) === kind)
		const shown = held.filter((token) => finds(query, token.name, token.value, label))
		// a search shows what it finds, and a kind of none is there to add the first of
		return (searching || add === false) && shown.length === 0
			? false
			: h.section
					.key(label)
					.attrs({ "aria-label": `${label} tokens`, ...sx(theme.group) })
					.children(headed(label, held.length, add), ...shown.map((token) => row(token, kind)))
	}

	const styled = options.textStyles.filter((style) =>
		finds(query, style.name, style.fontFamily, "Text styles"),
	)
	const textStyles =
		searching && styled.length === 0
			? false
			: h.section
					.key("text-styles")
					.attrs({ "aria-label": "Text styles", ...sx(theme.group) })
					.children(
						headed(
							"Text styles",
							options.textStyles.length,
							plus("New text style", to.textStyleAdded()),
						),
						...styled.map((style) =>
							h.div
								.key(style.name)
								.attrs(sx(theme.named))
								.children(
									h.div.attrs(sx(theme.headed)).children(
										h.span.children(style.name),
										!locked &&
											Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
												.attrs({ "aria-label": `Delete text style ${style.name}` })
												.on("click", to.textStyleSet(style.name, null))
												.children("×"),
									),
									h.div.attrs(sx(styles.grid)).children(
										TEXT_STYLE_PARTS.map((part) =>
											h.label
												.key(part)
												.attrs(sx(styles.field, part === "fontFamily" && styles.wide))
												.children(
													PART_WORDS[part],
													Input(h, { size: "sm", style: styles.control })
														.key(`text-style:${style.name}:${part}:${style[part]}`)
														.attrs({
															"aria-label": `${style.name} ${PART_WORDS[part].toLowerCase()}`,
															value: style[part],
															disabled: locked ? "" : undefined,
															spellcheck: "false",
														})
														.on("change", ({ value }) =>
															value.trim() === "" || value.trim() === style[part]
																? to.textStyleSet(style.name, style)
																: to.textStyleSet(style.name, { ...style, [part]: value.trim() }),
														),
												),
										),
									),
								),
						),
					)

	const carried = options.fonts.filter((each) => finds(query, each.family, "Fonts"))
	const addFont = h.label
		.attrs({
			title: "Add a font",
			...sx(...buttonStyle({ size: "sm", emphasis: "ghost", iconOnly: true }), styles.picker),
		})
		.children(
			h.input
				.key("font")
				.attrs({
					type: "file",
					multiple: "",
					accept: FONT_FILES,
					"aria-label": "Add a font",
					...sx(visuallyHidden),
				})
				.value("")
				.on("change", ({ files }) =>
					files.length === 0
						? undefined
						: to.fontsPicked(
								[...files].map((file) => ({
									name: file.name,
									type: file.type,
									uri: URL.createObjectURL(file),
								})),
							),
				),
			FrameIcon(h, "plus"),
		)
	const fonts =
		searching && carried.length === 0
			? false
			: h.section
					.key("fonts")
					.attrs({ "aria-label": "Fonts", ...sx(theme.group) })
					.children(
						headed("Fonts", options.fonts.length, addFont),
						...carried.map((each) =>
							h.div
								.key(each.family)
								.attrs(sx(side.row))
								.children(
									h.span
										.attrs(sx(side.rowText, styles.inFont(fontStack(each.family))))
										.children(each.family),
									!locked &&
										Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
											.attrs({ "aria-label": `Stop carrying ${each.family}` })
											.on("click", to.fontRemoved(each.family))
											.children("×"),
								),
						),
					)

	const sections = [
		...TOKEN_KINDS.map(({ kind, label }) =>
			group(label, kind, plus(`New ${label.toLowerCase()} token`, to.tokenAdded(kind))),
		),
		group("Other", undefined, false),
		textStyles,
		fonts,
	]
	return [
		Input(h, { size: "sm" })
			.key("theme-search")
			.attrs({ type: "search", "aria-label": "Find in the theme", placeholder: "Find…" })
			.ref(ThemeSearchRef)
			.value(query)
			.on("input", ({ value }) => to.searched(value)),
		...(searching && sections.every((each) => each === false)
			? [h.p.key("none").attrs(sx(theme.none)).children("Nothing in the theme by that name.")]
			: sections.flatMap((each) => (each === false ? [] : [each]))),
	]
}
