import { Effect, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { LinkChartTime, LinkItem, PublicLink } from "@kira/board/PublicLinks"
import { CodeRefused, listOf } from "./CodeApi.ts"

/**
 * What a member's page asks about links that open without a sign-in, declared once: the server answers
 * from this and the page calls through it. A guest's own calls are the door's (GuestApi below).
 */

export const LinksListed = Schema.Struct({
	/** whether the workspace allows them at all */
	on: Schema.Boolean,
	/** the kinds that can be shared so: a page offers no other */
	offers: listOf(LinkItem.fields.kind),
	links: listOf(PublicLink),
})
export type LinksListed = typeof LinksListed.Type

/** The digest of the text a member looked at and lets guests see whole; null, or left out, for none. */
const LinkConfirmed = Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))).pipe(
	Schema.withDecodingDefaultKey(Effect.succeed(null)),
)

/** What goes into the copy when a member makes or updates a link. */
const LinkRefreshed = Schema.Struct({
	confirmed: LinkConfirmed,
	/** the same, of a text with what looks like a key in it, or the digest `LinkHides` gave of a design */
	keys: LinkConfirmed,
	chartTime: Schema.optionalKey(LinkChartTime),
})
export type LinkRefreshed = typeof LinkRefreshed.Type

/** A link to make. */
export const LinkGiven = Schema.Struct({
	item: LinkItem,
	version: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
	expiresAt: Schema.NullOr(Schema.Int),
	...LinkRefreshed.fields,
})
export type LinkGiven = typeof LinkGiven.Type

/** What guests of a design would see as "…" unless a member lets them, each line so, and what a yes names. */
export const LinkHides = Schema.Struct({ lines: listOf(Schema.String), digest: Schema.String })

const LinksGroup = HttpApiGroup.make("links")
	.add(HttpApiEndpoint.get("list", "/api/links", { success: LinksListed, error: CodeRefused }))
	.add(
		HttpApiEndpoint.get("hides", "/api/links/hides", {
			query: { design: Schema.String, version: Schema.optional(Schema.String) },
			success: LinkHides,
			error: CodeRefused,
		}),
	)
	.add(
		/** Makes one, and answers its whole address: this once, since kira keeps only its digest. */
		HttpApiEndpoint.post("make", "/api/links", {
			payload: LinkGiven,
			success: Schema.Struct({ id: Schema.String, address: Schema.String }),
			error: CodeRefused,
		}),
	)
	.add(
		HttpApiEndpoint.delete("revoke", "/api/links/:id", {
			params: { id: Schema.String },
			success: Schema.Void,
			error: CodeRefused,
		}),
	)
	.add(
		/** Makes the copy a doc's guests see again, or says anew which hidden lines a design's are let see. */
		HttpApiEndpoint.post("refresh", "/api/links/:id/refresh", {
			params: { id: Schema.String },
			payload: LinkRefreshed,
			success: Schema.Void,
			error: CodeRefused,
		}),
	)
	.add(
		/** Allows public links in this workspace, or stops them all at once. */
		HttpApiEndpoint.put("turn", "/api/links", {
			payload: Schema.Struct({ on: Schema.Boolean }),
			success: Schema.Void,
			error: CodeRefused,
		}),
	)

/** Everything the app asks kira's server about public links. */
export class LinksApi extends HttpApi.make("kira-links").add(LinksGroup) {}

/** What a guest's page is made of, as the door asks the server for it. */
export const GuestPage = Schema.Struct({
	title: Schema.String,
	body: Schema.String,
	style: Schema.String,
	script: Schema.NullOr(Schema.String),
	/** changes whenever what the page shows does; a workspace from before a deploy says none */
	mark: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
})
export type GuestPage = typeof GuestPage.Type

/**
 * The secret of the link a guest opened: the door's word, which no caller of either worker can say.
 * Its name has "secret" in it because a deployed Worker's log keeps each request's headers, and leaves
 * out the values of those whose names say so.
 */
export const GUEST_HEADER = "x-kira-guest-secret"
/**
 * Where the door asks for a guest's page, and under it for the files that page shows. Asked with HEAD
 * it answers the page's mark alone, in GUEST_MARK_HEADER, and draws nothing.
 */
export const GUEST_ROUTE = "/api/guest"
/** A guest's address, taken apart: the link's secret, and a file when one is asked for. */
export const guestAsked = (
	path: string,
): { readonly secret: string; readonly file: string | null } | undefined => {
	const [, secret, file] =
		/^\/s\/([0-9a-f]{64})(?:\/files\/([A-Za-z0-9_-]{1,64}))?$/u.exec(path) ?? []
	return secret === undefined ? undefined : { secret, file: file ?? null }
}
