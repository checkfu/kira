import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema, Stream } from "effect"
import { sx } from "./Sx.ts"
import { Prose } from "./Prose.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"
import { citeHost, citeTouch } from "./cite.stylex.ts"
import { isNode } from "./Nodes.ts"

// K-CITE: links a claim or a number to where it came from: a page, a message, a file, a row, a web
// page. A chip is a real link when the source has a URL, a button when the app opens it itself
// (`onOpen`), and plain text when the source is no longer reachable. Its accessible name says what
// it points to, so a screen reader hears "Source 2: Q3 forecast (Drive)" rather than "2".
//
//   CiteChip(h, citation)                                    // a link
//   CiteChip(h, citation, { onOpen: (id) => Msg.OpenedSource({ id }) })
//   CitedProse(h, "Revenue grew 12% [1].", citations)       // `[n]` markers become chips
//   CiteList(h, { citations })                               // a numbered list of sources

export const Citation = Schema.Struct({
	id: Schema.String,
	/** what the chip shows: "1", or a short name */
	label: Schema.String,
	/** what it points to: "Q3 forecast.xlsx", "Ana's email of 3 May" */
	title: Schema.String,
	href: Schema.optional(Schema.String),
	/** page, message, email, file, row, web, comment, code, or the app's own word */
	kind: Schema.optional(Schema.String),
	/** where it lives: "Drive", "#support", "acme/api" */
	source: Schema.optional(Schema.String),
	/** a short quote of what was used, shown on hover */
	snippet: Schema.optional(Schema.String),
	/** the source can't be opened any more (deleted, or its connection removed) */
	unavailable: Schema.optional(Schema.Boolean),
})
export type Citation = typeof Citation.Type

const KIND_MARK = new Map([
	["page", "▤"],
	["message", "✉"],
	["email", "✉"],
	["file", "▧"],
	["row", "▦"],
	["web", "◍"],
	["comment", "❝"],
	["code", "‹›"],
	["issue", "◎"],
])

const shownHover = ":hover:not([data-dismissed])"
const shownFocus = ":focus-within:not([data-dismissed])"
const nearEnd = ":is([data-end])"

/**
 * Escape hides a chip's source card while the pointer or focus is still on it, as a hover card must
 * allow; it shows again once the pointer leaves and comes back, or focus moves away and returns.
 */
const DismissCard = Mount.makeStream("Cite.DismissCard", {}, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const keydown = (event: KeyboardEvent) => {
					if (
						event.key !== "Escape" ||
						event.defaultPrevented ||
						node.hasAttribute("data-dismissed")
					) {
						return
					}
					if (!node.matches(":hover, :focus-within")) {
						return
					}
					node.setAttribute("data-dismissed", "")
					event.preventDefault()
				}
				const reset = () => node.removeAttribute("data-dismissed")
				// a card that would run past the window, or past a container that clips it, lines up with
				// the chip's end instead (on a phone the card is a strip along the bottom of the screen)
				const place = () => {
					let edge = window.innerWidth
					for (let up = node.parentElement; up !== null; up = up.parentElement) {
						if (getComputedStyle(up).overflowX !== "visible") {
							edge = Math.min(edge, up.getBoundingClientRect().right)
						}
					}
					const room = edge - node.getBoundingClientRect().left
					node.toggleAttribute("data-end", window.innerWidth > 480 && room < 300 + 8)
				}
				const left = (event: FocusEvent) => {
					if (!(isNode(event.relatedTarget) && node.contains(event.relatedTarget))) {
						reset()
					}
				}
				document.addEventListener("keydown", keydown)
				node.addEventListener("pointerenter", place)
				node.addEventListener("focusin", place)
				node.addEventListener("pointerleave", reset)
				node.addEventListener("focusout", left)
				return () => {
					document.removeEventListener("keydown", keydown)
					node.removeEventListener("pointerenter", place)
					node.removeEventListener("focusin", place)
					node.removeEventListener("pointerleave", reset)
					node.removeEventListener("focusout", left)
				}
			}),
			(cleanup) => Effect.sync(cleanup),
		),
	),
)

const styles = stylex.create({
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		maxWidth: 240,
		height: 18,
		paddingInline: space.sm,
		marginInline: space.px,
		verticalAlign: "baseline",
		borderRadius: corner.pill,
		borderWidth: 0,
		backgroundColor: { default: color.selected, ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: 500,
		lineHeight: 1,
		textDecoration: "none",
		whiteSpace: "nowrap",
		cursor: "pointer",
		transitionProperty: "background-color, color",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: 1,
		position: "relative",
		// a fingertip needs more than an 18px chip: the hit area grows, the chip doesn't
		"::before": {
			content: "''",
			position: "absolute",
			inset: citeTouch.hitInset,
		},
	},
	number: { minWidth: 18, justifyContent: "center", paddingInline: space.xxs },
	// the chip and its source card
	frame: {
		position: "relative",
		display: "inline-block",
		verticalAlign: "baseline",
		textIndent: 0,
	},
	// above its chip; on a phone, where a card beside a chip runs off the screen, a strip along the
	// bottom of the screen
	card: {
		position: { default: "absolute", "@media (max-width: 480px)": "fixed" },
		zIndex: 20,
		bottom: { default: "calc(100% + 6px)", "@media (max-width: 480px)": space.sm },
		insetInlineStart: {
			default: 0,
			[stylex.when.ancestor(nearEnd, citeHost)]: "auto",
			"@media (max-width: 480px)": space.sm,
		},
		insetInlineEnd: {
			default: "auto",
			[stylex.when.ancestor(nearEnd, citeHost)]: 0,
			"@media (max-width: 480px)": space.sm,
		},
		boxSizing: "border-box",
		width: { default: "max-content", "@media (max-width: 480px)": "auto" },
		maxWidth: { default: "min(300px, calc(100vw - 16px))", "@media (max-width: 480px)": "none" },
		paddingBlock: space.md,
		paddingInline: space.lg,
		borderRadius: corner.control,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		boxShadow: elevation.modal,
		color: color.fg,
		fontSize: font.sm,
		fontWeight: 400,
		lineHeight: 1.45,
		whiteSpace: "normal",
		textAlign: "start",
		pointerEvents: "none",
		// shown while its chip is hovered or focused, unless Escape dismissed it (`DismissCard`)
		// hidden, it takes no room, so a card near the edge never makes its container scroll sideways
		display: {
			default: "none",
			[stylex.when.ancestor(shownHover, citeHost)]: "block",
			[stylex.when.ancestor(shownFocus, citeHost)]: "block",
		},
		opacity: {
			default: 0,
			[stylex.when.ancestor(shownHover, citeHost)]: { default: 1, "@starting-style": 0 },
			[stylex.when.ancestor(shownFocus, citeHost)]: { default: 1, "@starting-style": 0 },
		},
		translate: {
			default: "0 2px",
			[stylex.when.ancestor(shownHover, citeHost)]: { default: "0 0", "@starting-style": "0 2px" },
			[stylex.when.ancestor(shownFocus, citeHost)]: { default: "0 0", "@starting-style": "0 2px" },
		},
		transitionProperty: "opacity, translate, display",
		transitionBehavior: "allow-discrete",
		transitionDuration: motion.fast,
		transitionDelay: { default: "0s", [stylex.when.ancestor(":hover", citeHost)]: "120ms" },
	},
	cardTitle: { display: "block", fontWeight: 600, overflowWrap: "anywhere" },
	cardSource: { display: "block", marginTop: space.xxs, color: color.muted, fontSize: font.xs },
	cardSnippet: {
		display: "block",
		marginTop: space.sm,
		paddingInlineStart: space.md,
		borderInlineStartWidth: 2,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.lineStrong,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	unavailable: {
		cursor: "default",
		color: color.faint,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.lineStrong,
		backgroundColor: { default: "transparent", ":hover": "transparent" },
		textDecoration: "line-through",
	},
	// a normal line height: the chip's tighter one would cut the tail of a g or a y
	text: { overflow: "hidden", textOverflow: "ellipsis", lineHeight: "normal" },
	kind: { color: color.faint },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		paddingInlineStart: 0,
		listStyle: "none",
	},
	item: {
		display: "flex",
		alignItems: "baseline",
		gap: space.sm,
		fontSize: font.sm,
		color: color.muted,
		minWidth: 0,
	},
	itemTitle: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.fg,
		minWidth: 0,
	},
	itemSource: { flexShrink: 0, color: color.faint },
})

/** What a screen reader hears for a citation. */
export const citationName = (c: Citation) =>
	`Source ${c.label}: ${c.title}${c.source === undefined ? "" : ` (${c.source})`}${c.unavailable === true ? ", no longer available" : ""}`

export interface CiteOptions<M> {
	/** the app opens the source itself (a side panel, a row); otherwise the chip follows `href` */
	readonly onOpen?: (id: string) => M
	/** "number" for an inline marker ("1"), "chip" for the label with the source's kind */
	readonly variant?: "number" | "chip"
}

/** One citation chip. */
export const CiteChip = <M>(h: Html.H<M>, citation: Citation, options: CiteOptions<M> = {}) => {
	const variant = options.variant ?? (/^\d+$/u.test(citation.label) ? "number" : "chip")
	const style = sx(
		styles.chip,
		variant === "number" && styles.number,
		citation.unavailable === true && styles.unavailable,
	)
	const content = [
		variant === "chip" &&
			citation.kind !== undefined &&
			h.span
				.attrs({ "aria-hidden": "true", ...sx(styles.kind) })
				.children(KIND_MARK.get(citation.kind) ?? "•"),
		h.span.attrs(sx(styles.text)).children(citation.label),
	]
	// the snippet is the chip's description; the card shows it to sighted people on hover and focus
	const common = { "aria-label": citationName(citation), "aria-description": citation.snippet }
	const chip = (() => {
		if (citation.unavailable === true) {
			// a marker that does nothing on its own: read as one named image, not as its bare label
			return h.span.attrs({ role: "img", tabindex: "0", ...common, ...style }).children(...content)
		}
		if (options.onOpen !== undefined) {
			return h.button
				.attrs({ type: "button", ...common, ...style })
				.on("click", options.onOpen(citation.id))
				.children(...content)
		}
		if (citation.href !== undefined) {
			return h.a.attrs({ href: citation.href, ...common, ...style }).children(...content)
		}
		return h.span.attrs({ role: "img", tabindex: "0", ...common, ...style }).children(...content)
	})()
	return h.span
		.attrs(sx(styles.frame, citeHost))
		.onMount(DismissCard({}).pipe(Mount.map(() => Component.noop)))
		.children(
			chip,
			h.span
				.attrs({ "aria-hidden": "true", ...sx(styles.card) })
				.children(
					h.span.attrs(sx(styles.cardTitle)).children(citation.title),
					(citation.source !== undefined || citation.unavailable === true) &&
						h.span
							.attrs(sx(styles.cardSource))
							.children(
								citation.unavailable === true
									? `${citation.source === undefined ? "" : `${citation.source} · `}No longer available`
									: citation.source!,
							),
					citation.snippet !== undefined &&
						h.span.attrs(sx(styles.cardSnippet)).children(`“${citation.snippet}”`),
				),
		)
}

/** The sources of an answer or a summary, as a numbered list. */
export const CiteList = <M>(
	h: Html.H<M>,
	options: {
		/** the sources, numbered in the order they come */
		readonly citations: ReadonlyArray<Citation>
		/** the list's accessible name; "Sources" by default */
		readonly label?: string
		/** the message to send when a source is opened; without it, sources with a link open it */
		readonly onOpen?: (id: string) => M
	},
) =>
	h.ol.attrs({ "aria-label": options.label ?? "Sources", ...sx(styles.list) }).children(
		...options.citations.map((c) =>
			h.li
				.key(c.id)
				.attrs(sx(styles.item))
				.children(
					CiteChip(h, c, options.onOpen === undefined ? {} : { onOpen: options.onOpen }),
					h.span.attrs(sx(styles.itemTitle)).children(c.title),
					c.source !== undefined && h.span.attrs(sx(styles.itemSource)).children(c.source),
				),
		),
	)

const MARKER = /\[(\d+)\]/gu

/** Splits text on `[n]` markers, where n is a citation's label. */
export const splitCitations = (
	text: string,
	citations: ReadonlyArray<Citation>,
): ReadonlyArray<string | Citation> => {
	const parts: Array<string | Citation> = []
	let last = 0
	for (const match of text.matchAll(MARKER)) {
		const citation = citations.find((c) => c.label === match[1])
		if (citation === undefined) {
			continue
		}
		if (match.index > last) {
			parts.push(text.slice(last, match.index))
		}
		parts.push(citation)
		last = match.index + match[0].length
	}
	if (last < text.length) {
		parts.push(text.slice(last))
	}
	return parts
}

/**
 * Markdown from an agent, rendered by Prose (its elements and styles), with each `[n]` marker that names a
 * citation's label turned into its chip. Markers that name no citation stay as text.
 */
export const CitedProse = <M>(
	h: Html.H<M>,
	text: string,
	citations: ReadonlyArray<Citation>,
	options: CiteOptions<M> = {},
) => {
	const withChips = (value: string) => {
		const parts = splitCitations(value, citations)
		return parts.length === 1 && typeof parts[0] === "string"
			? value
			: h.span.children(...parts.map((p) => (typeof p === "string" ? p : CiteChip(h, p, options))))
	}
	return Prose(h, text, { views: { Text: (_h, node) => withChips(node.value) } })
}

const sourceStyles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	item: {
		display: "grid",
		gridTemplateColumns: "20px minmax(0, 1fr)",
		columnGap: space.md,
		rowGap: space.xxs,
		paddingBlock: space.md,
		paddingInline: space.md,
		borderRadius: corner.control,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover)": { default: "transparent", ":hover": color.hover },
		},
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	gone: { opacity: 0.6 },
	number: {
		gridRowStart: "1",
		gridRowEnd: "span 3",
		alignSelf: "start",
		paddingTop: 1,
		color: color.faint,
		fontSize: font.xs,
		fontWeight: 600,
		fontVariantNumeric: "tabular-nums",
		textAlign: "end",
	},
	host: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		color: color.muted,
		fontSize: font.xs,
	},
	mark: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 16,
		height: 16,
		borderRadius: corner.pill,
		backgroundColor: color.selected,
		fontSize: 9,
		fontWeight: 700,
		textTransform: "uppercase",
	},
	hostName: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	title: {
		fontSize: font.sm,
		fontWeight: 600,
		lineHeight: 1.4,
		display: "-webkit-box",
		WebkitLineClamp: 2,
		WebkitBoxOrient: "vertical",
		overflow: "hidden",
	},
	snippet: {
		margin: 0,
		color: color.muted,
		fontSize: font.sm,
		lineHeight: 1.5,
		display: "-webkit-box",
		WebkitLineClamp: 3,
		WebkitBoxOrient: "vertical",
		overflow: "hidden",
	},
})

/** Where a source lives, for its line: its `source`, or its link's host ("docs.example.dev"). */
export const sourceHost = (c: Citation) =>
	c.source ?? /^https?:\/\/(?:www\.)?([^/?#]+)/iu.exec(c.href ?? "")?.[1]

/**
 * An answer's sources in full, for a panel beside it: each one's number, where it lives, its title
 * and the passage used. A source with a link opens it in a new tab.
 */
export const SourceList = <M>(
	h: Html.H<M>,
	options: {
		readonly citations: ReadonlyArray<Citation>
		/** the list's accessible name; "Sources" by default */
		readonly label?: string
	},
) =>
	h.ol.attrs({ "aria-label": options.label ?? "Sources", ...sx(sourceStyles.list) }).children(
		...options.citations.map((c) => {
			const host = sourceHost(c)
			const inner = [
				h.span.attrs({ "aria-hidden": "true", ...sx(sourceStyles.number) }).children(c.label),
				h.span
					.attrs(sx(sourceStyles.host))
					.children(
						h.span
							.attrs({ "aria-hidden": "true", ...sx(sourceStyles.mark) })
							.children((host ?? c.title).slice(0, 1)),
						h.span
							.attrs(sx(sourceStyles.hostName))
							.children(
								c.unavailable === true ? `${host ?? ""} · No longer available` : (host ?? ""),
							),
					),
				h.span.attrs(sx(sourceStyles.title)).children(c.title),
				c.snippet !== undefined && h.p.attrs(sx(sourceStyles.snippet)).children(c.snippet),
			]
			return h.li.key(c.id).children(
				c.href === undefined || c.unavailable === true
					? h.div
							.attrs(sx(sourceStyles.item, c.unavailable === true && sourceStyles.gone))
							.children(...inner)
					: h.a
							.attrs({
								href: c.href,
								target: "_blank",
								rel: "noopener noreferrer",
								...sx(sourceStyles.item),
							})
							.children(...inner),
			)
		}),
	)
