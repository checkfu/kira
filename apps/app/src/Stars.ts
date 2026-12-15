import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Starred } from "@kira/board/Stars"
import { StarType } from "@kira/board/Stars"
import { recordToggle } from "./RecordPage.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { GetMe, prefixShown, SetStar, StarsOf, settledAs } from "./Kira.ts"
import { projectStatusField } from "./ProjectPickers.ts"
import { placeHref, ProjectTab, projectTabHref } from "./routes.ts"
import { KeepFold, KeepTab, ReadFavorites, TabsKept } from "./FavoritesKept.ts"
import { OPEN, Shelf, sidebar, sidebarShelf, toggledShelf } from "./Sidebar.ts"
import { issueKey } from "./Issue.ts"
import { statusField } from "./fields.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"

export const starredOf = (stars: AsyncResult.AsyncResult<ReadonlyArray<Starred>, unknown>) =>
	Option.getOrElse(AsyncResult.value(stars), (): ReadonlyArray<Starred> => [])

export const StarButtonMessage = UiSchema.TaggedEnum({
	Clicked: { on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The star on a record's page: on, it lists the record in the person's sidebar. */
export const StarButton = Html.component({
	name: "StarButton",
	props: Schema.Struct({ type: StarType, id: Schema.String }),
	model: Schema.Struct({}),
	message: StarButtonMessage,
	queries: { stars: { query: StarsOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($, message) =>
		StarButtonMessage.match(message, {
			Clicked: ({ on }) =>
				$.run(
					SetStar.make({ type: $.props.type, id: $.props.id, on }).pipe(
						settledAs((reason) => StarButtonMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							showToast({ id: `star:${$.props.id}`, title: reason, variant: "danger" }),
						),
		}),
	view: (h) => {
		const { type, id } = h.props
		const on = starredOf(h.queries.stars).some((star) => star.type === type && star.id === id)
		return recordToggle(
			h,
			{
				icon: "star",
				on,
				label: on ? "Unstar" : "Star",
				title: on ? "Starred: in your sidebar" : "Star: list it in your sidebar",
				tone: "warning",
				filled: true,
			},
			StarButtonMessage.Clicked({ on: !on }),
		)
	},
})

const StarredLinksMessage = UiSchema.TaggedEnum({
	/** what this browser kept of the section, read as it is drawn */
	ReadKept: { shelf: Shelf, tabs: TabsKept },
	/** a project's page was opened, at one of its tabs */
	Visited: { project: Schema.String, tab: ProjectTab },
	Folded: { shelf: Shelf },
	Noop: {},
})

/**
 * The person's starred records in their Home sidebar: all of them in one section, Favorites, each
 * with its own icon, there only while something is starred. Its name folds it, and this browser
 * keeps it as it was left. A starred project opens on the tab it was last open on; an address with
 * a tab in it opens that tab, as any address does.
 */
export const StarredLinks = Html.component({
	name: "StarredLinks",
	props: Schema.Struct({
		current: Schema.NullOr(Schema.String),
		/** the project whose page is open, and at which tab */
		visiting: Schema.NullOr(Schema.Struct({ project: Schema.String, tab: ProjectTab })),
	}),
	model: Schema.Struct({
		// a page kept in the browser's history by an earlier build has neither
		shelf: Shelf.pipe(Schema.withDecodingDefaultKey(Effect.succeed(OPEN))),
		tabs: TabsKept.pipe(Schema.withDecodingDefaultKey(Effect.succeed({}))),
	}),
	message: StarredLinksMessage,
	queries: {
		stars: { query: StarsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
})
	.make({
		init: ($) =>
			$.set({ shelf: OPEN, tabs: {} }).run(
				ReadFavorites.make({}).pipe(Command.map((kept) => StarredLinksMessage.ReadKept(kept))),
			),
		onPropsChange: ({ visiting }, previous) =>
			visiting !== null &&
			(visiting.project !== previous.visiting?.project || visiting.tab !== previous.visiting.tab)
				? StarredLinksMessage.Visited(visiting)
				: undefined,
		update: ($, message) => {
			/** The section so, with the project's open tab the one kept for it. */
			const onTab = (
				{ shelf, tabs }: { readonly shelf: Shelf; readonly tabs: TabsKept },
				{ project, tab }: { readonly project: string; readonly tab: ProjectTab },
			) =>
				$.evolve({ shelf, tabs: { ...tabs, [project]: tab } }).run(
					KeepTab.make({ project, tab }).pipe(Command.as(StarredLinksMessage.Noop())),
				)
			return StarredLinksMessage.match(message, {
				ReadKept: ({ shelf, tabs }) => {
					// opened at a project's page: that is the tab it was last on, whatever was kept
					const { visiting } = $.props
					return visiting === null ? $.evolve({ shelf, tabs }) : onTab({ shelf, tabs }, visiting)
				},
				Visited: ({ project, tab }) => onTab($.model, { project, tab }),
				Folded: ({ shelf }) =>
					$.evolve({ shelf }).run(
						KeepFold.make({ shelf }).pipe(Command.as(StarredLinksMessage.Noop())),
					),
				Noop: () => $.model,
			})
		},
		view: (h, model) => {
			const prefix = prefixShown(h.queries.me)
			const { current, visiting } = h.props
			const rowOf = (star: Starred) => {
				const { number } = star
				// a starred issue, project or doc: no other kind of record takes a star
				const href =
					star.type === "project"
						? projectTabHref(star.id, model.tabs[star.id] ?? "overview")
						: placeHref(prefix, star)
				// a status mark from the record's own status field, a ring for either type; a doc has none
				const glyph =
					star.type === "doc"
						? undefined
						: (star.type === "project" ? projectStatusField : statusField).options?.find(
								(option) => option.value === star.status,
							)?.glyph
				return href === undefined
					? []
					: [
							{
								id: `${star.type}:${star.id}`,
								title: star.title || "Untitled",
								hint:
									number === null ? star.title : `${issueKey(prefix, { number })} ${star.title}`,
								href,
								// a project is the open one at any of its tabs
								current: star.type === "project" ? visiting?.project === star.id : current === href,
								mark:
									star.type === "doc"
										? FrameIcon(h, "doc", 14)
										: glyph === undefined
											? null
											: GlyphView(h, glyph, 14),
							},
						]
			}
			return h.div.children(
				AsyncResult.isFailure(h.queries.stars)
					? h.section
							.attrs({ "aria-label": "Favorites", ...sx(sidebar.group) })
							.children(
								h.h3.attrs(sx(sidebar.groupName)).children("Favorites"),
								NotLoaded(h, { key: "not-loaded", props: { what: "your stars" } }),
							)
					: sidebarShelf(h, {
							name: "Favorites",
							shelf: model.shelf,
							onToggle: StarredLinksMessage.Folded({ shelf: toggledShelf(model.shelf) }),
							rows: starredOf(h.queries.stars)
								.filter((star) => !star.archived)
								.flatMap(rowOf),
						}),
			)
		},
	})
	.pipe(Component.provide(ReadFavorites.layer))
