import type { Board } from "@kira/board/Board"
import { howOf, POPULAR_APPS } from "@kira/board/Catalog"
import type { CatalogDetail, CatalogList, CatalogRow } from "@kira/board/Catalog"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { CatalogApi } from "@kira/wire/CatalogApi"
import { Answered } from "./Answered.ts"
import { cachedAs, declared } from "./CodeDeclared.ts"
import type { CatalogEntryRead, CatalogSummary, makeCheckfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { notOurs, orNotOurs } from "./RouteCalls.ts"
import { memberCalling } from "./Callers.ts"

/**
 * The apps a bot can be connected to: the agent service's own catalogue, read live when asked and
 * kept for an hour, so a person searching types without a call to the service for each letter. It
 * is the service's list and never copied into kira. Each line says how the app signs in, read from
 * its entry (a page of the list reads its entries, a few at once).
 *
 *   GET /api/catalog?query=&page=   a page of the list, or that the service has no catalogue
 *   GET /api/catalog/:id            one app, with what the form to connect it needs
 *
 * Any member may read it; connecting is the connections page's own rule.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"catalogEntries" | "catalogEntry"
>

const CATALOG_PATH = "/api/catalog"
/** How long what the service said is kept. */
export const CATALOG_KEPT_FOR = 60 * 60 * 1000
/** How many entries are read at once to say how each app signs in. */
const READ_AT_ONCE = 8

const QUERY = Schema.String.check(Schema.isMaxLength(100))
/** A kind of app, as the service names it: "payments", "project-management". */
const KIND = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,39}$/u))
/** The most pages read to list the whole catalogue: a service with more is listed only so far. */
const PAGES_MOST = 40
const PAGE = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,512}$/u))
const ENTRY = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_.:/-]{1,256}$/u))

/** What a catalogue entry says of how to connect it, or none when it has no server to connect. */
export const detailOf = (entry: CatalogEntryRead): CatalogDetail | undefined => {
	const { mcp } = entry
	if (mcp === undefined) {
		return undefined
	}
	const auth = mcp.authentication ?? []
	const keyed = auth.find((each) => each.kind === "header")
	return {
		id: entry.id,
		name: entry.name,
		domain: entry.domain,
		categories: entry.categories,
		how: howOf(auth),
		url: mcp.url,
		settings: (mcp.settings ?? []).map((setting) => ({
			id: setting.id,
			label: setting.label,
			help: setting.help ?? null,
			placeholder: setting.placeholder ?? null,
			default: setting.default ?? null,
			choices: setting.choices ?? [],
		})),
		header: keyed?.header ?? null,
		permissions:
			auth.map((each) => each.permissions).find((words) => words !== undefined && words !== "") ??
			null,
	}
}

const rowOf = (summary: CatalogSummary, found: CatalogDetail | null): CatalogRow => ({
	id: summary.id,
	name: summary.name,
	domain: summary.domain,
	categories: summary.categories,
	how: found === null ? null : found.how,
})

const rowOfDetail = (found: CatalogDetail): CatalogRow => ({
	id: found.id,
	name: found.name,
	domain: found.domain,
	categories: found.categories,
	how: found.how,
})

const noCatalogue = (status: number) => status === 404 || status === 405 || status === 501

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

const shown = (body: unknown) =>
	HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "private, max-age=60" } })

/** What a route answers with: a refusal in its words, any other fault plainly. */
const answering = (answer: Answer) =>
	answer.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault("catalog: reading the catalogue failed", "kira couldn't read the catalogue."),
	)

/** The list as it is read and kept: one for a workspace, which its routes and its bots' door share. */
export const makeCatalog = (
	checkfu: Checkfu | undefined,
	leading: ReadonlyArray<string> = POPULAR_APPS,
) => {
	const pages = new Map<string, { readonly at: number; readonly list: CatalogList }>()
	const entries = new Map<string, { readonly at: number; readonly detail: CatalogDetail | null }>()

	/** What the service lists of servers, every page of it read once, and kept an hour; none where it has no list. */
	let whole: { readonly at: number; readonly apps: ReadonlyArray<CatalogSummary> } | undefined
	const everyApp = (service: Checkfu) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			if (whole !== undefined && now - whole.at < CATALOG_KEPT_FOR) {
				return whole.apps
			}
			const apps: Array<CatalogSummary> = []
			let page: string | undefined
			for (let read = 0; read < PAGES_MOST; read += 1) {
				const got = yield* service
					.catalogEntries(page === undefined ? {} : { page })
					.pipe(
						Effect.catch((error) =>
							noCatalogue(error.status) ? Effect.undefined : Effect.fail(unread),
						),
					)
				if (got === undefined) {
					return undefined
				}
				apps.push(...got.data.filter((each) => each.kinds.includes("mcp")))
				if (got.next_page === null) {
					break
				}
				page = got.next_page
			}
			whole = { at: now, apps }
			return apps
		})

	const unread = new Answered({
		status: 502,
		message: "The agent service couldn't be read just now: try again.",
	})

	/** One entry, read once an hour; null when it is not a server kira can connect or could not be read. */
	const detail = (service: Checkfu, id: string) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			const kept = entries.get(id)
			if (kept !== undefined && now - kept.at < CATALOG_KEPT_FOR) {
				return kept.detail
			}
			const read = yield* service.catalogEntry(id).pipe(
				Effect.map((entry) => ({ _tag: "Read" as const, entry })),
				Effect.catch((error) =>
					Effect.succeed(
						// one the service does not have is none; one it could not answer is tried again
						error.status === 404 ? { _tag: "Gone" as const } : { _tag: "Unread" as const },
					),
				),
			)
			if (read._tag === "Unread") {
				return null
			}
			const made = read._tag === "Read" ? (detailOf(read.entry) ?? null) : null
			entries.set(id, { at: now, detail: made })
			return made
		})

	const list = (asked: {
		readonly query?: string | undefined
		readonly page?: string | undefined
		readonly kind?: string | undefined
	}): Effect.Effect<CatalogList, Answered> =>
		Effect.gen(function* () {
			const service = checkfu
			if (service === undefined) {
				return { _tag: "Unavailable" } satisfies CatalogList
			}
			const query = asked.query ?? ""
			const page = asked.page ?? null
			const kind = asked.kind ?? null
			if (
				!Schema.is(QUERY)(query) ||
				(page !== null && !Schema.is(PAGE)(page)) ||
				(kind !== null && !Schema.is(KIND)(kind))
			) {
				return yield* new Answered({ status: 400, message: "That search can't be read." })
			}
			// a kind lists every app of it, which the service's list does not take: the whole list is
			// read once, and the apps most teams use lead
			if (kind !== null) {
				const everything = yield* everyApp(service)
				if (everything === undefined) {
					return { _tag: "Unavailable" } satisfies CatalogList
				}
				const text = query.toLowerCase()
				const order = (id: string) => {
					const at = leading.indexOf(id)
					return at === -1 ? leading.length : at
				}
				const ofKind = everything
					.filter(
						(each) => each.categories.includes(kind) && each.name.toLowerCase().includes(text),
					)
					.toSorted((one, other) => order(one.id) - order(other.id))
				const rows = yield* Effect.forEach(
					ofKind,
					(summary) => Effect.map(detail(service, summary.id), (one) => rowOf(summary, one)),
					{ concurrency: READ_AT_ONCE },
				)
				return { _tag: "Listed", rows, next: null, popular: [] } satisfies CatalogList
			}
			const now = yield* Clock.currentTimeMillis
			const key = `${query}\u0000${page ?? ""}`
			const kept = pages.get(key)
			if (kept !== undefined && now - kept.at < CATALOG_KEPT_FOR) {
				return kept.list
			}
			const read = yield* service
				.catalogEntries({ query, ...(page === null ? {} : { page }) })
				.pipe(
					Effect.catch((error) =>
						noCatalogue(error.status) ? Effect.undefined : Effect.fail(unread),
					),
				)
			if (read === undefined) {
				// said at once, and kept as long as an answer is: the list is not asked for again each keystroke
				const none: CatalogList = { _tag: "Unavailable" }
				pages.set(key, { at: now, list: none })
				return none
			}
			const found = yield* Effect.forEach(
				read.data.filter((each) => each.kinds.includes("mcp")),
				(summary) => Effect.map(detail(service, summary.id), (one) => rowOf(summary, one)),
				{ concurrency: READ_AT_ONCE },
			)
			// the first page of the unsearched list leads with the apps most teams reach for
			const popular =
				query === "" && page === null
					? (yield* Effect.forEach(leading, (id) => detail(service, id), {
							concurrency: READ_AT_ONCE,
						})).flatMap((one) => (one === null ? [] : [rowOfDetail(one)]))
					: []
			const listed: CatalogList = {
				_tag: "Listed",
				rows: found.filter((row) => !popular.some((one) => one.id === row.id)),
				next: read.next_page,
				popular,
			}
			// a page with an app whose entry could not be read is not kept, so it is read again
			if (found.every((row) => row.how !== null)) {
				pages.set(key, { at: now, list: listed })
			}
			return listed
		})

	/** One app, with what connecting it needs; refused when it can't be read or connected from here. */
	const one = (id: string) =>
		Effect.gen(function* () {
			if (checkfu === undefined) {
				return yield* new Answered({ status: 409, message: "This workspace has no agent service." })
			}
			const found = Schema.is(ENTRY)(id) ? yield* detail(checkfu, id) : null
			return found === null
				? yield* new Answered({
						status: 404,
						message: "That app can't be read or can't be connected from here.",
					})
				: found
		})

	return { list, one }
}

export type Catalog = ReturnType<typeof makeCatalog>

export const makeCatalogRoutes = (board: Board, catalog: Catalog) => {
	const signedIn = Effect.flatMap(memberCalling(board), () => HttpServerRequest)

	const catalogGroup = HttpApiBuilder.group(CatalogApi, "catalog", (handlers) =>
		handlers.handle("list", ({ query }) =>
			Effect.andThen(
				cachedAs("private, max-age=60"),
				declared(
					Effect.flatMap(signedIn, () => catalog.list(query)),
					"catalog: a request failed",
				),
			),
		),
	)

	/** One app: its id is what follows the catalogue's path, as a person's browser wrote it, and may hold slashes. */
	const entry = Effect.flatMap(HttpServerRequest, (request) => {
		const path = new URL(request.url, "http://localhost").pathname
		let id = ""
		try {
			id = decodeURIComponent(path.slice(CATALOG_PATH.length + 1))
		} catch {
			return notOurs
		}
		return Schema.is(ENTRY)(id)
			? answering(Effect.flatMap(signedIn, () => Effect.map(catalog.one(id), shown)))
			: notOurs
	})
	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(CatalogApi).pipe(
			Layer.provide(catalogGroup),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("GET", `${CATALOG_PATH}/*`, entry),
	)

	/** Answers a catalogue call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
