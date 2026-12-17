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

// The wall of apps the agent service knows: a search box, a chip a kind, and square tiles that
// wrap, the first of them a tile for a server by its address. Whoever shows it says what a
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
	wall: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	tile: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		gap: 6,
		padding: space.sm,
		textAlign: "center",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: { default: "transparent", ":hover": color.raised },
		color: color.fg,
		cursor: "pointer",
	},
	tileOff: { cursor: "default", color: color.muted, opacity: 0.55 },
	tileName: {
		fontSize: font.sm,
		fontWeight: 500,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		maxWidth: "100%",
	},
	tileKind: {
		fontSize: font.sm,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		maxWidth: "100%",
	},
	chips: { display: "flex", flexWrap: "wrap", gap: 6 },
	chip: {
		fontSize: font.sm,
		paddingBlock: 2,
		paddingInline: 8,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		color: color.muted,
		cursor: "pointer",
	},
	chipOn: { borderColor: color.accent, color: color.fg },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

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
) =>
	Avatar(
		h,
		{ id, name, app: true, ...(host === undefined ? {} : { image: `/api/logo/${host}` }) },
		size,
	)

export const AppWall = Html.component({
	name: "AppWall",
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
			args: ({ model }) => ({ query: model.query, page: model.pages.at(-1) ?? null }),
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
		const wall = Option.getOrUndefined(AsyncResult.value(h.queries.wall))
		const rows =
			wall === undefined || wall._tag !== "Listed"
				? []
				: model.category === ""
					? wall.rows
					: wall.rows.filter((row) => row.categories.includes(model.category))
		const categories =
			wall === undefined || wall._tag !== "Listed"
				? []
				: [...new Set(wall.rows.flatMap((row) => row.categories))].sort()
		/** One app's tile of the wall. */
		const tileOf = (app: CatalogRow) => {
			const off = app.how !== null && !canConnect(app.how)
			const kind = [app.domain, ...app.categories].find((one) => one !== null && one !== "")
			const inside = [
				logo(h, app.id, app.name, app.domain ?? undefined, 40),
				h.span.attrs(sx(styles.tileName)).children(app.name),
				h.span.attrs(sx(styles.tileKind)).children(off ? (whyNot(app.how) ?? "") : (kind ?? "")),
			]
			return h.li.key(app.id).children(
				off
					? h.div
							.attrs({ title: whyNot(app.how) ?? "", ...sx(styles.tile, styles.tileOff) })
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

		const customTile = h.li.key(":custom").children(
			h.button
				.attrs({
					type: "button",
					"aria-label": "Add a server by its address",
					"aria-haspopup": "dialog",
					...sx(styles.tile),
				})
				.on("click", WallMessage.ClickedCustom())
				.children(
					h.span.attrs(sx(styles.tileName)).children("+ Add custom MCP"),
					h.span.attrs(sx(styles.tileKind)).children("any server"),
				),
		)

		/** A kind's chip, lit while it is the one the wall is narrowed to. */
		const chip = (on: boolean) => sx(styles.chip, on && styles.chipOn)

		return h.div.attrs({}).children(
			h.form
				.attrs({ "aria-label": "Find an app", role: "search" })
				.on("submit", WallMessage.SubmittedSearch())
				.children(
					Input(h, { size: "sm" })
						.attrs({
							"aria-label": "Search apps",
							type: "search",
							placeholder: "Search by name, then press Enter",
						})
						.value(model.typed)
						.on("input", ({ value }) => WallMessage.TypedSearch({ value })),
				),
			categories.length > 0 &&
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
					categories.map((one) =>
						h.button
							.key(one)
							.attrs({
								type: "button",
								"aria-pressed": model.category === one ? "true" : "false",
								...chip(model.category === one),
							})
							.on("click", WallMessage.PickedCategory({ value: one }))
							.children(one),
					),
				),
			h.ul
				.attrs({ "aria-label": "Apps", ...sx(styles.wall) })
				.children([
					customTile,
					...(wall === undefined ? [] : wall._tag === "Listed" ? rows.map(tileOf) : []),
				]),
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
					: rows.length === 0
						? h.p.attrs(sx(styles.note)).children("No app matches that.")
						: h.div.attrs({ hidden: "" }),
			wall !== undefined &&
				wall._tag === "Listed" &&
				h.div.attrs(sx(styles.chips)).children(
					h.button
						.key(":prev")
						.attrs({
							type: "button",
							"aria-disabled": model.pages.length > 1 ? "false" : "true",
							...sx(styles.chip),
						})
						.on("click", WallMessage.ClickedPrevious())
						.children("Previous"),
					wall.next !== null &&
						h.button
							.key(":next")
							.attrs({ type: "button", ...sx(styles.chip) })
							.on("click", WallMessage.ClickedNext({ page: wall.next }))
							.children("Next"),
				),
		)
	},
})
