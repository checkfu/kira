import { LinkItem } from "@kira/board/PublicLinks"
import type { PublicLink } from "@kira/board/PublicLinks"
import { LinkHides, LinksListed } from "@kira/wire/LinksApi"
import type { LinkGiven } from "@kira/wire/LinksApi"
import { Clock, Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Query } from "effect/ui"
import type { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { call, readFrom, Unread } from "./CodeRun.ts"
import { ago } from "./Dates.ts"
import { nameOf } from "./Kira.ts"
import { chartTimeHere } from "./kira/Dashboards.ts"
import { part, row } from "./settings/parts.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Links that open one thing for someone who isn't a member: which are open, making one, and turning
// one off. Share makes them (ShareOutside.ts), and Settings lists them all.

/** The public links that open now, and whether the workspace allows them. */
export class PublicLinksOf extends Query.Service<PublicLinksOf>()("kira/PublicLinksOf", {
	success: LinksListed,
	error: Unread,
	staleTime: "10 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => readFrom(http, HttpClientRequest.get("/api/links"), LinksListed),
		),
	)
}

/** What guests of a design, or of one version of it, would see as "…" unless a member lets them. */
export class LinkHidesOf extends Query.Service<LinkHidesOf>()("kira/LinkHidesOf", {
	args: { design: Schema.String, version: Schema.NullOr(Schema.String) },
	success: LinkHides,
	error: Unread,
	// it is asked of what is drawn now, each time someone is about to share it
	staleTime: "0 millis",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ design, version }) =>
					readFrom(
						http,
						HttpClientRequest.get("/api/links/hides").pipe(
							HttpClientRequest.setUrlParams({ design, ...(version === null ? {} : { version }) }),
						),
						LinkHides,
					),
		),
	)
}

const DAY = 86_400_000
const forCharts = (kind: LinkItem["kind"]) => (kind === "doc" ? { chartTime: chartTimeHere() } : {})

/** Makes a link to an item, ending in so many days or never, and answers its address: only this once. */
export class MakePublicLink extends AppCommand.Service<MakePublicLink>()("kira/MakePublicLink", {
	args: {
		item: LinkItem,
		days: Schema.NullOr(Schema.Int),
		/** the one version it shows; null for the item as it is whenever it is opened */
		version: Schema.NullOr(Schema.String),
		/** the digest of the text whose charts the member lets guests see, though a bot chose them */
		confirmed: Schema.NullOr(Schema.String),
		/** the digest of the text the member lets guests see with what looks like a key in it */
		keys: Schema.NullOr(Schema.String),
	},
	success: Schema.String,
	error: Schema.String,
	// refused as the design changed since its hidden lines were read, those are read again
	invalidates: () => [PublicLinksOf, LinkHidesOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ item, days, version, confirmed, keys }) =>
					Effect.gen(function* () {
						const now = yield* Clock.currentTimeMillis
						const given: LinkGiven = {
							item,
							version,
							confirmed,
							keys,
							expiresAt: days === null ? null : now + days * DAY,
							...forCharts(item.kind),
						}
						const { address } = yield* call(
							http,
							HttpClientRequest.post("/api/links").pipe(HttpClientRequest.bodyJsonUnsafe(given)),
							Schema.Struct({ address: Schema.String }),
						)
						return address
					}),
		),
	)
}

/** Shows a link's guests what its item says now, in place of the copy made before. */
export class RefreshPublicLink extends AppCommand.Service<RefreshPublicLink>()(
	"kira/RefreshPublicLink",
	{
		args: {
			id: Schema.String,
			kind: LinkItem.fields.kind,
			confirmed: Schema.NullOr(Schema.String),
			keys: Schema.NullOr(Schema.String),
		},
		success: Schema.Unknown,
		error: Schema.String,
		invalidates: () => [PublicLinksOf, LinkHidesOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, kind, confirmed, keys }) =>
					call(
						http,
						HttpClientRequest.post(`/api/links/${id}/refresh`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ confirmed, keys, ...forCharts(kind) }),
						),
						Schema.Unknown,
					),
		),
	)
}

/** Stops a link at once, for good. */
export class TurnOffPublicLink extends AppCommand.Service<TurnOffPublicLink>()(
	"kira/TurnOffPublicLink",
	{
		args: { id: Schema.String },
		success: Schema.Unknown,
		error: Schema.String,
		invalidates: () => [PublicLinksOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.delete(`/api/links/${id}`), Schema.Unknown),
		),
	)
}

/** Allows public links in this workspace, or stops every one. */
export class AllowPublicLinks extends AppCommand.Service<AllowPublicLinks>()(
	"kira/AllowPublicLinks",
	{
		args: { on: Schema.Boolean },
		success: Schema.Unknown,
		error: Schema.String,
		invalidates: () => [PublicLinksOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ on }) =>
					call(
						http,
						HttpClientRequest.put("/api/links").pipe(HttpClientRequest.bodyJsonUnsafe({ on })),
						Schema.Unknown,
					),
		),
	)
}

/** What each kind is called in a sentence. */
export const KIND_WORDS: Readonly<Record<LinkItem["kind"], string>> = {
	design: "design",
	doc: "doc",
}

/** Whose link it is, whether it stays at one version, when it was last opened, and when it ends. */
const linkWords = (
	link: PublicLink,
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
	now: number | null,
): string =>
	[
		`Made by ${nameOf(people, link.madeBy)} ${ago(link.madeAt, now)}`,
		...(link.version === null ? [] : ["shows one version"]),
		...(link.keptAt === null ? [] : [`shows a copy made ${ago(link.keptAt, now)}`]),
		link.openedAt === null ? "not opened yet" : `last opened ${ago(link.openedAt, now)}`,
		...(link.expiresAt === null ? [] : [`ends ${new Date(link.expiresAt).toLocaleDateString()}`]),
	].join(", ")

/** One open link, with what turns it off; null for someone who may not. */
export const linkRow = <M>(
	h: Html.H<M>,
	link: PublicLink,
	given: {
		readonly label: string
		readonly people: ReadonlyArray<{ readonly email: string; readonly name: string }>
		readonly now: number | null
		readonly turnOff: M | null
		/** brings what its guests see up to date; null where nothing of it waits for that */
		readonly refresh?: M | null
	},
) =>
	row(
		h,
		given.label,
		h.span.attrs(sx(part.hint, part.hintWrap)).children(linkWords(link, given.people, given.now)),
		[
			given.refresh !== undefined &&
				given.refresh !== null &&
				Button(h, { size: "sm", emphasis: "outline" })
					.key(`refresh-${link.id}`)
					.attrs({ "aria-label": `Update ${given.label}` })
					.on("click", given.refresh)
					.children("Update"),
			given.turnOff !== null &&
				Button(h, { size: "sm", emphasis: "outline" })
					.key(`off-${link.id}`)
					.attrs({ "aria-label": `Turn off ${given.label}` })
					.on("click", given.turnOff)
					.children("Turn off"),
		],
	)
