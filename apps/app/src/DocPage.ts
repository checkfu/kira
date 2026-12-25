import type { Doc } from "@kira/board/Docs"
import { keptDrawn } from "./Drawn.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { Head, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Schema, Stream } from "effect"
import type { AsyncResult } from "effect/reactivity"
import {
	DocGet,
	RereadDoc,
	People,
	Projects,
	projectsOf,
	readFailed,
	refusedAs,
	GetMe,
	prefixShown,
	actorName,
	actorsOf,
	BotNames,
	Bots,
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { Presence } from "./PulseLine.ts"
import {
	designHref,
	designsHref,
	docHref,
	rowHref,
	docsHref,
	issueHref,
	projectHref,
	whiteboardHref,
	whiteboardsHref,
} from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { issueKey } from "./Issue.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

import { DocBody } from "./doc/Body.ts"
import { withIcon } from "./doc/Icon.ts"
import { stillOpen } from "./StillOpen.ts"

/** The tab's title: the doc's after its icon, "Untitled" while it has none, "Doc" until it is read. */
export const docTabTitle = (doc: Pick<Doc, "title" | "icon"> | undefined): string =>
	doc === undefined ? "Doc" : withIcon(doc.icon, doc.title.trim() || "Untitled")

const docOf = (detail: AsyncResult.AsyncResult<{ readonly doc: Doc }, unknown>): Doc | undefined =>
	Option.getOrUndefined(Option.map(stillOpen(detail), (got) => got.doc))

const DocPageMessage = UiSchema.TaggedEnum({
	/** the workspace says the doc changed: someone edited it, or wrote in its thread */
	Nudged: {},
})

/** A doc: its title and its text, to read and to write. */
export const DocPage = Html.component({
	name: "DocPage",
	reads: { locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		/** this site's address, for links in the text that name its own issues and docs */
		site: Schema.String,
		/** a line of the text to scroll to on opening: a notice that named the reader in it */
		reveal: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({}),
	message: DocPageMessage,
	queries: {
		detail: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	// The doc's text is read by its body, whenever the doc names a text the page has not had. So
	// a nudge reads only the doc again: when someone else wrote, its text is a new one, and the
	// body reads it by the same rule it always has, never while a save of its own is on its way.
	subscriptions: ($) => [
		Subscription.make("doc-nudged", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.nudges($.props.id)),
			).pipe(Stream.map(() => DocPageMessage.Nudged())),
		),
	],
	update: ($, message) =>
		DocPageMessage.match(message, {
			Nudged: () => $.set($.model).run(RereadDoc.make({ id: $.props.id })),
		}),
	head: ({ queries }) => [Head.title(docTabTitle(docOf(queries.detail)))],
	view: keptDrawn((h) => {
		const props = h.props
		const doc = docOf(h.queries.detail)
		if (doc === undefined && refusedAs(h.queries.detail, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-doc", props: { what: "doc" } })
		}
		// a design file and a whiteboard each have their own page: a notice about one, or an old
		// link, opened here leads to it rather than drawing its contents as a doc's text
		const own =
			doc?.kind === "design"
				? { list: "Designs", listHref: designsHref(), href: designHref(doc.id) }
				: doc?.kind === "whiteboard"
					? { list: "Whiteboards", listHref: whiteboardsHref(), href: whiteboardHref(doc.id) }
					: undefined
		if (doc !== undefined && own !== undefined) {
			return Page(
				h,
				{
					trail: [
						{ label: own.list, href: own.listHref },
						{ label: doc.title, href: own.href },
					],
				},
				PageColumn(
					h,
					{ width: "reading" },
					h.p.children(h.a.attrs({ href: own.href }).children(`Open ${doc.title}`)),
				),
			)
		}
		// a doc that is here draws its own page: its bar carries the doc's actions
		if (doc !== undefined) {
			const under = Option.getOrUndefined(stillOpen(h.queries.detail))?.under
			// under an issue the board keeps no project on the doc: it is the issue's
			const projectId = under?.type === "issue" ? under.project : doc.project
			const project = projectsOf(h.queries.projects).find((p) => p.id === projectId)
			const prefix = prefixShown(h.queries.me)
			const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
			const detail = Option.getOrUndefined(stillOpen(h.queries.detail))
			// its text's last line, or the one it was made with: none when that is past the newest
			const wrote = detail?.history.findLast(
				(line) => line.type === "doc" && (line.field === "body" || line.field === "created"),
			)
			// what holds it that is no doc: named under its title, as no list of docs leads back to it
			const on =
				under?.type === "issue"
					? { label: `${issueKey(prefix, under)} ${under.title}`, href: issueHref(prefix, under) }
					: under?.type === "row"
						? { label: under.title, href: rowHref(under.id) }
						: null
			return DocBody(h, {
				key: `body:${doc.id}`,
				props: {
					id: doc.id,
					site: h.props.site,
					...(h.props.reveal === undefined ? {} : { reveal: h.props.reveal }),
					title: doc.title,
					icon: doc.icon,
					cover: doc.cover,
					layout: doc.layout,
					text: doc.text,
					body: doc.body,
					edits: doc.edits,
					archived: doc.archived || doc.hidden,
					restorable: doc.archived,
					// who made it, as its edit lines say who changed it: "Ada via Rex" for a bot's
					by: actorName(
						actors,
						detail?.made ?? {
							by: doc.createdBy,
						},
					),
					kept: wrote?.kind === "agent" ? { name: actorName(actors, wrote), at: wrote.at } : null,
					outside: wrote?.outside === true || detail?.outside.includes("body") === true,
					project: project?.title ?? null,
					projectHref: project === undefined ? null : projectHref(project.id),
					projectId: doc.home === null ? doc.project : null,
					top: doc.home === null,
					home: doc.home,
					row: Option.getOrUndefined(stillOpen(h.queries.detail))?.row ?? null,
					under:
						under === undefined || under === null
							? null
							: under.type === "doc"
								? { label: under.title, href: docHref(under.id) }
								: on,
					on,
				},
			})
		}
		return Page(
			h,
			{
				trail: [
					{ label: "Docs", href: docsHref() },
					{ label: "Doc", href: docHref(props.id) },
				],
			},
			PageColumn(
				h,
				{ width: "reading" },
				readFailed(h.queries.detail)
					? NotLoaded(h, { key: "not-loaded", props: { what: "this doc", page: true } })
					: PageLoading(h, "this doc", LoadingShape.Doc()),
			),
		)
	}),
})
