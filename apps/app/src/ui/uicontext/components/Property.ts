import { Mount } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Stream } from "effect"
import { GlyphView, NoOne } from "./Glyph.ts"
import { chipsThatFit } from "./ChipFit.ts"
import { sx } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import { color, corner, density, font, signal, space, stroke, weight } from "./tokens.stylex.ts"

// Typed properties, as the work-object kit shares them: List, Table, Board, Timeline and Detail
// describe their rows, columns and fields with these, so an app maps its own domain onto plain
// data once. A property is a typed field ("Status", a select); an item is one object with a value
// per property. Editing is a request: the component shows the new value at once, the app sends
// its command, and refuses with a sentence, or the value comes back through props.

import { Outcome } from "./domain/Outcome.ts"
import {
	CellState,
	isComputedKind,
	Item,
	OptionTone,
	Property,
	PropertyKind,
	PropertyOption,
	Provenance,
	Sort,
	Value,
} from "./domain/Record.ts"
import { labels, localeOf } from "./Locale.ts"
import { propertyLabels } from "./locale/en/property.ts"
import { shimmer } from "./Motion.ts"
import { spinning } from "./Loop.ts"
import {
	dialable,
	fileExtension,
	fileName,
	formatValue,
	isEmpty,
	listOf,
	optionOf,
	ratingMax,
	valueKind,
} from "./domain/RecordQuery.ts"
import { isHtmlElement } from "./Nodes.ts"

const { t } = labels(propertyLabels)

// The schemas live in the domain; these names stay for code written against this module.
export {
	CellState,
	Item,
	OptionTone,
	Outcome,
	Property,
	PropertyKind,
	PropertyOption,
	Provenance,
	Sort,
	Value,
}

// Reading, formatting, checking, sorting and grouping values live in the domain, with no host.
export {
	Edit,
	ItemAction,
	sameValue,
	isEmpty,
	isList,
	listOf,
	TITLE,
	readValue,
	optionOf,
	formatDate,
	valueKind,
	kindGlyph,
	kindLabel,
	kindWidth,
	ratingMax,
	fileName,
	formatNumber,
	dialable,
	formatValue,
	invalidValue,
	parseInput,
	inputText,
	editorOf,
	picksMany,
	inputType,
	choicesOf,
	choiceValue,
	fieldLocked,
	compareValues,
	sortItems,
	groupValue,
	groupItems,
	shownEdit,
	prunePending,
	refusals,
	type Group,
	type Shown,
} from "./domain/RecordQuery.ts"

// --- display -------------------------------------------------------------------------------------

const styles = stylex.create({
	value: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	empty: { color: color.faint },
	chips: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
		maxWidth: "100%",
		overflow: "hidden",
	},
	/** chips that open their records: as `link`, room is left beside them to press the cell */
	chipsLinked: {
		maxWidth: { default: "100%", "@media (pointer: coarse)": `calc(100% - ${density.control})` },
	},
	// a fitted chip keeps its width; no display here, so `hidden` takes it out of the line
	fitItem: { flexShrink: 0 },
	chipWhole: { flexShrink: 0 },
	moreChip: { color: color.muted, fontVariantNumeric: "tabular-nums" },
	// a chip's words: when even the first chip and "+N" don't fit, that chip narrows and ends in an ellipsis
	chipText: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
	// a chip that doesn't fit shrinks and ends its label with an ellipsis, rather than being cut off
	chip: {
		display: "inline-flex",
		flexShrink: 1,
		minWidth: 0,
		alignItems: "center",
		gap: space.xs,
		paddingInline: space.sm,
		height: 20,
		boxSizing: "border-box",
		borderRadius: corner.pill,
		// a quiet fill, no outline: a row of labels reads as text, not as a row of buttons; a tint of the
		// ink, so it shows on a hovered or selected row too
		backgroundColor: tint.fgWash,
		fontSize: font.xs,
		fontWeight: weight.medium,
		color: color.fg,
		whiteSpace: "nowrap",
	},
	number: { fontVariantNumeric: "tabular-nums" },
	// a percent with its ring: the ring, a small gap, the number
	meter: { display: "inline-flex", alignItems: "center", gap: space.xs },
	// plain words, a block in a line so a long one can end in an ellipsis
	words: { display: "inline-block", maxWidth: "100%", verticalAlign: "bottom" },
	// a long address ends in an ellipsis inside its cell; the title holds the whole of it
	link: {
		// a finger's press on a link opens it, so beside it there is always room to press the cell itself
		display: "inline-block",
		maxWidth: { default: "100%", "@media (pointer: coarse)": `calc(100% - ${density.control})` },
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		verticalAlign: "bottom",
		// an address, a number or a link in a field is a whole row to a finger
		lineHeight: { default: null, "@media (pointer: coarse)": density.control },
		color: color.accent,
		textDecoration: {
			default: "none",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "underline" },
		},
	},
	label: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	agent: { color: color.agent, fontSize: font.xs, flexShrink: 0 },
	spinner: {
		display: "inline-block",
		flexShrink: 0,
		width: 10,
		height: 10,
		borderRadius: corner.pill,
		borderWidth: 1.5,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderTopColor: color.agent,
	},
	shimmer: {
		display: "inline-block",
		width: 64,
		height: 10,
		borderRadius: corner.tag,
	},
	outdated: {
		width: 6,
		height: 6,
		flexShrink: 0,
		borderRadius: corner.pill,
		backgroundColor: color.warning,
	},
	error: { color: color.danger, fontSize: font.xs },

	pill: {
		display: "inline-flex",
		flexShrink: 0,
		alignItems: "center",
		gap: space.sm,
		maxWidth: "100%",
		height: 24,
		boxSizing: "border-box",
		paddingInline: space.md,
		borderRadius: corner.pill,
		// an outline and no fill: a label reads as a chip of its own colour's dot, at the size of the
		// words beside it, not as a smaller kind of text
		backgroundColor: "transparent",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		// a chip's words are smaller and quieter than the title's: 12px, the muted grey
		fontSize: font.meta,
		fontWeight: weight.regular,
		color: color.muted,
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
	},
	dot: { width: 8, height: 8, flexShrink: 0, borderRadius: corner.pill },
	// a quiet cell: muted words at the size of a row's other cells, no outline, no fill
	quiet: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.md,
		minWidth: 0,
		maxWidth: "100%",
		overflow: "hidden",
		whiteSpace: "nowrap",
		color: color.muted,
		fontSize: font.sm,
	},
	quietItem: { display: "inline-flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	gray: { backgroundColor: color.neutral },
	red: { backgroundColor: color.danger },
	orange: { backgroundColor: color.warning },
	yellow: { backgroundColor: color.caution },
	green: { backgroundColor: color.success },
	blue: { backgroundColor: color.info },
	indigo: { backgroundColor: color.done },
	purple: { backgroundColor: color.agent },
	failed: {
		color: color.danger,
		fontSize: font.xs,
		fontWeight: weight.semibold,
		letterSpacing: "0.02em",
		fontVariantNumeric: "tabular-nums",
	},
	computed: { color: color.muted },
	stars: {
		display: "inline-flex",
		alignItems: "center",
		gap: 1,
		fontSize: font.sm,
		lineHeight: 1,
		letterSpacing: 0,
	},
	star: { color: color.lineStrong },
	starOn: { color: color.caution },
	record: { maxWidth: 180, color: color.fg, textDecoration: "none" },
	recordMark: { color: color.faint, fontSize: font.xxs },
	file: {
		maxWidth: 160,
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		textDecoration: "none",
		color: color.fg,
		borderRadius: corner.tag,
	},
	fileMark: {
		paddingInline: 3,
		borderRadius: `calc(${corner.tag} - 3px)`,
		backgroundColor: color.hover,
		color: color.muted,
		fontSize: font.xxs,
		fontWeight: weight.semibold,
		letterSpacing: "0.04em",
	},
	more: { color: color.faint, fontSize: font.xs, fontVariantNumeric: "tabular-nums" },
	writer: {
		width: 5,
		height: 5,
		flexShrink: 0,
		borderRadius: corner.pill,
		backgroundColor: color.faint,
		opacity: 0.7,
	},
})

/**
 * A value as it reads in a cell: a choice's glyph and label, chips for a multi-select, a short
 * date, a number in the locale's format. `iconOnly` keeps only the glyph (a row's status ring).
 */
/** A choice as a colored pill, with its glyph when it has one. */
/**
 * Fits a line of chips to the room it has: chips that fit whole show, the rest fold into the "+N"
 * chip, whose tooltip and accessible name list them. It measures on mount, when the cell resizes and
 * when the chips change, so a chip is never cut mid-word at any width.
 *
 * Every line on the page fits in one pass a frame: show everything, read every width, then hide what
 * doesn't fit. Reading after each write would lay the page out once per chip, which a grid of tagged
 * rows turns into seconds.
 */
const waitingLines = new Set<HTMLElement>()
let fitFrame = 0

const fitLines = () => {
	fitFrame = 0
	const lines = [...waitingLines].filter((node) => node.isConnected)
	waitingLines.clear()
	const jobs = lines.flatMap((node) => {
		const more = node.querySelector<HTMLElement>(":scope > [data-chip-more]")
		return more === null
			? []
			: [
					{
						node,
						more,
						label: isHtmlElement(more.firstElementChild) ? more.firstElementChild : null,
						items: [...node.querySelectorAll<HTMLElement>(":scope > [data-chip]")],
					},
				]
	})
	// write: everything in and whole, and "+N" at its widest
	for (const { items, more, label } of jobs) {
		for (const item of items) {
			item.hidden = false
			squeeze(item, false)
		}
		more.hidden = false
		if (label !== null) {
			label.textContent = `+${items.length}`
		}
	}
	// read, once for every line; widths in layout pixels, whatever transform scales the page
	const measured = jobs.map((job) => {
		const { node, items, more } = job
		const style = getComputedStyle(node)
		const box = node.getBoundingClientRect()
		const scale = node.offsetWidth > 0 && box.width > 0 ? box.width / node.offsetWidth : 1
		const width = (element: Element) => element.getBoundingClientRect().width / scale
		return {
			...job,
			fits: node.scrollWidth <= node.clientWidth + 1,
			room:
				node.clientWidth -
				(Number.parseFloat(style.paddingInlineStart) || 0) -
				(Number.parseFloat(style.paddingInlineEnd) || 0),
			gap: Number.parseFloat(style.columnGap) || 0,
			widths: items.map(width),
			moreWidth: width(more),
		}
	})
	// write: hide what doesn't fit
	for (const { node, items, more, label, fits, room, gap, widths, moreWidth } of measured) {
		let shown = fits ? items.length : chipsThatFit({ room, gap, widths, moreWidth })
		// a grid's cell keeps its first chip, narrowed to an ellipsis; a list's row says "+N" alone
		// rather than cut one, since there a project and dates are waiting for the room
		if (shown === 0 && items[0] !== undefined && !node.hasAttribute("data-chips-whole")) {
			shown = 1
			squeeze(items[0], true)
		}
		items.forEach((item, index) => {
			item.hidden = index >= shown
		})
		more.hidden = shown === items.length
		if (shown === items.length) {
			more.removeAttribute("title")
			more.removeAttribute("aria-label")
			continue
		}
		if (label !== null) {
			label.textContent = `+${items.length - shown}`
		}
		const rest = items.slice(shown).map((item) => item.dataset["chip"] ?? "")
		more.title = rest.join(", ")
		more.setAttribute("aria-label", `and ${rest.length} more: ${rest.join(", ")}`)
	}
}

/** Lets a fitted chip narrow below its words' width, or keeps it whole. */
const squeeze = (item: HTMLElement, on: boolean) => {
	const chip = isHtmlElement(item.firstElementChild) ? item.firstElementChild : null
	for (const element of [item, chip]) {
		if (element === null) {
			continue
		}
		element.style.flexShrink = on ? "1" : ""
		element.style.minWidth = on ? "0" : ""
	}
	item.style.display = on ? "inline-flex" : ""
	if (chip !== null) {
		chip.style.maxWidth = on ? "100%" : ""
	}
}

const fitSoon = (node: HTMLElement) => {
	waitingLines.add(node)
	if (fitFrame === 0) {
		fitFrame = requestAnimationFrame(fitLines)
	}
}

/**
 * How a property with no value reads: as its column says, or else a ring for a person and nothing
 * for anything else. The cell draws by it, and a list leaves a cell that draws nothing out of a
 * phone's second line.
 */
export const emptyLook = (
	property: Pick<Property, "emptyAs" | "kind">,
): "blank" | "ring" | "dash" | "label" =>
	property.emptyAs ?? (property.kind === "person" ? "ring" : "blank")

export const FitChips = /* @__PURE__ */ Mount.makeStream(
	"Property.FitChips",
	{},
	(node: HTMLElement) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const schedule = () => fitSoon(node)
					schedule()
					const resize = new ResizeObserver(schedule)
					if (node.parentElement !== null) {
						resize.observe(node.parentElement)
					}
					// a folded line is as small as what it shows, so its cell never tells when there is room
					// again: the row it stands in does
					const row = node.closest("[role='row']")
					if (row !== null) {
						resize.observe(row)
					}
					// the chips themselves changing; the "+N" text is a grandchild, so writing it doesn't come back here
					const mutation = new MutationObserver(schedule)
					mutation.observe(node, { childList: true })
					return () => {
						waitingLines.delete(node)
						resize.disconnect()
						mutation.disconnect()
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

export const Pill = <M>(h: Html.H<M>, option: PropertyOption) =>
	h.span
		.attrs({
			title: option.chip?.note ?? option.label,
			"data-tone": option.tone,
			...sx(styles.pill),
		})
		.children(
			option.chip !== undefined
				? GlyphView(h, option.chip.glyph)
				: option.glyph !== undefined && option.glyph._tag !== "Swatch"
					? GlyphView(h, option.glyph)
					: option.tone !== undefined &&
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot, styles[option.tone]) }),
			h.span.attrs(sx(styles.chipText)).children(option.label),
		)

const isList = (value: Value | undefined): value is ReadonlyArray<string> => Array.isArray(value)

/** Whether a value is drawn as chips of its own, so nothing around it draws another edge. */
export const drawsChips = (property: Property, value: Value | undefined) =>
	property.kind === "multiSelect" ||
	(property.kind === "select" && optionOf(property, String(value))?.chip !== undefined)

/** The most labels a quiet cell names before "+N". */
const QUIET_LABELS = 2

/**
 * A value in a quiet cell (see `ValueView`'s `quiet`): labels as a dot and a name, a choice that has
 * a chip as its plain name. Anything else is drawn as it always is.
 */
const quietView = <M>(
	h: Html.H<M>,
	property: Property,
	value: Value | undefined,
	locale: string | undefined,
): View.Content<M, never> | undefined => {
	if (property.kind === "multiSelect" && Array.isArray(value)) {
		const names = (value as ReadonlyArray<string>).map((v) => ({
			v,
			option: optionOf(property, v),
			label: optionOf(property, v)?.label ?? v,
		}))
		const rest = names.slice(QUIET_LABELS)
		return h.span
			.attrs({ title: names.map((each) => each.label).join(", "), ...sx(styles.quiet) })
			.children(
				...names.slice(0, QUIET_LABELS).map((each) =>
					h.span
						.key(each.v)
						.attrs({ "data-chip": each.label, ...sx(styles.quietItem) })
						.children(
							each.option?.tone !== undefined &&
								h.span.attrs({
									"aria-hidden": "true",
									...sx(styles.dot, styles[each.option.tone]),
								}),
							h.span.attrs(sx(styles.chipText)).children(each.label),
						),
				),
				rest.length > 0 &&
					h.span
						.key(":more")
						.attrs({ title: rest.map((each) => each.label).join(", "), ...sx(styles.moreChip) })
						.children(`+${rest.length}`),
			)
	}
	if (property.kind === "select") {
		const option = optionOf(property, String(value))
		if (option?.chip !== undefined) {
			return h.span
				.attrs({ title: option.chip.note ?? option.label, ...sx(styles.quiet) })
				.children(h.span.attrs(sx(styles.chipText)).children(option.label))
		}
	}
	return undefined
}

export const ValueView = <M>(
	h: Html.H<M>,
	options: {
		/** the field the value belongs to, which decides how it's drawn */
		readonly property: Property
		/** the value to show; undefined shows it empty */
		readonly value: Value | undefined
		/** for dense rows: a choice with a glyph or a tone shows only the glyph or its colored dot, and fewer attachments show */
		readonly iconOnly?: boolean
		/** @deprecated Use `iconOnly`. */
		readonly compact?: boolean
		/** the locale numbers and dates are formatted in; the browser's by default */
		readonly locale?: string | undefined
		/** an empty value shows its words ("No assignee"), as a property panel does */
		readonly labelEmpty?: boolean
		/** chips with no room all fold into "+N": the first is not kept, cut to fit */
		readonly wholeChips?: boolean
		/**
		 * a calm cell for a dense list: labels a small dot and a muted name, no outline, two at most
		 * then "+N"; a choice with a chip of its own plain muted words; an empty value nothing at all
		 */
		readonly quiet?: boolean
	},
): View.Content<M, never> => {
	const { property, value } = options
	const compact = options.iconOnly ?? options.compact
	const locale = localeOf(h, options.locale)
	if (isComputedKind(property.kind) && property.error !== undefined) {
		return h.span
			.attrs({
				title: property.error,
				"aria-label": t(h, "property.errorError", { error: property.error }),
				...sx(styles.value, styles.failed),
			})
			.children(t(h, "property.error"))
	}
	if (property.kind === "rating") {
		const max = ratingMax(property)
		const n = typeof value === "number" ? Math.max(0, Math.min(max, Math.round(value))) : 0
		return h.span
			.attrs({
				role: "img",
				"aria-label": formatValue(property, value, locale) || t(h, "property.noRating"),
				...sx(styles.stars),
			})
			.children(
				...Array.from({ length: max }, (_, i) =>
					h.span
						.key(String(i))
						.attrs(sx(styles.star, i < n && styles.starOn))
						.children("★"),
				),
			)
	}
	if (options.quiet === true && !isEmpty(value)) {
		const quietly = quietView(h, property, value, locale)
		if (quietly !== undefined) {
			return quietly
		}
	}
	if (options.quiet === true && isEmpty(value) && property.kind !== "checkbox") {
		// nothing, not a dash or an empty ring: what is not there is not drawn
		return h.span.attrs(sx(styles.value))
	}
	if (isEmpty(value) && property.kind !== "checkbox") {
		const words = property.empty ?? `No ${property.label.toLowerCase()}`
		const look = options.labelEmpty === true ? "label" : emptyLook(property)
		switch (look) {
			case "label":
				return h.span.attrs(sx(styles.value, styles.empty)).children(words)
			case "dash":
				return h.span.attrs({ title: words, ...sx(styles.value, styles.empty) }).children("–")
			case "ring":
				return h.span.attrs({ title: words, ...sx(styles.value) }).children(NoOne(h, words))
			default:
				return h.span.attrs({ title: words, ...sx(styles.value) })
		}
	}
	switch (valueKind(property)) {
		case "select":
		case "person": {
			const option = optionOf(property, String(value))
			const label = option?.label ?? String(value)
			// a toned choice in a tight spot keeps its color and gives the room to the title
			if (
				option?.tone !== undefined &&
				compact === true &&
				(option.glyph === undefined || option.glyph._tag === "Swatch")
			) {
				return h.span.attrs({ title: label, ...sx(styles.value) }).children(
					h.span.attrs({
						role: "img",
						"aria-label": label,
						...sx(styles.dot, styles[option.tone]),
					}),
				)
			}
			if (option?.tone !== undefined || option?.chip !== undefined) {
				return Pill(h, option)
			}
			if (option?.glyph !== undefined && compact === true) {
				return h.span
					.attrs({ title: label, ...sx(styles.value) })
					.children(GlyphView(h, option.glyph))
			}
			return h.span
				.attrs(sx(styles.value))
				.children(
					option?.glyph !== undefined && GlyphView(h, option.glyph),
					h.span.attrs(sx(styles.label)).children(label),
				)
		}
		case "multiSelect":
			// one line of whole chips: the ones that fit, then "+N" with the rest in its tooltip
			return h.span
				.attrs({
					"data-chips-whole": options.wholeChips === true ? "" : undefined,
					...sx(styles.chips),
				})
				.onMount(FitChips())
				.children(
					...(isList(value) ? value : []).map((v) => {
						const option = optionOf(property, v)
						const label = option?.label ?? v
						const chip =
							option?.tone !== undefined
								? Pill(h, option)
								: compact === true && option?.glyph !== undefined
									? h.span.attrs({ title: option.label }).children(GlyphView(h, option.glyph))
									: h.span
											.attrs(sx(styles.chip, styles.chipWhole))
											.children(
												option?.glyph !== undefined && GlyphView(h, option.glyph),
												h.span.attrs(sx(styles.chipText)).children(label),
											)
						return h.span
							.key(v)
							.attrs({ "data-chip": label, ...sx(styles.fitItem) })
							.children(chip)
					}),
					h.span
						.key(":more")
						.attrs({ "data-chip-more": "", hidden: "", ...sx(styles.fitItem) })
						.children(h.span.attrs(sx(styles.chip, styles.chipWhole, styles.moreChip))),
				)
		case "checkbox":
			return h.span.attrs(sx(styles.value)).children(value === true ? "✓" : "")
		case "number": {
			const words = formatValue(property, value, locale)
			return property.format?.style === "percent" &&
				property.format.ring === true &&
				typeof value === "number"
				? h.span.attrs(sx(styles.value, styles.number, styles.meter)).children(
						GlyphView(h, {
							_tag: "Ring",
							color: value >= 1 ? signal.success : color.muted,
							progress: Math.max(0, Math.min(1, value)),
							label: words,
						}),
						words,
					)
				: h.span.attrs(sx(styles.value, styles.number, styles.words)).children(words)
		}
		case "url":
			return h.a
				.attrs({
					href: String(value),
					rel: "noopener noreferrer",
					target: "_blank",
					tabindex: "-1",
					title: String(value),
					...sx(styles.link),
				})
				.children(String(value).replace(/^https?:\/\//u, ""))
		case "email":
			return h.a
				.attrs({
					href: `mailto:${String(value)}`,
					tabindex: "-1",
					title: String(value),
					...sx(styles.link),
				})
				.children(String(value))
		case "phone":
			return h.a
				.attrs({
					href: `tel:${dialable(String(value))}`,
					tabindex: "-1",
					...sx(styles.link, styles.number),
				})
				.children(String(value))
		case "relation":
			return h.span
				.attrs(
					sx(
						styles.chips,
						listOf(value).some((id) => optionOf(property, id)?.href !== undefined) &&
							styles.chipsLinked,
					),
				)
				.children(
					...listOf(value).map((id) =>
						(optionOf(property, id)?.href === undefined ? h.span : h.a)
							.key(id)
							.attrs({
								title: optionOf(property, id)?.label ?? id,
								...(optionOf(property, id)?.href === undefined
									? {}
									: { href: optionOf(property, id)?.href, tabindex: "-1" }),
								...sx(styles.chip, styles.record),
							})
							.children(
								h.span.attrs({ "aria-hidden": "true", ...sx(styles.recordMark) }).children("↗"),
								h.span.attrs(sx(styles.label)).children(optionOf(property, id)?.label ?? id),
							),
					),
				)
		case "attachment": {
			const files = listOf(value)
			return h.span.attrs(sx(styles.chips)).children(
				...files.slice(0, compact === true ? 1 : 3).map((url) =>
					h.a
						.key(url)
						.attrs({
							href: url,
							rel: "noopener noreferrer",
							target: "_blank",
							tabindex: "-1",
							title: fileName(url),
							...sx(styles.chip, styles.file),
						})
						.children(
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.fileMark) })
								.children(fileExtension(url)),
							h.span.attrs(sx(styles.label)).children(fileName(url)),
						),
				),
				files.length > (compact === true ? 1 : 3) &&
					h.span.attrs(sx(styles.more)).children(`+${files.length - (compact === true ? 1 : 3)}`),
			)
		}
		default: {
			// a long value ends in an ellipsis inside its cell; the title holds the whole of it
			const words = formatValue(property, value, locale)
			return h.span
				.attrs({
					title: words,
					...sx(styles.value, styles.words, isComputedKind(property.kind) && styles.computed),
				})
				.children(words)
		}
	}
}

export { fileExtension }

/** The marks around a cell's value: who filled it, whether it's being filled, stale, or failed. */
export const CellMarks = <M>(h: Html.H<M>, state: CellState | undefined) =>
	state === undefined
		? null
		: [
				state.status === "generating" &&
					h.span.attrs({
						role: "img",
						"aria-label": t(h, "property.beingFilled"),
						...sx(shimmer, styles.shimmer),
					}),
				state.status === "outdated" &&
					h.span.attrs({
						role: "img",
						"aria-label": state.note ?? t(h, "property.inputsChanged"),
						title: state.note,
						...sx(styles.outdated),
					}),
				state.status === "error" &&
					h.span
						.attrs({ title: state.note, ...sx(styles.error) })
						.children(state.note ?? t(h, "property.failed")),
				state.setBy?.agent === false &&
					h.span.attrs({
						role: "img",
						"aria-label": t(h, "property.setByLabel", { label: state.setBy.label }),
						title: state.setBy.label,
						...sx(styles.writer),
					}),
				state.setBy?.agent === true &&
					h.span
						.attrs({
							role: "img",
							"aria-label": t(h, "property.filledByLabel", { label: state.setBy.label }),
							title: state.setBy.label,
							...sx(styles.agent),
						})
						.children("✦"),
			]

/** A small spinner, for an item that something is working on. */
export const BusyMark = <M>(h: Html.H<M>, label: string) =>
	h.span.attrs({ role: "img", "aria-label": label, title: label, ...sx(styles.spinner, spinning) })
