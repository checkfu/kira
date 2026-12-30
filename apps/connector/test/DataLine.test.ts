import { NodeServices } from "@effect/platform-node"
import { layerWebSocketConstructor, WebSocketServer } from "@effect/platform-node/NodeWS"
import { assert, describe, it } from "@effect/vitest"
import { packFrame, readFrame, WINDOW } from "@kira/wire/DataLine"
import type { Open } from "@kira/wire/DataLine"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import { WebSocketConstructor } from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import { createServer } from "node:http"
import type { RequestListener } from "node:http"
import { gzipSync } from "node:zlib"
import { makeChannels } from "../../server/src/Channels.ts"
import type { ChannelSocket } from "../../server/src/Channels.ts"
import { Broken, serveChannels } from "../src/DataLine.ts"
import { answeredWith, askedWith, reaching } from "../src/Reach.ts"

// A machine's data line from end to end: kira's side of it (apps/server/src/Channels.ts), this
// connector's, and a real app on a port of this computer.

/** Longer than any of this takes. */
const SOON = "10 seconds"

/** An app on a port of its own, until the test is over. */
const app = (listener: RequestListener) =>
	Effect.acquireRelease(
		Effect.callback<{ readonly port: number; readonly server: ReturnType<typeof createServer> }>(
			(resume) => {
				const server = createServer(listener)
				server.listen(0, "127.0.0.1", () => {
					const address = server.address()
					resume(
						typeof address === "object" && address !== null
							? Effect.succeed({ port: address.port, server })
							: Effect.die("no port"),
					)
				})
			},
		),
		({ server }) =>
			Effect.sync(() => {
				server.closeAllConnections()
				server.close()
			}),
	)

/** Both ends of a line, joined; the app of session "s1" is reached on `port` alone. */
const joined = (port: number) =>
	Effect.gen(function* () {
		const connect = yield* WebSocketConstructor
		const toMachine = yield* Queue.unbounded<string | Uint8Array, Cause.Done>()
		/** how much of an app's answer kira was sent */
		let passed = 0
		const sockets: Array<ChannelSocket> = []
		const channels = makeChannels(
			{
				data: () => ({
					send: (message) => void Queue.offerUnsafe(toMachine, message),
					close: () => void Queue.endUnsafe(toMachine),
				}),
				sockets: () => sockets,
			},
			7,
		)
		yield* Effect.forkScoped(
			serveChannels(
				{
					incoming: Stream.fromQueue(toMachine),
					send: (message) =>
						Effect.sync(() => {
							const frame = typeof message === "string" ? undefined : readFrame(message)?.frame
							passed += frame?._tag === "Bytes" ? frame.bytes.length : 0
							channels.lineSaid(message)
						}),
				},
				reaching(
					(session, asked, picked) =>
						Effect.succeed(session === "s1" && asked === port && !picked ? "127.0.0.1" : undefined),
					connect,
					(session, channel) =>
						session === "s1"
							? Effect.andThen(
									channel.opened({ _tag: "Socket", protocol: "" }),
									Stream.runForEach(channel.incoming, (words) => channel.send(`heard ${words}`)),
								)
							: Effect.fail(new Broken({ message: "This session has no browser here" })),
				),
			),
		)
		const request = (
			more: Partial<Extract<Open, { _tag: "Request" }>> = {},
			body: string | null = null,
		) =>
			Effect.promise((signal) =>
				channels.request(
					{
						_tag: "Request",
						session: "s1",
						port,
						picked: false,
						method: body === null ? "GET" : "POST",
						path: "/",
						headers: [],
						...more,
					},
					null,
					body === null ? null : new Blob([body]).stream(),
					signal,
				),
			).pipe(Effect.timeout(SOON))
		return { channels, request, sockets, passed: () => passed }
	})

const refusal = (work: Promise<unknown>) =>
	Effect.promise(() =>
		work.then(
			() => "",
			(error: unknown) => (error instanceof Error ? error.message : String(error)),
		),
	).pipe(Effect.timeout(SOON))

const tested = <E, R>(work: Effect.Effect<void, E, R>) =>
	work.pipe(Effect.scoped, Effect.provide([NodeServices.layer, layerWebSocketConstructor]))

describe("a machine's data line", () => {
	it.live("shows the browser of the session kira names, and no other", () =>
		Effect.gen(function* () {
			const { channels, sockets } = yield* joined(1)
			const signal = yield* Effect.abortSignal
			assert.strictEqual(
				yield* refusal(channels.socket({ _tag: "Browser", session: "s2" }, null, signal)),
				"This session has no browser here",
			)
			const { channel, made } = yield* Effect.promise(() =>
				channels.socket({ _tag: "Browser", session: "s1" }, null, signal),
			).pipe(Effect.timeout(SOON))
			const heard = yield* Queue.unbounded<string | Uint8Array>()
			const page: ChannelSocket = {
				channel,
				send: (message) => void Queue.offerUnsafe(heard, message),
				close: (_code, reason) => void Queue.offerUnsafe(heard, reason),
			}
			sockets.push(page)
			made()
			channels.socketSaid(page, "Take")
			assert.strictEqual(yield* Queue.take(heard).pipe(Effect.timeout(SOON)), "heard Take")
			// as when its session is archived, or its person may only look from now on (MachineTending.ts)
			channels.drop("Access to this changed")
			assert.strictEqual(
				yield* Queue.take(heard).pipe(Effect.timeout(SOON)),
				"Access to this changed",
			)
		}).pipe(tested),
	)

	it.live("ends the lines it is told to, on both sides, and no other", () =>
		Effect.gen(function* () {
			const started = Promise.withResolvers<void>()
			const left = Promise.withResolvers<void>()
			const { port } = yield* app((_, response) => {
				response.write("a word")
				response.on("close", () => left.resolve())
				started.resolve()
			})
			const { channels, sockets } = yield* joined(port)
			const signal = yield* Effect.abortSignal
			const watching = (person: string) =>
				Effect.gen(function* () {
					const { channel, made } = yield* Effect.promise(() =>
						channels.socket(
							{ _tag: "Browser", session: "s1" },
							{ _tag: "Owner", session: "s1", person },
							signal,
						),
					)
					const heard = yield* Queue.unbounded<string | Uint8Array>()
					const page: ChannelSocket = {
						channel,
						send: (message) => void Queue.offerUnsafe(heard, message),
						close: (_code, reason) => void Queue.offerUnsafe(heard, reason),
					}
					sockets.push(page)
					made()
					return { page, heard }
				})
			const gone = yield* watching("ben@example.com")
			const stays = yield* watching("ada@example.com")
			const holder = { _tag: "Owner", session: "s1", person: "ben@example.com" } as const
			// an answer that never ends by itself is held by whoever asked, for as long as it goes
			const answer = yield* Effect.promise(() =>
				channels.request(
					{
						_tag: "Request",
						session: "s1",
						port,
						picked: false,
						method: "GET",
						path: "/",
						headers: [],
					},
					holder,
					null,
					signal,
				),
			)
			yield* Effect.promise(() => started.promise)
			const [asked, ...more] = channels.holding()
			assert.deepStrictEqual(asked?.holder, holder)
			assert.lengthOf(more, 0)
			channels.end(new Set([gone.page.channel, asked?.channel ?? -1]), "Access to this changed")
			assert.strictEqual(yield* Queue.take(gone.heard), "Access to this changed")
			assert.strictEqual(yield* refusal(new Response(answer.body).text()), "Access to this changed")
			// the app is let go of too, not only its reader
			yield* Effect.promise(() => left.promise)
			assert.lengthOf(channels.holding(), 0)
			channels.socketSaid(stays.page, "Take")
			assert.strictEqual(yield* Queue.take(stays.heard), "heard Take")
		}).pipe(tested, Effect.timeout(SOON)),
	)

	it.live("passes a request to the app a session runs, and its answer back", () =>
		Effect.gen(function* () {
			const { port } = yield* app((request, response) => {
				let said = ""
				request.on("data", (more) => {
					said += String(more)
				})
				request.on("end", () => {
					response.writeHead(201, [
						["set-cookie", "a=1"],
						["set-cookie", "b=2"],
						["location", `http://localhost:${port}/next?x=1`],
					])
					response.end(`${request.method} ${request.url} ${request.headers.host} ${said}`)
				})
			})
			const { request } = yield* joined(port)
			const { response, body } = yield* request({ path: "/a?b=c" }, "hello")
			assert.strictEqual(response.status, 201)
			assert.deepStrictEqual(
				response.headers.filter(([name]) => name === "set-cookie" || name === "location"),
				[
					["set-cookie", "a=1"],
					["set-cookie", "b=2"],
					["location", "/next?x=1"],
				],
			)
			const text = yield* Effect.promise(() => new Response(body).text())
			assert.strictEqual(text, `POST /a?b=c localhost:${port} hello`)
		}).pipe(tested),
	)

	it.live("refuses a port that is not the session's, and another session", () =>
		Effect.gen(function* () {
			let asked = 0
			const { port } = yield* app((_, response) => {
				asked += 1
				response.end()
			})
			const { channels } = yield* joined(port)
			const open = {
				_tag: "Request",
				session: "s1",
				port,
				picked: false,
				method: "GET",
				path: "/",
				headers: [],
			} as const
			const signal = yield* Effect.abortSignal
			for (const other of [{ port: port + 1 }, { session: "s2" }]) {
				assert.strictEqual(
					yield* refusal(channels.request({ ...open, ...other }, null, null, signal)),
					"The app is not running on that port, or another program there has the same one",
				)
			}
			assert.strictEqual(asked, 0)
		}).pipe(tested),
	)

	it.live("sends no more of a large answer than its reader took, and delays no other", () =>
		Effect.gen(function* () {
			const size = WINDOW * 4
			const { port } = yield* app((request, response) => {
				response.end(request.url === "/large" ? Buffer.alloc(size, 1) : "small")
			})
			const { passed, request } = yield* joined(port)
			const large = yield* request({ path: "/large" })
			// nobody reads it yet: another request is answered all the same
			const small = yield* request()
			assert.strictEqual(yield* Effect.promise(() => new Response(small.body).text()), "small")
			yield* Effect.sleep("200 millis")
			assert.isAtMost(passed(), WINDOW * 2)
			const read = yield* Effect.promise(() => new Response(large.body).arrayBuffer())
			assert.strictEqual(read.byteLength, size)
		}).pipe(tested),
	)

	it.live("stops asking the app once nobody reads its answer", () =>
		Effect.gen(function* () {
			const left = Promise.withResolvers<void>()
			const { port } = yield* app((_, response) => {
				response.write("first")
				response.on("close", () => left.resolve())
			})
			const { request } = yield* joined(port)
			const { body } = yield* request()
			yield* Effect.promise(() => body.cancel())
			yield* Effect.promise(() => left.promise).pipe(Effect.timeout(SOON))
		}).pipe(tested),
	)

	it.live("tells a reader that an answer was cut short, and that a line went", () =>
		Effect.gen(function* () {
			const { port } = yield* app((request, response) => {
				response.writeHead(200, { "content-length": "100" })
				response.write("part")
				if (request.url === "/cut") {
					setTimeout(() => response.destroy(), 50)
				}
			})
			const { channels, request } = yield* joined(port)
			const cut = yield* request({ path: "/cut" })
			assert.notStrictEqual(yield* refusal(new Response(cut.body).text()), "")
			const waiting = yield* request()
			const reading = new Response(waiting.body).text()
			channels.lineLeft()
			assert.strictEqual(yield* refusal(reading), "The machine's line went")
		}).pipe(tested),
	)

	it.live("unpacks an answer the app packed all the same", () =>
		Effect.gen(function* () {
			const { port } = yield* app((_, response) => {
				response.writeHead(200, { "content-encoding": "gzip" })
				response.end(gzipSync("unpacked"))
			})
			const { request } = yield* joined(port)
			const { response, body } = yield* request()
			assert.isUndefined(response.headers.find(([name]) => name === "content-encoding"))
			assert.strictEqual(yield* Effect.promise(() => new Response(body).text()), "unpacked")
		}).pipe(tested),
	)

	it.live("passes a WebSocket on, with what the app says before the page's is made", () =>
		Effect.gen(function* () {
			const { port, server } = yield* app((_, response) => response.end())
			const live = new WebSocketServer({ server, handleProtocols: () => "second" })
			live.on("connection", (socket) => {
				socket.send("welcome")
				socket.on("message", (data, isBinary) => {
					socket.send(isBinary ? data : `echo ${String(data)}`)
				})
			})
			const { channels, sockets } = yield* joined(port)
			const opened = yield* Effect.promise((signal) =>
				channels.socket(
					{
						_tag: "Socket",
						session: "s1",
						port,
						picked: false,
						path: "/live",
						headers: [],
						protocols: ["first", "second"],
					},
					null,
					signal,
				),
			).pipe(Effect.timeout(SOON))
			assert.strictEqual(opened.protocol, "second")
			yield* Effect.sleep("100 millis")
			const heard = yield* Queue.unbounded<string | Uint8Array>()
			const closed = Promise.withResolvers<number>()
			const page: ChannelSocket = {
				channel: opened.channel,
				send: (message) =>
					void Queue.offerUnsafe(heard, typeof message === "string" ? message : message.slice()),
				close: (code) => closed.resolve(code),
			}
			sockets.push(page)
			opened.made()
			assert.strictEqual(yield* Queue.take(heard), "welcome")
			channels.socketSaid(page, "hi")
			assert.strictEqual(yield* Queue.take(heard), "echo hi")
			channels.socketSaid(page, new Uint8Array([1, 2]))
			const bytes = yield* Queue.take(heard)
			assert.deepStrictEqual(typeof bytes === "string" ? bytes : Array.from(bytes), [1, 2])
			for (const socket of live.clients) {
				socket.close(1000)
			}
			assert.strictEqual(yield* Effect.promise(() => closed.promise), 1000)
		}).pipe(tested, Effect.timeout("20 seconds")),
	)
})

describe("what passes between a reader's browser and the app", () => {
	it("tells the app nothing of kira's, and gives it the address it knows itself by", () => {
		assert.deepStrictEqual(
			askedWith(39_400, [
				["Host", "39400-abc.preview.example"],
				["Cookie", "__Host-kira-preview=secret; theme=dark"],
				["Origin", "https://39400-abc.preview.example"],
				["Referer", "https://39400-abc.preview.example/login?token=1"],
				["X-Kira-Actor", "ada@example.com"],
				["CF-Connecting-IP", "192.0.2.1"],
				["Connection", "keep-alive"],
				["Accept-Encoding", "br"],
				["Authorization", "Bearer the-app's-own"],
			]),
			{
				cookie: "theme=dark",
				origin: "http://localhost:39400",
				referer: "http://localhost:39400/login",
				authorization: "Bearer the-app's-own",
				host: "localhost:39400",
				"accept-encoding": "identity",
			},
		)
	})

	it("leaves an address that is not the app's as it is", () => {
		assert.deepStrictEqual(
			answeredWith(39_400, ["Location", "https://example.com/in", "Connection", "close"], false),
			[["location", "https://example.com/in"]],
		)
	})

	it("keeps an address of the app's own on it, though its path looks like another", () => {
		for (const [to, sent] of [
			["http://localhost:39400//evil.example/x?y=1", "/.//evil.example/x?y=1"],
			[String.raw`http://127.0.0.1:39400/\\evil.example`, "/.///evil.example"],
		] as const) {
			const [[, location] = ["", ""]] = answeredWith(39_400, ["Location", to], false)
			assert.strictEqual(location, sent)
			assert.strictEqual(new URL(location, "https://a.example").origin, "https://a.example")
		}
	})
})

it("passes a leading U+FEFF to the page and returns all six bytes of credit", () => {
	const sent: Array<string | Uint8Array> = []
	const replies: Array<Uint8Array> = []
	const channels = makeChannels(
		{
			data: () => ({ send: (message) => replies.push(message), close: () => assert.fail() }),
			sockets: () => [
				{ channel: 3, send: (message) => sent.push(message), close: () => assert.fail() },
			],
		},
		0,
	)
	const text = "\uFEFFabc"
	channels.lineSaid(packFrame(3, { _tag: "Text", text }))
	assert.deepStrictEqual(sent, [text])
	assert.deepStrictEqual(replies, [packFrame(3, { _tag: "More", bytes: 6 })])
})

it("reads back each frame, and knows the channel of one it can't read", () => {
	const bytes = new Uint8Array([0, 255])
	for (const frame of [
		{ _tag: "Text", text: "é" },
		{ _tag: "Bytes", bytes },
		{ _tag: "End" },
		{ _tag: "Close", reason: "why" },
		{ _tag: "More", bytes: 12 },
		{ _tag: "Opened", opened: { _tag: "Socket", protocol: "" } },
	] as const) {
		assert.deepStrictEqual(readFrame(packFrame(4_000_000_000, frame)), {
			channel: 4_000_000_000,
			frame,
		})
	}
	const newer = packFrame(3, { _tag: "End" })
	newer[4] = 200
	assert.deepStrictEqual(readFrame(newer), { channel: 3, frame: undefined })
	assert.isUndefined(readFrame(new Uint8Array([1, 2])))
})
