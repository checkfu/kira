import { searchFold } from "@kira/board/SearchTerms"
import { TEXT_STYLE_PARTS } from "@kira/board/Canvas"
import type { TextStyleValue } from "@kira/board/Canvas"
import {
	DARK,
	kindOf,
	modesOf,
	resolved,
	TOKEN_KINDS,
	tokensInMode,
	valueIn,
} from "@kira/board/TokenKinds"
import type { TokenKind } from "@kira/board/TokenKinds"
import { DESCRIPTION_LIMIT } from "@kira/board/ThemeCss"
import type { Themed } from "@kira/board/ThemeCss"
import type { View } from "effect/ui"
import { Html as HtmlMake } from "effect/ui/html"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { Input, InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { modeName } from "./TokensFor.ts"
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
	// the name is read first and is the longer, such as font-weight-1; the value has what is left, and
	// never less than a color such as #3b82f6 takes
	name: { flexBasis: 0, flexGrow: 3 },
	value: { flexBasis: 0, flexGrow: 2, minWidth: 82 },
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
	token: { display: "flex", flexDirection: "column", gap: 2 },
	mode: { display: "flex", alignItems: "center", gap: 4 },
	fill: { flexGrow: 1, minWidth: 0 },
	// in from the token it is about, and as quiet as a caption
	words: { marginInlineStart: 8, width: "auto", color: color.muted },
	top: { display: "flex", alignItems: "center", gap: 4 },
	// the search takes what its menu leaves
	search: { flexBasis: 0, flexGrow: 1 },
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

interface ThemeTo<M> {
	readonly searched: (query: string) => M
	/** a token takes a value; null deletes it */
	readonly tokenSet: (name: string, value: string | null) => M
	/** a token takes a value in the mode shown; "" keeps its default there */
	readonly tokenSetInMode: (name: string, value: string) => M
	/** the values of a mode are shown; null, the default ones */
	readonly modePicked: (mode: string | null) => M
	readonly modeAdded: () => M
	/** the mode shown takes another name, or with null goes */
	readonly modeRenamed: (to: string | null) => M
	readonly tokenAdded: (kind: TokenKind) => M
	readonly tokenRenamed: (from: string, to: string) => M
	readonly tokenCopied: (name: string) => M
	/** what a token is for is to be written; null when that is given up */
	readonly describing: (name: string | null) => M
	/** what a token is for; "" says nothing */
	readonly tokenDescribed: (name: string, words: string) => M
	/** the tokens go to the clipboard as CSS, or come from it */
	readonly themeCopied: () => M
	readonly themePasted: () => M
	/** a text style takes these values; null deletes it, its texts keeping their type */
	readonly textStyleSet: (name: string, value: TextStyleValue | null) => M
	readonly textStyleAdded: () => M
	/** font files were picked to carry in the design */
	readonly fontsPicked: (files: ReadonlyArray<File>) => M
	/** the design stops carrying a font */
	readonly fontRemoved: (family: string) => M
}

/** The field that finds in the theme: what ⌘F goes to. */
export const ThemeSearchRef = HtmlMake.ref("DesignTheme.search", "input")

/** The field a description is about to be written in. */
export const ThemeWordsRef = HtmlMake.ref("DesignTheme.words", "input")

/** Whether a search finds something by any of its words. */
const finds = (query: string, ...words: ReadonlyArray<string>): boolean => {
	const asked = searchFold(query.trim())
	return asked === "" || words.some((each) => searchFold(each).includes(asked))
}

/** The Theme tab: what the side shows in place of the pages and layers. */
export const Theme = <M, R = never>(
	h: Html.H<M>,
	options: {
		readonly locked: boolean
		readonly query: string
		readonly tokens: ReadonlyArray<Themed>
		/** the mode whose values are shown; null for the default ones */
		readonly mode: string | null
		/** the token whose description is being written, though it has none yet */
		readonly describing: string | null
		readonly textStyles: ReadonlyArray<TextStyleValue & { readonly name: string }>
		readonly fonts: ReadonlyArray<{ readonly family: string }>
		/** the fonts it names and nobody brought, over those it carries */
		readonly missing: View.Content<M, R>
		readonly to: ThemeTo<M>
	},
): ReadonlyArray<View.Content<M, R>> => {
	const { locked, query, tokens, mode, to } = options
	const palette = tokensInMode(tokens, mode ?? undefined)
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

	/** What a token is for, under it: there once something is said, or is about to be. */
	const describing = (token: Themed) => {
		const now = options.describing === token.name
		const field = Input(h, { size: "sm", style: [styles.control, theme.words] })
			.key(`words:${token.name}:${token.description ?? ""}`)
			.attrs({
				"aria-label": `Description of ${token.name}`,
				placeholder: "What it is for",
				value: token.description ?? "",
				maxlength: String(DESCRIPTION_LIMIT),
				disabled: locked ? "" : undefined,
			})
			.on("change", ({ value }) => to.tokenDescribed(token.name, value))
		// the one asked for takes the focus, and left with nothing written, it goes
		return now
			? field.ref(ThemeWordsRef).on("blur", to.describing(null))
			: token.description !== undefined && field
	}
	const line = (token: Themed, kind: TokenKind | undefined) =>
		h.div.attrs(sx(theme.row, stylex.defaultMarker())).children(
			kind === "color" &&
				h.span.attrs({
					"aria-hidden": "true",
					...sx(styles.swatch, styles.shade(resolved(`var(--${token.name})`, palette))),
				}),
			Input(h, { size: "sm", style: [styles.control, theme.name] })
				.key(`name:${token.name}`)
				.attrs({
					"aria-label": `Name of ${token.name}`,
					title: `--${token.name}`,
					value: token.name,
					disabled: locked ? "" : undefined,
					spellcheck: "false",
				})
				.on("change", ({ value }) => to.tokenRenamed(token.name, value)),
			mode !== null &&
				Input(h, { size: "sm", style: [styles.control, theme.value] })
					.key(`token:${token.name}:${mode}:${valueIn(token, mode) ?? ""}`)
					.attrs({
						"aria-label": `Token ${token.name} in ${modeName(mode)}`,
						title: valueIn(token, mode) ?? `${token.value}, as by default`,
						placeholder: token.value,
						value: valueIn(token, mode) ?? "",
						disabled: locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value }) => to.tokenSetInMode(token.name, value.trim())),
			mode === null &&
				Input(h, { size: "sm", style: [styles.control, theme.value] })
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
					Menu(h, {
						key: `menu:${token.name}`,
						props: {
							label: `Actions for ${token.name}`,
							iconOnly: true,
							emphasis: "ghost",
							quiet: true,
							size: "xs",
							align: "end",
							entries: [
								{ _tag: "Item", value: "duplicate", label: "Duplicate" },
								...(token.description === undefined
									? [{ _tag: "Item" as const, value: "describe", label: "Add a description" }]
									: []),
								{ _tag: "Separator" },
								{ _tag: "Item", value: "delete", label: "Delete", tone: "danger" },
							],
						},
						onEmit: only({
							RequestedPick: ({ value }) =>
								value === "duplicate"
									? to.tokenCopied(token.name)
									: value === "describe"
										? to.describing(token.name)
										: to.tokenSet(token.name, null),
						}),
					}),
				),
		)

	const row = (token: Themed, kind: TokenKind | undefined) =>
		h.div.key(token.name).attrs(sx(theme.token)).children(line(token, kind), describing(token))

	const kinds = new Map(tokens.map((token) => [token.name, kindOf(token, tokens)]))
	const group = (
		label: string,
		kind: TokenKind | undefined,
		add: View.Content<M> | false,
	): View.Content<M> | false => {
		const held = tokens.filter((token) => kinds.get(token.name) === kind)
		const shown = held.filter((token) =>
			finds(query, token.name, token.value, token.description ?? "", label),
		)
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
				.on("change", ({ files }) => (files.length === 0 ? undefined : to.fontsPicked(files))),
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
						!searching && options.missing,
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

	const sections: ReadonlyArray<View.Content<M, R> | false> = [
		...TOKEN_KINDS.map(({ kind, label }) =>
			group(label, kind, plus(`New ${label.toLowerCase()} token`, to.tokenAdded(kind))),
		),
		group("Other", undefined, false),
		textStyles,
		fonts,
	]
	return [
		h.div
			.key("theme-search")
			.attrs(sx(theme.top))
			.children(
				Input(h, { size: "sm", style: theme.search })
					.attrs({ type: "search", "aria-label": "Find in the theme", placeholder: "Find…" })
					.ref(ThemeSearchRef)
					.value(query)
					.on("input", ({ value }) => to.searched(value)),
				Menu(h, {
					key: "theme-menu",
					props: {
						label: "Copy or paste the theme",
						iconOnly: true,
						emphasis: "ghost",
						quiet: true,
						size: "sm",
						align: "end",
						entries: [
							{
								_tag: "Item",
								value: "copy",
								label: "Copy theme as CSS",
								disabled: tokens.length === 0,
							},
							{ _tag: "Item", value: "paste", label: "Paste theme", disabled: locked },
						],
					},
					onEmit: only({
						RequestedPick: ({ value }) => (value === "copy" ? to.themeCopied() : to.themePasted()),
					}),
				}),
			),
		h.div
			.key("theme-mode")
			.attrs(sx(theme.group))
			.children(
				h.div.attrs(sx(theme.mode)).children(
					InputGroup(
						h,
						{ quiet: true, start: "Mode", style: [styles.frame, theme.fill] },
						Select(h, { size: "sm", style: styles.control })
							.key(`mode:${mode ?? ""}`)
							.attrs({ "aria-label": "Mode shown" })
							.on("change", ({ value }) => to.modePicked(value === "" ? null : value))
							.children(
								[...new Set(["", ...modesOf(tokens), mode ?? ""])].map((each) =>
									h.option
										.key(each)
										.attrs({ value: each, selected: each === (mode ?? "") ? "" : undefined })
										.children(each === "" ? "Default" : modeName(each)),
								),
							),
					),
					!locked && plus("New mode", to.modeAdded()),
				),
				// dark is every design's: only a mode someone made has a name to change
				mode !== null &&
					mode !== DARK &&
					!locked &&
					h.div.attrs(sx(theme.mode)).children(
						InputGroup(
							h,
							{ quiet: true, start: "Name", style: [styles.frame, theme.fill] },
							Input(h, { size: "sm", style: styles.control })
								.key(`mode-name:${mode}`)
								.attrs({ "aria-label": "Name of the mode", value: mode, spellcheck: "false" })
								.on("change", ({ value }) => to.modeRenamed(value)),
						),
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.attrs({ "aria-label": `Delete the mode ${mode}`, title: "Delete this mode" })
							.on("click", to.modeRenamed(null))
							.children("×"),
					),
				mode !== null &&
					tokens.every((token) => valueIn(token, mode) === undefined) &&
					h.p
						.attrs(sx(theme.none))
						.children(
							"No token differs in this mode yet. Give one a value here, then pick the mode on a frame.",
						),
			),
		...(searching && sections.every((each) => each === false)
			? [h.p.key("none").attrs(sx(theme.none)).children("Nothing in the theme by that name.")]
			: sections.flatMap((each) => (each === false ? [] : [each]))),
	]
}
