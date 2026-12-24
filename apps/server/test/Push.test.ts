import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { InFront } from "@kira/board/Push"
import { person } from "@kira/board/Values"
import { isPushAddress, PushListed } from "@kira/wire/PushApi"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { Base64Url } from "effect/encoding"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makePushRoutes } from "../src/PushRoutes.ts"
import { makePushTending } from "../src/PushTending.ts"
import { makeSealing } from "../src/Sealing.ts"
import { makePushKeys, PUSH_BYTES, sealedFor } from "../src/WebPush.ts"
import { answeredBy } from "./Calls.ts"

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const KEY = Redacted.make("ab".repeat(32))
const OTHER_KEY = Redacted.make("cd".repeat(32))
const CURVE = { name: "ECDH", namedCurve: "P-256" }
const bytes = (text: string) => new Uint8Array(Result.getOrThrow(Base64Url.decode(text)))

/** What a push says, as the device's own worker reads it. */
const Said = Schema.Struct({
	badge: Schema.Int,
	close: Schema.Array(Schema.String),
	notice: Schema.optionalKey(
		Schema.Struct({
			tag: Schema.String,
			title: Schema.String,
			body: Schema.String,
			path: Schema.String,
			answers: Schema.NullOr(Schema.String),
		}),
	),
})

/** A browser: the pair and secret its subscription gives out, and what opens a push sent to it. */
const browser = async (endpoint: string) => {
	const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"])
	const p256dh = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))
	const auth = crypto.getRandomValues(new Uint8Array(16))
	const derive = async (secret: BufferSource, salt: BufferSource, info: BufferSource, n: number) =>
		new Uint8Array(
			await crypto.subtle.deriveBits(
				{ name: "HKDF", hash: "SHA-256", salt, info },
				await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]),
				n * 8,
			),
		)
	const text = (words: string) => new TextEncoder().encode(words)
	return {
		given: { endpoint, p256dh: Base64Url.encode(p256dh), auth: Base64Url.encode(auth) },
		open: async (body: Uint8Array<ArrayBuffer>): Promise<typeof Said.Type> => {
			const [salt, theirs, sealed] = [body.slice(0, 16), body.slice(21, 86), body.slice(86)]
			const shared = await crypto.subtle.deriveBits(
				{ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, CURVE, false, []) },
				pair.privateKey,
				256,
			)
			const info = new Uint8Array([...text("WebPush: info\0"), ...p256dh, ...theirs])
			const material = await derive(shared, auth, info, 32)
			const key = await derive(material, salt, text("Content-Encoding: aes128gcm\0"), 16)
			const iv = await derive(material, salt, text("Content-Encoding: nonce\0"), 12)
			const opened = new Uint8Array(
				await crypto.subtle.decrypt(
					{ name: "AES-GCM", iv },
					await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]),
					sealed,
				),
			)
			return Schema.decodeSync(Schema.fromJsonString(Said))(
				new TextDecoder().decode(opened.slice(0, -1)),
			)
		},
	}
}

type Browser = Awaited<ReturnType<typeof browser>>

const PHONE = "https://web.push.apple.com/phone"
const LAPTOP = "https://fcm.googleapis.com/fcm/send/laptop"

const setUp = (sql = memory(), key = KEY) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	if (!board.people.member(BEA)) {
		board.people.invite(BEA, person(ADA, 1))
		board.people.join(BEA, "Bea", person(BEA, 1))
	}
	const sent: Array<{
		readonly url: string
		readonly headers: Readonly<Record<string, string>>
		readonly body: Uint8Array<ArrayBuffer>
	}> = []
	const answers = { status: 201 }
	const front: Array<InFront> = []
	const web = HttpClient.make((request, url) =>
		Effect.sync(() => {
			const body = request.body._tag === "Uint8Array" ? request.body.body : new Uint8Array()
			sent.push({ url: url.href, headers: request.headers, body: new Uint8Array(body) })
			return HttpClientResponse.fromWeb(request, new Response(null, { status: answers.status }))
		}),
	)
	const pushes = makePushTending(
		board,
		makeSealing(board, key),
		web,
		() => front,
		(work) => work,
	)
	return { sql, board, sent, answers, front, pushes, routes: makePushRoutes(board, pushes.keys) }
}
type SetUp = ReturnType<typeof setUp>

const asked = (
	{ routes }: Pick<SetUp, "routes">,
	who: string | null,
	method: string,
	path: string,
	body?: unknown,
) =>
	Effect.gen(function* () {
		const answer = yield* answeredBy(
			yield* routes,
			new Request(`http://kira${path}`, {
				method,
				headers: {
					...(who === null ? {} : { [ACTOR_HEADER]: who }),
					...(body === undefined ? {} : { "content-type": "application/json" }),
				},
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
			}),
		)
		const response = HttpServerResponse.toWeb(Option.getOrThrow(answer))
		return { status: response.status, said: yield* Effect.promise(() => response.text()) }
	})

const on = (kira: SetUp, who: string, given: Browser["given"], details = false) =>
	asked(kira, who, "PUT", "/api/push/devices", { ...given, label: "A browser", details })
const ask = (kira: SetUp, id: string) =>
	kira.board.approvals.ask(
		{
			id,
			bot: `agent_${"c".repeat(32)}`,
			for: ADA,
			day: "2026-12-24",
			why: "It archives more than 20 in a day.",
			held: { command: "IssueArchive", input: `{"issue":"${id}"}`, key: id },
			shown: "IssueArchive\nissue: KIR-1",
		},
		1,
	)

describe("a push", () => {
	it("is sealed as the standard's own example is", async () => {
		// RFC 8291, section 5
		const publicKey = bytes(
			"BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
		)
		const privateKey = await crypto.subtle.importKey(
			"jwk",
			{
				kty: "EC",
				crv: "P-256",
				x: Base64Url.encode(publicKey.slice(1, 33)),
				y: Base64Url.encode(publicKey.slice(33)),
				d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
			},
			CURVE,
			false,
			["deriveBits"],
		)
		const sealed = await sealedFor(
			{
				p256dh:
					"BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
				auth: "BTBZMqHH6r4Tts7J_aSIgg",
			},
			new TextEncoder().encode("When I grow up, I want to be a watermelon"),
			{ publicKey, privateKey, salt: bytes("DGv6ra1nlYgDCS1FRnbzlw") },
		)
		assert.strictEqual(
			Base64Url.encode(sealed),
			"DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
		)
		assert.isAtMost(PUSH_BYTES + 103, 4096)
	})

	it.effect("reaches each device of its person, opened and signed for it alone", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const phone = yield* Effect.promise(() => browser(PHONE))
			const laptop = yield* Effect.promise(() => browser(LAPTOP))
			assert.strictEqual((yield* on(kira, ADA, phone.given)).status, 200)
			assert.strictEqual((yield* on(kira, ADA, laptop.given)).status, 200)
			ask(kira, "appr_1")
			yield* kira.pushes.tend
			assert.sameMembers(
				kira.sent.map(({ url }) => url),
				[PHONE, LAPTOP],
			)
			const toPhone = kira.sent.find(({ url }) => url === PHONE)
			assert.deepStrictEqual(
				yield* Effect.promise(() => phone.open(toPhone?.body ?? new Uint8Array())),
				{
					badge: 1,
					close: [],
					notice: {
						tag: "approval:appr_1",
						title: "An agent needs your answer",
						body: "",
						path: "/inbox/approval/appr_1",
						answers: null,
					},
				},
			)
			// the signature is by the key the page was given to subscribe with
			const [, token = "", key = ""] =
				/^vapid t=([^,]+), k=(.+)$/u.exec(toPhone?.headers["authorization"] ?? "") ?? []
			const { said } = yield* asked(kira, ADA, "GET", "/api/push")
			assert.strictEqual(
				(yield* Schema.decodeEffect(Schema.fromJsonString(PushListed))(said)).publicKey,
				key,
			)
			const [header = "", claims = "", signature = ""] = token.split(".")
			assert.isTrue(
				yield* Effect.promise(async () =>
					crypto.subtle.verify(
						{ name: "ECDSA", hash: "SHA-256" },
						await crypto.subtle.importKey(
							"raw",
							bytes(key),
							{ name: "ECDSA", namedCurve: "P-256" },
							false,
							["verify"],
						),
						bytes(signature),
						new TextEncoder().encode(`${header}.${claims}`),
					),
				),
			)
			assert.include(new TextDecoder().decode(bytes(claims)), '"aud":"https://web.push.apple.com"')
			// sent once
			yield* kira.pushes.tend
			assert.lengthOf(kira.sent, 2)
		}),
	)

	it.effect(
		"that a service refuses undoes nothing, and is due again; a device that is gone is let go",
		() =>
			Effect.gen(function* () {
				const kira = setUp()
				const phone = yield* Effect.promise(() => browser(PHONE))
				yield* on(kira, ADA, phone.given)
				ask(kira, "appr_1")
				kira.answers.status = 503
				yield* kira.pushes.tend
				assert.strictEqual(kira.board.approvals.get("appr_1")?.state, "asked")
				// tried again in a minute, and not before
				assert.strictEqual(yield* kira.pushes.clock.nextDue(0), 60_000)
				yield* kira.pushes.tend
				assert.lengthOf(kira.sent, 1)
				yield* TestClock.adjust("1 minute")
				kira.answers.status = 410
				yield* kira.pushes.tend
				assert.lengthOf(kira.sent, 2)
				assert.isFalse(kira.board.push.any())
			}),
	)

	it.effect("takes down what is answered, and shows a phone's service nothing silent", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const phone = yield* Effect.promise(() => browser(PHONE))
			const laptop = yield* Effect.promise(() => browser(LAPTOP))
			yield* on(kira, ADA, phone.given)
			yield* on(kira, ADA, laptop.given)
			ask(kira, "appr_1")
			yield* kira.pushes.tend
			kira.board.approvals.settle("appr_1", "denied", ADA, 2, null)
			kira.sent.length = 0
			yield* kira.pushes.tend
			assert.deepStrictEqual(
				kira.sent.map(({ url }) => url),
				[LAPTOP],
			)
			assert.deepStrictEqual(
				yield* Effect.promise(() => laptop.open(kira.sent[0]?.body ?? new Uint8Array())),
				{ badge: 0, close: ["approval:appr_1"] },
			)
			assert.isNull(yield* kira.pushes.clock.nextDue(0))
			// the phone hears of it with its next notice
			ask(kira, "appr_2")
			yield* kira.pushes.tend
			const next = kira.sent.find(({ url }) => url === PHONE)
			const opened = yield* Effect.promise(() => phone.open(next?.body ?? new Uint8Array()))
			assert.deepStrictEqual(opened.close, ["approval:appr_1"])
		}),
	)
})

describe("turning notices on", () => {
	it("takes only an address of a browser's push service, so the server is sent nowhere else", () => {
		for (const good of [PHONE, LAPTOP, "https://updates.push.services.mozilla.com/wpush/v2/x"]) {
			assert.isTrue(isPushAddress(good), good)
		}
		for (const bad of [
			"http://fcm.googleapis.com/x",
			"https://fcm.googleapis.com:8443/x",
			"https://fcm.googleapis.com.evil.example/x",
			"https://evilpush.apple.com/x",
			"https://a@fcm.googleapis.com/x",
			"https://169.254.169.254/latest",
			"https://localhost/x",
			"not an address",
		]) {
			assert.isFalse(isPushAddress(bad), bad)
		}
	})

	it.effect("is refused for any other address, a stranger, and somebody signed out", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const { given } = yield* Effect.promise(() => browser("https://evil.example/x"))
			// the platform answers a payload that is not what the contract says with a 400
			const refused = yield* Effect.exit(on(kira, ADA, given))
			assert.isTrue(Exit.isFailure(refused))
			const good = yield* Effect.promise(() => browser(PHONE))
			assert.strictEqual((yield* on(kira, "eve@example.com", good.given)).status, 403)
			assert.strictEqual((yield* asked(kira, null, "GET", "/api/push")).status, 401)
			assert.isFalse(kira.board.push.any())
		}),
	)

	it.effect("shows and turns off one's own devices alone, and never says a key or an address", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const phone = yield* Effect.promise(() => browser(PHONE))
			const { said } = yield* on(kira, ADA, phone.given)
			const { id } = yield* Schema.decodeEffect(
				Schema.fromJsonString(Schema.Struct({ id: Schema.String })),
			)(said)
			const mine = (yield* asked(kira, ADA, "GET", "/api/push")).said
			for (const secret of [PHONE, phone.given.p256dh, phone.given.auth, "privateKey", '"d"']) {
				assert.notInclude(mine, secret)
			}
			assert.notInclude((yield* asked(kira, BEA, "GET", "/api/push")).said, id)
			assert.strictEqual((yield* asked(kira, BEA, "DELETE", `/api/push/devices/${id}`)).status, 404)
			assert.isTrue(kira.board.push.any())
			assert.strictEqual((yield* asked(kira, ADA, "DELETE", `/api/push/devices/${id}`)).status, 200)
			assert.isFalse(kira.board.push.any())
		}),
	)
})

describe("a sealed secret", () => {
	it.effect("is nowhere in the database as it is, and opens under its own name and key alone", () =>
		Effect.gen(function* () {
			const { sql, board } = setUp()
			const sealing = makeSealing(board, KEY)
			yield* sealing?.keep("push_keys", "the-value-itself") ?? Effect.void
			assert.strictEqual(
				yield* sealing?.read("push_keys") ?? Effect.succeed(""),
				"the-value-itself",
			)
			assert.notInclude(JSON.stringify(sql.all("SELECT * FROM workspace_secrets")), "the-value")
			const other = makeSealing(board, OTHER_KEY)
			assert.isUndefined(yield* other?.read("push_keys") ?? Effect.succeed(""))
			assert.isUndefined(makeSealing(board, Redacted.make("short")))
			assert.isUndefined(makeSealing(board, undefined))
		}),
	)

	it.effect(
		"this deployment cannot open is made anew, and the devices under it subscribe again",
		() =>
			Effect.gen(function* () {
				const kira = setUp()
				const phone = yield* Effect.promise(() => browser(PHONE))
				yield* on(kira, ADA, phone.given)
				const first = yield* kira.pushes.keys
				const moved = setUp(kira.sql, OTHER_KEY)
				// nothing can be sent under a pair that does not open, so the alarm is not kept for it
				ask(moved, "appr_1")
				assert.isTrue(moved.board.push.due(0, () => []).length > 0)
				assert.isNull(yield* moved.pushes.clock.nextDue(0))
				const second = yield* moved.pushes.keys
				assert.isDefined(second)
				assert.notStrictEqual(second?.publicKey, first?.publicKey)
				assert.isFalse(moved.board.push.any())
				// and is the same from then on
				assert.strictEqual((yield* moved.pushes.keys)?.publicKey, second?.publicKey)
			}),
	)

	it.effect("cannot be kept without a key, and the screens are told so", () =>
		Effect.gen(function* () {
			const kira = setUp(memory(), Redacted.make(""))
			assert.include((yield* asked(kira, ADA, "GET", "/api/push")).said, '"publicKey":null')
			const phone = yield* Effect.promise(() => browser(PHONE))
			assert.strictEqual((yield* on(kira, ADA, phone.given)).status, 501)
		}),
	)

	it("makes a new pair each time one is asked of it", async () => {
		const [one, other] = await Promise.all([
			Effect.runPromise(makePushKeys),
			Effect.runPromise(makePushKeys),
		])
		assert.notStrictEqual(one.publicKey, other.publicKey)
	})
})
