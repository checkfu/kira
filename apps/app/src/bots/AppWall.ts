import { lookingOf, lookingSource } from "../Looking.ts"
import { canConnect, HOW_WORDS, whyNot } from "@kira/board/Catalog"
import type { CatalogRow } from "@kira/board/Catalog"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CatalogOf } from "./ConnectApp.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// The wall of apps the agent service knows: a search box with a link for a server by its address, a
// few chips for the common kinds, the apps most teams use first, then the rest, each a tile of one
// size with its logo and name. Whoever shows it says what a
// chosen tile opens: an app's form, or the form for a server by its address.

const WallMessage = UiSchema.TaggedEnum({
	PickedApp: { id: Schema.String },
	ClickedCustom: {},
	TypedSearch: { value: Schema.String },
	SubmittedSearch: {},
	ClickedNext: { page: Schema.String },
	ClickedPrevious: {},
	PickedCategory: { value: Schema.String },
})

const WallEvents = UiSchema.TaggedEnum({
	PickedApp: { id: Schema.String },
	/** the tile for a server by its address */
	ClickedCustom: {},
})

const styles = stylex.create({
	top: { display: "flex", alignItems: "center", gap: space.sm },
	search: { flexGrow: 1 },
	custom: {
		flexShrink: 0,
		fontSize: font.sm,
		color: color.muted,
		cursor: "pointer",
		backgroundColor: { default: "transparent", ":hover": color.raised },
		borderWidth: 0,
		borderRadius: 6,
		paddingBlock: 4,
		paddingInline: 8,
	},
	section: {
		margin: 0,
		marginBlockStart: space.xl,
		marginBlockEnd: space.md,
		fontSize: font.sm,
		fontWeight: 500,
		color: color.muted,
	},
	wall: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
		gap: space.md,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	tile: {
		display: "flex",
		alignItems: "center",
		gap: space.lg,
		boxSizing: "border-box",
		width: "100%",
		height: 52,
		paddingInline: space.lg,
		textAlign: "start",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":hover": color.muted },
		borderRadius: 8,
		backgroundColor: "transparent",
		color: color.fg,
		cursor: "pointer",
	},
	tileOff: { cursor: "default", color: color.muted, opacity: 0.55 },
	tileWords: { display: "flex", flexDirection: "column", minWidth: 0 },
	tileWhy: {
		fontSize: font.xs,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	tileName: {
		fontSize: font.base,
		fontWeight: 500,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		minWidth: 0,
	},
	chips: { display: "flex", flexWrap: "wrap", gap: 6, marginBlock: space.lg },
	// a logo's plate: clear on a light theme, pale on a dark one, so a logo drawn in dark ink shows
	plate: {
		display: "inline-flex",
		flexShrink: 0,
		padding: 2,
		borderRadius: 8,
		backgroundColor: "light-dark(transparent, rgb(255 255 255 / 0.92))",
	},
	chip: {
		fontSize: font.sm,
		paddingBlock: 2,
		paddingInline: 8,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: "transparent",
		color: color.muted,
		cursor: "pointer",
	},
	chipOn: { borderColor: color.accent, color: color.fg },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

/** The kinds worth a chip, in the order shown; the wall offers those its apps have. */
const KINDS: ReadonlyArray<string> = [
	"communications",
	"project-management",
	"code-hosting",
	"files",
	"crm",
	"payments",
	"analytics",
	"design",
]

/** A kind in a person's words: "project-management" is "Project management". */
export const kindWords = (kind: string): string => {
	if (kind === "crm") {
		return "CRM"
	}
	const spaced = kind.replaceAll("-", " ")
	return `${spaced.slice(0, 1).toUpperCase()}${spaced.slice(1)}`
}

export const hostOf = (server: string): string | undefined => {
	try {
		return new URL(server).hostname
	} catch {
		return undefined
	}
}

/** An app's face: its logo, fetched by this server from the app's own site, or its initials. */
export const logo = <M>(
	h: Html.H<M>,
	id: string,
	name: string,
	host: string | undefined,
	size = 28,
) => {
	const face = Avatar(
		h,
		{ id, name, app: true, ...(host === undefined ? {} : { image: `/api/logo/${host}` }) },
		size,
	)
	// an app's own logo may be dark ink on nothing, which is lost on a dark theme: it sits on a pale plate there
	return host === undefined ? face : h.span.attrs(sx(styles.plate)).children(face)
}

export const AppWall = Html.component({
	name: "AppWall",
	reads: { looking: lookingSource },
	model: Schema.Struct({
		typed: Schema.String,
		query: Schema.String,
		category: Schema.String,
		/** the pages gone through, the last being the one shown; null is the first */
		pages: Schema.Array(Schema.NullOr(Schema.String)),
	}),
	message: WallMessage,
	events: WallEvents,
	queries: {
		wall: {
			query: CatalogOf,
			args: ({ model }) => ({
				query: model.query,
				page: model.pages.at(-1) ?? null,
				kind: model.category,
			}),
		},
	},
}).make({
	init: () => ({ typed: "", query: "", category: "", pages: [null] }),
	update: ($, message) =>
		WallMessage.match(message, {
			PickedApp: ({ id }) => $.emit(WallEvents.PickedApp({ id })),
			ClickedCustom: () => $.emit(WallEvents.ClickedCustom()),
			TypedSearch: ({ value }) => $.evolve({ typed: value }),
			SubmittedSearch: () => $.evolve({ query: $.model.typed.trim(), pages: [null] }),
			ClickedNext: ({ page }) => $.evolve({ pages: [...$.model.pages, page] }),
			ClickedPrevious: () =>
				$.evolve({ pages: $.model.pages.length > 1 ? $.model.pages.slice(0, -1) : $.model.pages }),
			PickedCategory: ({ value }) => $.evolve({ category: value }),
		}),
	view: (h, model) => {
		const wall = Option.getOrUndefined(stillOpen(h.queries.wall))
		const listed = wall !== undefined && wall._tag === "Listed" ? wall : undefined
		const kept = (rows: ReadonlyArray<CatalogRow>) =>
			model.category === "" ? rows : rows.filter((row) => row.categories.includes(model.category))
		// the apps most teams use lead the first page of the plain list; a search or a kind shows what it finds
		const leads = model.query === "" && model.category === "" && model.pages.length === 1
		const popular = listed === undefined || !leads ? [] : listed.popular
		const rows = listed === undefined ? [] : kept(listed.rows)
		// every kind is offered: the server lists all the apps of one, so a kind is not left out because
		// the page of apps shown happens to hold none of it
		const kinds = listed === undefined ? [] : KINDS
		/** One app's tile of the wall: its logo and its name, all on one line. */
		const tileOf = (app: CatalogRow) => {
			const off = app.how !== null && !canConnect(app.how)
			const inside = [
				logo(h, app.id, app.name, app.domain ?? undefined, 28),
				h.span
					.attrs(sx(styles.tileWords))
					.children(
						h.span.attrs(sx(styles.tileName)).children(app.name),
						off && h.span.attrs(sx(styles.tileWhy)).children(whyNot(app.how) ?? ""),
					),
			]
			return h.li.key(app.id).children(
				off || lookingOf(h)
					? h.div
							.attrs({
								title: app.how === null ? undefined : (whyNot(app.how) ?? undefined),
								...sx(styles.tile, off && styles.tileOff),
							})
							.children(inside)
					: h.button
							.attrs({
								type: "button",
								"aria-label": `${app.name}${app.how === null ? "" : `, ${HOW_WORDS[app.how]}`}`,
								"aria-haspopup": "dialog",
								...sx(styles.tile),
							})
							.on("click", WallMessage.PickedApp({ id: app.id }))
							.children(inside),
			)
		}
		const gridOf = (label: string, apps: ReadonlyArray<CatalogRow>) =>
			h.ul.attrs({ "aria-label": label, ...sx(styles.wall) }).children(apps.map(tileOf))

		/** A kind's chip, lit while it is the one the wall is narrowed to. */
		const chip = (on: boolean) => sx(styles.chip, on && styles.chipOn)

		return h.div.attrs({}).children(
			h.div.attrs(sx(styles.top)).children(
				h.form
					.attrs({ "aria-label": "Find an app", role: "search", ...sx(styles.search) })
					.on("submit", WallMessage.SubmittedSearch())
					.children(
						Input(h, { size: "sm" })
							.attrs({
								"aria-label": "Search apps",
								type: "search",
								placeholder: "Search apps",
							})
							.value(model.typed)
							.on("input", ({ value }) => WallMessage.TypedSearch({ value })),
					),
				!lookingOf(h) &&
					h.button
						.attrs({
							type: "button",
							"aria-label": "Add a server by its address",
							"aria-haspopup": "dialog",
							...sx(styles.custom),
						})
						.on("click", WallMessage.ClickedCustom())
						.children("Add a server by address"),
			),
			kinds.length > 0 &&
				h.div.attrs({ role: "group", "aria-label": "Kinds", ...sx(styles.chips) }).children(
					h.button
						.key(":all")
						.attrs({
							type: "button",
							"aria-pressed": model.category === "" ? "true" : "false",
							...chip(model.category === ""),
						})
						.on("click", WallMessage.PickedCategory({ value: "" }))
						.children("All"),
					kinds.map((one) =>
						h.button
							.key(one)
							.attrs({
								type: "button",
								"aria-pressed": model.category === one ? "true" : "false",
								...chip(model.category === one),
							})
							.on("click", WallMessage.PickedCategory({ value: one }))
							.children(kindWords(one)),
					),
				),
			popular.length > 0 && h.p.attrs(sx(styles.section)).children("Popular"),
			popular.length > 0 && gridOf("Popular apps", popular),
			popular.length > 0 && rows.length > 0 && h.p.attrs(sx(styles.section)).children("All apps"),
			rows.length > 0 && gridOf("Apps", rows),
			wall === undefined
				? AsyncResult.isFailure(h.queries.wall)
					? h.p.attrs(sx(styles.note)).children("The list couldn't be read just now; try again.")
					: SkeletonList(h, { label: "Reading the apps", shape: "rows" })
				: wall._tag === "Unavailable"
					? h.p
							.attrs(sx(styles.note))
							.children(
								"The agent service has no list of apps, so connect a server by its address.",
							)
					: rows.length === 0 && popular.length === 0
						? h.p.attrs(sx(styles.note)).children("No app matches that.")
						: h.div.attrs({ hidden: "" }),
			listed !== undefined &&
				(model.pages.length > 1 || listed.next !== null) &&
				h.div.attrs(sx(styles.chips)).children(
					model.pages.length > 1 &&
						h.button
							.key(":prev")
							.attrs({ type: "button", ...sx(styles.chip) })
							.on("click", WallMessage.ClickedPrevious())
							.children("Previous"),
					listed.next !== null &&
						h.button
							.key(":next")
							.attrs({ type: "button", ...sx(styles.chip) })
							.on("click", WallMessage.ClickedNext({ page: listed.next }))
							.children("Next"),
				),
		)
	},
})
