import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, DOOR_URL_HEADER } from "@kira/board/Handlers"
import { GUEST_MARK_HEADER, makePublicLinks } from "@kira/board/PublicLinks"
import { person } from "@kira/board/Values"
import { GUEST_HEADER, GUEST_ROUTE, guestAsked, LinksListed } from "@kira/wire/LinksApi"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { guest } from "../../door/src/Guest.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeGuestGate, makeGuestRoutes, makeLinkRoutes } from "../src/LinkRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

const ADA = "ada@example.com"
const DOOR = "https://door.example"
const Made = Schema.fromJsonString(Schema.Struct({ id: Schema.String, address: Schema.String }))

/** The whole way of a link: a member's calls, and a guest's request as the door takes it. */
const setUp = (kind: "design" | "doc" = "design") => {
	const sql = memory()
	const kira = makeBoard(sql)
	let edits = 0
	/** each time a design's page was drawn whole */
	const drawn: Array<string> = []
	kira.people.join(ADA, "Ada", person(ADA, 1))
	const publicLinks = makePublicLinks(sql, {
		design: {
			title: (id) => (id === "gone" ? undefined : `<b>${id}</b>`),
			view: ({ id }, at) => {
				drawn.push(id)
				return {
					title: `<b>${id}</b>`,
					body: `<img src="${at(`picture_${id}`)}">`,
					style: "p{color:red}</style><script>steal()</script>",
					script: id === "still" ? null : "document.title",
				}
			},
			mark: ({ id }) => `${id} ${edits}`,
			files: ({ id }) => [`picture_${id}`],
		},
	})
	for (const id of ["one", "two"]) {
		kira.files.begin(
			{ id: `picture_${id}`, name: id, kind: "image/png", size: 3, digest: "a".repeat(64) },
			`blob_${id}`,
			person(ADA, 1),
		)
		sql.run("UPDATE files SET home_type = 'doc', home = ? WHERE id = ?", id, `picture_${id}`)
	}
	const board = kind === "doc" ? kira : { bots: kira.bots, publicLinks }
	const calls = builtOf(makeLinkRoutes(board))
	const guests = makeGuestRoutes(makeGuestGate(board), (key) =>
		Effect.succeed({ body: Stream.make(new TextEncoder().encode(key)) }),
	)
	const asGuest = (request: Request) =>
		Effect.gen(function* () {
			const route = guests.route(new URL(request.url).pathname, request.method)
			const answer = Option.isSome(route)
				? yield* route.value
				: HttpServerResponse.text("Not Found", { status: 404 })
			return HttpServerResponse.toWeb(answer)
		}).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(request),
			),
		)
	const sent: Array<Request> = []
	return {
		sql,
		board: kira,
		sent,
		drawn,
		edit: () => {
			edits += 1
		},
		guests: asGuest,
		member: (method: string, path: string, body?: Schema.Json, who: string | null = ADA) =>
			Effect.map(
				Effect.flatMap(
					answeredBy(
						calls,
						new Request(`https://kira.example${path}`, {
							method,
							headers: {
								"content-type": "application/json",
								[DOOR_URL_HEADER]: DOOR,
								...(who === null ? {} : { [ACTOR_HEADER]: who }),
							},
							...(body === undefined ? {} : { body: JSON.stringify(body) }),
						}),
					),
					(answer) => {
						const web = HttpServerResponse.toWeb(Option.getOrThrow(answer))
						return Effect.map(
							Effect.promise(() => web.text()),
							(said) => ({ status: web.status, said }),
						)
					},
				),
				(answer) => answer,
			),
		opened: (address: string, init: RequestInit = {}) => {
			const asked = guestAsked(new URL(address).pathname)
			return asked === undefined
				? Effect.succeed(new Response("no link", { status: 418 }))
				: Effect.promise(() =>
						guest(new Request(address, init), asked, {
							fetch: (request) => {
								sent.push(request)
								return Effect.runPromise(asGuest(request))
							},
						}),
					)
		},
	}
}
const shared = (kira: ReturnType<typeof setUp>, id: string) =>
	Effect.flatMap(
		kira.member("POST", "/api/links", {
			item: { kind: "design", id },
			version: null,
			expiresAt: null,
		}),
		({ said }) => Schema.decodeEffect(Made)(said),
	)
const textOf = (answer: Response) => Effect.promise(() => answer.text())

describe("a public link", () => {
	it.effect("freezes a chart in the calendar of the member who makes or updates that copy", () =>
		Effect.gen(function* () {
			const kira = setUp("doc")
			const bea = "bea@example.com"
			kira.board.people.invite(bea, person(ADA, 1))
			kira.board.people.join(bea, "Bea", person(bea, 2))
			const text = [
				"```kira-chart",
				JSON.stringify({ title: "Filed", view: "lake_issues", bucket: "day", shape: "table" }),
				"```",
			].join("\n")
			kira.board.docs.create({ id: "doc_a", title: "Status", text }, person(ADA, 3), "k1")
			// Either side of midnight in New York in July, both Sunday in Los Angeles.
			for (const hour of [2, 4]) {
				kira.board.issues.file(
					{ id: `issue_${hour}`, title: "One" },
					person(ADA, Date.UTC(2026, 6, 6, hour, 30)),
					`file_${hour}`,
				)
			}
			const given = { item: { kind: "doc", id: "doc_a" }, version: null, expiresAt: null }
			const first = yield* kira.member("POST", "/api/links", {
				...given,
				chartTime: { zone: "America/New_York", offset: -300 },
			})
			const { address, id } = yield* Schema.decodeEffect(Made)(first.said)
			const other = yield* kira.member("POST", "/api/links", given)
			const legacy = yield* Schema.decodeEffect(Made)(other.said)
			const dates = (page: Response) =>
				Effect.map(textOf(page), (html) => html.match(/2026-07-0[56]/gu))
			const page = yield* kira.opened(address)
			const before = yield* dates(page)
			const changed = yield* kira.member(
				"POST",
				`/api/links/${id}/refresh`,
				{
					chartTime: { zone: "America/Los_Angeles", offset: -480 },
				},
				bea,
			)
			assert.strictEqual(changed.status, 200)
			const after = yield* kira.opened(address)
			assert.deepStrictEqual(
				[before, yield* dates(after), yield* dates(yield* kira.opened(legacy.address))],
				[["2026-07-05", "2026-07-06"], ["2026-07-05"], ["2026-07-06"]],
			)
			assert.notStrictEqual(
				after.headers.get(GUEST_MARK_HEADER),
				page.headers.get(GUEST_MARK_HEADER),
			)
		}),
	)

	it.effect("shows a stranger its item and that item's pictures, and refuses another item's", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const one = yield* shared(kira, "one")
			yield* shared(kira, "two")
			assert.match(one.address, /^https:\/\/door\.example\/s\/[0-9a-f]{64}$/u)
			const page = yield* kira.opened(one.address)
			assert.strictEqual(page.status, 200)
			const { pathname } = new URL(one.address)
			assert.include(yield* textOf(page), `<img src="${pathname}/files/picture_one">`)
			const picture = yield* kira.opened(`${one.address}/files/picture_one`)
			assert.strictEqual(picture.headers.get("content-type"), "image/png")
			assert.strictEqual(yield* textOf(picture), "blob_one")
			// a valid link, and a file that is another item's
			assert.strictEqual((yield* kira.opened(`${one.address}/files/picture_two`)).status, 404)
			assert.strictEqual((yield* kira.opened(one.address, { method: "POST" })).status, 405)
			for (const path of ["/files/", "/files/a/b", "/../api/rpc", "x"]) {
				assert.strictEqual((yield* kira.opened(one.address + path)).status, 418, path)
			}
		}),
	)

	it.effect(
		"says the same of a link turned off, one that never was, and links all turned off",
		() =>
			Effect.gen(function* () {
				const kira = setUp()
				const one = yield* shared(kira, "one")
				const two = yield* shared(kira, "two")
				const never = `${DOOR}/s/${"0".repeat(64)}`
				const nothing = yield* textOf(yield* kira.opened(never))
				assert.include(nothing, "This link doesn’t open anything")
				assert.strictEqual((yield* kira.member("DELETE", `/api/links/${one.id}`)).status, 200)
				const off = yield* kira.opened(one.address)
				assert.strictEqual(off.status, 404)
				assert.strictEqual(yield* textOf(off), nothing)
				assert.strictEqual((yield* kira.opened(`${one.address}/files/picture_one`)).status, 404)
				assert.strictEqual((yield* kira.opened(two.address)).status, 200)
				yield* kira.member("PUT", "/api/links", { on: false })
				assert.strictEqual((yield* kira.opened(two.address)).status, 404)
			}),
	)

	it.effect("opens a page that can reach nothing but itself, and is kept and listed nowhere", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const { address } = yield* shared(kira, "one")
			const page = yield* kira.opened(address, {
				headers: { cookie: "session=1", [ACTOR_HEADER]: ADA, authorization: "Bearer x" },
			})
			const policy = page.headers.get("content-security-policy") ?? ""
			assert.match(policy, /^default-src 'none'; /u)
			assert.include(policy, `img-src data: ${address}/files/;`)
			assert.match(policy, /script-src 'sha256-[A-Za-z0-9+/=]{44}';/u)
			// its own origin, which holds no sign-in, and no way to reach anything but itself
			assert.include(policy, `; connect-src ${address}; `)
			assert.match(policy, /sandbox allow-scripts$/u)
			assert.notMatch(policy, /allow-same-origin|unsafe-eval/u)
			assert.strictEqual(page.headers.get("cache-control"), "no-store")
			assert.strictEqual(page.headers.get("referrer-policy"), "no-referrer")
			assert.include(page.headers.get("x-robots-tag") ?? "", "noindex")
			const text = yield* textOf(page)
			assert.include(text, "<title>&lt;b&gt;one&lt;/b&gt;</title>")
			assert.notInclude(text, "</style><script>")
			// of the guest's own request, only the link goes on
			assert.deepStrictEqual([...(kira.sent[0]?.headers.keys() ?? [])], [GUEST_HEADER])
			const still = yield* kira.opened((yield* shared(kira, "still")).address)
			assert.match(still.headers.get("content-security-policy") ?? "", /; sandbox$/u)
			assert.notInclude(still.headers.get("content-security-policy") ?? "", "connect-src")
		}),
	)

	it.effect(
		"tells an open page whether it has changed or been turned off, by its headers alone",
		() =>
			Effect.gen(function* () {
				const kira = setUp()
				const { address, id } = yield* shared(kira, "one")
				const page = yield* kira.opened(address)
				const mark = page.headers.get(GUEST_MARK_HEADER) ?? "none"
				assert.match(mark, /^[0-9a-f]{32}$/u)
				assert.include(yield* textOf(page), `<html lang="en" data-mark="${mark}">`)
				const markNow = (at: string) =>
					Effect.map(kira.opened(at, { method: "HEAD" }), ({ headers }) =>
						headers.get(GUEST_MARK_HEADER),
					)
				const asked = yield* kira.opened(address, { method: "HEAD" })
				assert.strictEqual(asked.headers.get(GUEST_MARK_HEADER), mark)
				assert.strictEqual(asked.headers.get("access-control-expose-headers"), GUEST_MARK_HEADER)
				assert.strictEqual(yield* textOf(asked), "")
				// two links to one design say nothing to each other's guests of being that
				assert.notStrictEqual(yield* markNow((yield* shared(kira, "one")).address), mark)
				kira.edit()
				assert.notStrictEqual(yield* markNow(address), mark)
				// the page was drawn as it was opened, and for none of those
				assert.deepStrictEqual(kira.drawn, ["one"])
				yield* kira.member("DELETE", `/api/links/${id}`)
				assert.strictEqual((yield* kira.opened(address, { method: "HEAD" })).status, 404)
				assert.strictEqual(
					(yield* kira.opened(`${address}/files/picture_one`, { method: "HEAD" })).status,
					405,
				)
			}),
	)

	it.effect("is still open to a page that asks while the workspace can't answer", () =>
		Effect.promise(async () => {
			const down = { fetch: () => Promise.resolve(new Response("", { status: 500 })) }
			const asked = { secret: "a".repeat(64), file: null }
			const address = `${DOOR}/s/${asked.secret}`
			const answer = await guest(new Request(address, { method: "HEAD" }), asked, down)
			assert.strictEqual(answer.status, 503)
		}),
	)

	it("is handed to the server in a header whose value a deployed Worker's log leaves out", () => {
		// what Cloudflare redacts by: https://developers.cloudflare.com/workers/observability/logs/workers-logs/
		assert.match(GUEST_HEADER, /auth|jwt|key|secret|token/u)
	})

	it.effect("is nothing to one who asks the server without the door's word", () =>
		Effect.gen(function* () {
			const kira = setUp()
			yield* shared(kira, "one")
			for (const path of [GUEST_ROUTE, `${GUEST_ROUTE}/files/picture_one`]) {
				const answer = yield* kira.guests(new Request(`https://kira.example${path}`))
				assert.strictEqual(answer.status, 404, path)
			}
		}),
	)

	it.effect("is a member's to make, list and turn off, and its address is said once", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const { address, id } = yield* shared(kira, "one")
			const { said } = yield* kira.member("GET", "/api/links")
			const listed = yield* Schema.decodeEffect(Schema.fromJsonString(LinksListed))(said)
			assert.deepStrictEqual(listed.offers, ["design"])
			assert.strictEqual(listed.links[0]?.id, id)
			const secret = address.slice(-64)
			assert.notInclude(said, secret)
			assert.notInclude(JSON.stringify(kira.sql.all("SELECT * FROM public_links")), secret)
			const given = { item: { kind: "design", id: "one" }, version: null, expiresAt: null }
			for (const [method, path, body] of [
				["GET", "/api/links", undefined],
				["GET", "/api/links/hides?design=one", undefined],
				["POST", "/api/links", given],
				["DELETE", `/api/links/${id}`, undefined],
				["PUT", "/api/links", { on: false }],
			] as const) {
				assert.strictEqual((yield* kira.member(method, path, body, null)).status, 401, method)
				assert.strictEqual(
					(yield* kira.member(method, path, body, "eve@example.com")).status,
					403,
					method,
				)
			}
			assert.strictEqual((yield* kira.opened(address)).status, 200)
		}),
	)
})
