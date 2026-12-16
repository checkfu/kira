import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema, Stream } from "effect"
import type { Actor } from "./domain/Actor.ts"
import { Avatar } from "./Glyph.ts"
import { Kbd } from "./Kbd.ts"
import { iconPaths } from "./icons/paths.ts"
import { sx } from "./Sx.ts"
import { color, corner, elevation, font, space } from "./tokens.stylex.ts"
import { isTag } from "./Nodes.ts"

// What "@" and "#" offer, drawn one way wherever words are typed: a message, a description, a page.
// Each row is a figure (a person's face, or the mark of a kind of thing), its name, and a few dim
// words; rows of one group stand together under its name. Whoever owns the field hears its keys.

/** The marks a thing that is not a person is drawn with. */
export const NameIcon = /* @__PURE__ */ Schema.Literals(["issues", "cube", "doc", "folder"])
export type NameIcon = typeof NameIcon.Type

/** One thing offered: who or what it is, and the words that take the place of what was typed. */
export const NameOffered = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** the heading it stands under: "People", "Bots" */
	group: Schema.String,
	label: Schema.String,
	/** a few dim words after its name: an address, "Archived" */
	detail: Schema.optional(Schema.String),
	figure: Schema.Union([
		Schema.TaggedStruct("Face", { agent: Schema.Boolean }),
		Schema.TaggedStruct("Icon", { name: NameIcon }),
	]),
	text: Schema.String,
})
export type NameOffered = typeof NameOffered.Type

/** A person or a bot, as "@" offers them. */
export const personOffered = (actor: Actor): NameOffered => {
	// "@channel" and "@here" call everyone: they are not a person, nor a bot
	if (actor.kind === "system") {
		return {
			id: actor.id,
			group: "Everyone",
			label: actor.name,
			detail: actor.id === "here" ? "Tells those talking here today" : "Tells every member",
			figure: { _tag: "Face", agent: false },
			text: `@${actor.name}`,
		}
	}
	return {
		id: actor.id,
		// a bot stands under its own heading: it is not a person
		group: actor.kind === "person" ? "People" : "Bots",
		label: actor.name,
		...(actor.kind === "person" ? {} : { detail: "Bot" }),
		figure: { _tag: "Face", agent: actor.kind !== "person" },
		text: `@${actor.name}`,
	}
}

const styles = stylex.create({
	menu: {
		position: "fixed",
		inset: "auto",
		boxSizing: "border-box",
		width: "min(20rem, calc(100vw - 32px))",
		margin: 0,
		padding: space.xs,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.modal,
	},
	// the rows scroll, and the keys under them stay
	rows: { maxHeight: "min(320px, 40dvh)", overflowY: "auto", overscrollBehavior: "contain" },
	foot: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		marginBlockStart: space.xs,
		paddingInline: space.sm,
		paddingBlock: space.xs,
		borderTopWidth: 1,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		color: color.faint,
		fontSize: font.xs,
	},
	hint: { display: "inline-flex", alignItems: "center", gap: space.xs },
	group: {
		paddingInline: space.sm,
		paddingBlock: space.xs,
		color: color.faint,
		fontSize: font.xs,
		fontWeight: 500,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minHeight: 34,
		paddingInline: space.sm,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		fontSize: font.sm,
		cursor: "pointer",
		userSelect: "none",
	},
	rowActive: { backgroundColor: { default: color.selected, ":hover": color.selected } },
	figure: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 22,
		height: 22,
		color: color.muted,
	},
	icon: {
		width: 16,
		height: 16,
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.65,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	label: {
		flexGrow: 1,
		minWidth: 0,
		fontWeight: 500,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	detail: {
		flexShrink: 0,
		maxWidth: "50%",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.faint,
		fontSize: font.xs,
	},
})

/** What a row holds: its figure, its name and its dim words. */
export const nameRow = <M>(
	h: Html.H<M>,
	offered: Pick<NameOffered, "id" | "label" | "detail" | "figure">,
) =>
	[
		offered.figure._tag === "Face"
			? // its name is beside it: the face is not read out as well
				h.span
					.attrs({ "aria-hidden": "true", ...sx(styles.figure) })
					.children(
						Avatar(h, { id: offered.id, name: offered.label, agent: offered.figure.agent }, 22),
					)
			: h.span
					.attrs({ "aria-hidden": "true", ...sx(styles.figure) })
					.children(
						h.svg
							.attrs({ viewBox: "0 0 24 24", ...sx(styles.icon) })
							.children(h.path.attr("d", iconPaths[offered.figure.name])),
					),
		h.span.attrs({ title: offered.label, ...sx(styles.label) }).children(offered.label),
		offered.detail !== undefined && h.span.attrs(sx(styles.detail)).children(offered.detail),
	] as const

/** A listbox's lit row is in sight: the list scrolls to it as the keys move past its edge. */
export const LitInSight = /* @__PURE__ */ Mount.make(
	"MentionMenu.LitInSight",
	{ args: { active: Schema.Number } },
	(node: HTMLElement, _args, changes) =>
		Stream.runForEach(changes, () =>
			Effect.sync(() =>
				queueMicrotask(() => {
					// a page drawn where nothing scrolls (a test's) has no such method
					node.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest" })
				}),
			),
		).pipe(Effect.as(Component.noop)),
)

/** The rows, each group's under its name: a listbox's options. */
export const nameRows = <M>(
	h: Html.H<M>,
	options: {
		/** the listbox's id: a row's is this and its place in the list */
		readonly id: string
		readonly items: ReadonlyArray<NameOffered>
		readonly active: number
		readonly pick: (index: number) => M
	},
) =>
	options.items.flatMap((offered, at) => {
		const row = h.div
			.key(`${offered.group}:${offered.id}`)
			.attrs({
				id: `${options.id}-${at}`,
				role: "option",
				"aria-selected": at === options.active ? "true" : "false",
				...sx(styles.row, at === options.active && styles.rowActive),
			})
			// the field keeps the caret: pressing a name does not take it away
			.on("mousedown", options.pick(at), { preventDefault: true })
			.children(...nameRow(h, offered))
		return offered.group === options.items[at - 1]?.group
			? [row]
			: [
					h.div
						.key(`group:${offered.group}`)
						.attrs({ role: "presentation", ...sx(styles.group) })
						.children(offered.group),
					row,
				]
	})

/** The keys that answer the list, said under its rows. */
export const nameKeys = <M>(h: Html.H<M>) =>
	h.div
		.attrs({ "aria-hidden": "true", ...sx(styles.foot) })
		.children(
			h.span
				.attrs(sx(styles.hint))
				.children(Kbd(h, ["up"], { size: "sm" }), Kbd(h, ["down"], { size: "sm" }), "to choose"),
			h.span.attrs(sx(styles.hint)).children(Kbd(h, "enter", { size: "sm" }), "to pick"),
			h.span.attrs(sx(styles.hint)).children(Kbd(h, "esc", { size: "sm" }), "to dismiss"),
		)

/** Where a letter of a field stands on the screen: the field's words laid out again, unseen, up to it. */
const letterAt = (field: HTMLTextAreaElement, index: number) => {
	const page = field.ownerDocument
	const looks = getComputedStyle(field)
	const copy = page.createElement("div")
	for (const name of [
		"box-sizing",
		"width",
		"padding",
		"border-width",
		"border-style",
		"font",
		"letter-spacing",
		"line-height",
		"text-align",
		"text-indent",
		"text-transform",
		"direction",
		"tab-size",
	]) {
		copy.style.setProperty(name, looks.getPropertyValue(name))
	}
	copy.style.position = "fixed"
	copy.style.visibility = "hidden"
	copy.style.whiteSpace = "pre-wrap"
	copy.style.overflowWrap = "break-word"
	copy.style.top = "0"
	copy.style.left = "0"
	copy.append(field.value.slice(0, index))
	const letter = page.createElement("span")
	letter.append(field.value.slice(index, index + 1) || ".")
	copy.append(letter)
	field.after(copy)
	const from = copy.getBoundingClientRect()
	const at = letter.getBoundingClientRect()
	copy.remove()
	const here = field.getBoundingClientRect()
	return {
		left: here.left + at.left - from.left,
		top: here.top + at.top - from.top - field.scrollTop,
		bottom: here.top + at.bottom - from.top - field.scrollTop,
	}
}

/** The menu stands under the mark that opened it, or over it where there is no room under, and follows the page. */
const UnderMark = /* @__PURE__ */ Mount.makeStream(
	"MentionMenu.UnderMark",
	{ args: { field: Schema.String, from: Schema.Number } },
	(menu: HTMLElement, args) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const field = document.getElementById(args.field)
					if (!isTag(field, "textarea")) {
						return () => {}
					}
					const place = () => {
						const at = letterAt(field, args.from)
						const size = menu.getBoundingClientRect()
						const under = at.bottom + 6
						// what is seen of the page: less than the window while a phone's keyboard is up
						const seen = window.visualViewport
						const floor = seen === null ? window.innerHeight : seen.offsetTop + seen.height
						const fits = under + size.height <= floor - 8
						menu.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - size.width - 8))}px`
						menu.style.top = `${fits ? under : Math.max(8, at.top - 6 - size.height)}px`
					}
					place()
					// its rows come and go as more is typed
					const sized = new ResizeObserver(place)
					sized.observe(menu)
					sized.observe(field)
					window.addEventListener("scroll", place, { capture: true, passive: true })
					window.addEventListener("resize", place)
					return () => {
						sized.disconnect()
						window.removeEventListener("scroll", place, { capture: true })
						window.removeEventListener("resize", place)
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

/** The menu under a text field, where the mark was typed. Draw it only while something is offered. */
export const MentionMenu = <M>(
	h: Html.H<M>,
	options: {
		/** the listbox's id, which the field's `aria-controls` names */
		readonly id: string
		/** the textarea's id */
		readonly field: string
		/** where in its words the "@" or "#" stands */
		readonly from: number
		readonly items: ReadonlyArray<NameOffered>
		readonly active: number
		readonly pick: (index: number) => M
	},
) =>
	h.div
		.key(`names:${options.from}`)
		.attrs(sx(styles.menu))
		.popover("manual", true)
		.onMount(UnderMark({ field: options.field, from: options.from }))
		.children(
			h.div
				.attrs({ id: options.id, role: "listbox", "aria-label": MENTION_LIST, ...sx(styles.rows) })
				.onMount(LitInSight({ active: options.active }))
				.children(...nameRows(h, options)),
			nameKeys(h),
		)

/** What the list is called, wherever it is drawn. */
export const MENTION_LIST = "Mention"

/** What a field with a menu open under it says of it. */
export const namingField = (id: string, count: number, active: number) => ({
	"aria-autocomplete": "list" as const,
	"aria-controls": count > 0 ? id : undefined,
	"aria-activedescendant": count > 0 ? `${id}-${active}` : undefined,
})
