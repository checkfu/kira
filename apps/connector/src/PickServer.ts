import { PICKED_HTML_MOST } from "@kira/wire/MachineApi"
import type { PickTold, PickWant } from "@kira/wire/MachineApi"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FiberMap from "effect/FiberMap"
import * as FiberSet from "effect/FiberSet"
import { randomUUID } from "node:crypto"
import { createServer, request as httpRequest } from "node:http"
import type { IncomingMessage, ServerResponse } from "node:http"
import { connect } from "node:net"
import { pipeline, Transform } from "node:stream"
import type { Duplex } from "node:stream"
import { pickScript } from "./PickScript.ts"
import { answeredWith, askedWith, unpacking } from "./Reach.ts"
import type { Listens } from "./Reach.ts"

// While its person points at an element of the app a session runs, that app is shown once more, at an
// address of its own on this computer, with the picker added to its pages. Nothing of the project is
// changed. It listens on 127.0.0.1 alone, passes on to one port of one session, and ends by itself.

/** How long one stays, whether or not anything was picked. */
const OPEN_FOR = "10 minutes"
const SCRIPT_PATH = "/.kira/pick.js"
const TAG = `<script src="${SCRIPT_PATH}"></script>`
/** How far into a page its head is looked for. */
const HEAD_WITHIN = 64 * 1024

/**
 * Where a page's first tag of a kind ends; 0 where it has none that does. The end is looked for once: if
 * the first has none, neither has any after it.
 */
const afterTag = (page: string, begins: RegExp): number => {
	const tag = begins.exec(page)
	return tag === null ? 0 : page.indexOf(">", tag.index) + 1
}
const HEAD = /<head(?=[\s>])/iu

/** Where the picker goes in a page: first in its head, before any script of the app's. */
export const placeIn = (page: string): number => {
	return (
		afterTag(page, HEAD) || afterTag(page, /<html(?=[\s>])/iu) || afterTag(page, /^\s*<!doctype/iu)
	)
}

const withPicker = (page: Buffer) => {
	// one byte a letter, so a place in the text is that place in the bytes
	const at = placeIn(page.toString("latin1"))
	return Buffer.concat([page.subarray(0, at), Buffer.from(TAG), page.subarray(at)])
}

/** Adds the picker to a page as it passes: only its start is held back. */
const adding = () => {
	let start: Buffer | undefined = Buffer.alloc(0)
	return new Transform({
		transform(more: Buffer, _, done) {
			if (start === undefined) {
				done(null, more)
				return
			}
			start = Buffer.concat([start, more])
			if (start.length >= HEAD_WITHIN || afterTag(start.toString("latin1"), HEAD) > 0) {
				const page = withPicker(start)
				start = undefined
				done(null, page)
				return
			}
			done()
		},
		flush(done) {
			done(null, start === undefined ? undefined : withPicker(start))
		},
	})
}

const listOf = (raw: ReadonlyArray<string>) =>
	Array.from(
		{ length: raw.length / 2 },
		(_, at) => [raw[at * 2] ?? "", raw[at * 2 + 1] ?? ""] as const,
	)

/** What the app is asked with: as from its own page where it comes from this one, and as it came if not. */
const passedOn = (request: IncomingMessage, port: number, own: ReadonlySet<string>) => {
	const asked = askedWith(port, listOf(request.rawHeaders))
	const { origin } = request.headers
	// another site's page asks as itself, so the app refuses it as it would without this
	if (origin !== undefined && !own.has(origin)) {
		asked["origin"] = origin
	}
	return asked
}

// one that breaks ends the other: what was sent already can't be taken back
const over = () => {}

const say = (response: ServerResponse, status: number, words: string) => {
	response.writeHead(status, { "content-type": "text/plain", "cache-control": "no-store" })
	response.end(words)
}

const passing = (
	request: IncomingMessage,
	response: ServerResponse,
	{ host, port, own }: { host: string; port: number; own: ReadonlySet<string> },
) => {
	const headers = passedOn(request, port, own)
	// the picker is for the page itself, not for what its scripts read
	const isPage =
		request.method === "GET" &&
		["document", "iframe", "frame"].includes(String(request.headers["sec-fetch-dest"]))
	if (isPage) {
		// a page answered as unchanged would be the one without the picker
		delete headers["if-none-match"]
		delete headers["if-modified-since"]
		delete headers["range"]
	}
	const asked = httpRequest(
		{ host, port, method: request.method, path: request.url, headers, agent: false },
		(answer) => {
			const packed = answer.headers["content-encoding"]
			const unpack = unpacking(packed)
			const adds =
				isPage &&
				/^text\/html\b/iu.test(answer.headers["content-type"] ?? "") &&
				(packed === undefined || packed === "identity" || unpack !== undefined)
			const kept = new Map<string, Array<string>>()
			for (const [name, value] of answeredWith(
				port,
				answer.rawHeaders,
				adds && unpack !== undefined,
			)) {
				if (
					!(adds && ["content-length", "etag", "last-modified", "cache-control"].includes(name))
				) {
					kept.set(name, [...(kept.get(name) ?? []), value])
				}
			}
			if (adds) {
				kept.set("cache-control", ["no-store"])
			}
			for (const [name, values] of kept) {
				response.setHeader(name, values.length === 1 ? (values[0] ?? "") : values)
			}
			response.writeHead(answer.statusCode ?? 502)
			if (!adds) {
				pipeline(answer, response, over)
			} else if (unpack === undefined) {
				pipeline(answer, adding(), response, over)
			} else {
				pipeline(answer, unpack(), adding(), response, over)
			}
		},
	)
	asked.on("error", () => {
		if (response.headersSent) {
			response.destroy()
		} else {
			say(response, 502, "The app did not answer.")
		}
	})
	response.on("close", () => asked.destroy())
	request.pipe(asked)
}

/** A socket of the app's: both ends are joined as they are, once the app is asked for it. */
const joining = (
	request: IncomingMessage,
	socket: Duplex,
	first: Buffer,
	{ host, port, own }: { host: string; port: number; own: ReadonlySet<string> },
) => {
	const app = connect(port, host, () => {
		const headers = {
			...passedOn(request, port, own),
			connection: "Upgrade",
			upgrade: "websocket",
		}
		const lines = Object.entries(headers).map(([name, value]) => `${name}: ${value}`)
		app.write(`GET ${request.url ?? "/"} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`)
		app.write(first)
		app.pipe(socket)
		socket.pipe(app)
	})
	for (const [one, other] of [
		[app, socket],
		[socket, app],
	] as const) {
		one.on("error", () => other.destroy())
		one.on("close", () => other.destroy())
	}
}

export const makePickServer = (listens: Listens) =>
	Effect.gen(function* () {
		const open = yield* FiberMap.make<string>()
		/** the port each session's app is shown at to pick from, while it is */
		const shownAt = new Map<string, number>()

		const serving = (
			session: string,
			{ port, to }: PickWant,
			told: Deferred.Deferred<PickTold>,
			over: Effect.Effect<unknown>,
		) =>
			Effect.gen(function* () {
				const run = yield* FiberSet.makeRuntime()
				const token = randomUUID()
				const script = pickScript({ token, to, most: PICKED_HTML_MOST })
				const sockets = new Set<Duplex>()
				/** the names this is asked by; another name leading here is another site's doing */
				const names = new Set<string>()
				const own = new Set<string>()
				const found = (then: (host: string | undefined) => void) =>
					void run(Effect.map(listens(session, port, true), then))
				const server = createServer((request, response) => {
					if (!names.has(request.headers.host ?? "")) {
						say(response, 403, "This address is for kira's own page.")
					} else if (request.url === SCRIPT_PATH) {
						response.writeHead(200, {
							"content-type": "text/javascript; charset=utf-8",
							"cache-control": "no-store",
							"cross-origin-resource-policy": "same-origin",
						})
						response.end(script)
					} else {
						found((host) =>
							host === undefined
								? say(
										response,
										502,
										"The app is not running on that port, or another program there has the same one.",
									)
								: passing(request, response, { host, port, own }),
						)
					}
				})
				server.on("upgrade", (request, socket, first) => {
					sockets.add(socket)
					socket.on("close", () => sockets.delete(socket))
					socket.on("error", () => socket.destroy())
					found((host) =>
						host === undefined || !names.has(request.headers.host ?? "")
							? socket.destroy()
							: joining(request, socket, first, { host, port, own }),
					)
				})
				yield* Effect.addFinalizer(() =>
					Effect.sync(() => {
						for (const socket of sockets) {
							socket.destroy()
						}
						server.closeAllConnections()
						server.close()
					}),
				)
				const at = yield* Effect.callback<number | undefined>((resume) => {
					server.once("error", () => resume(Effect.undefined))
					server.listen(0, "127.0.0.1", () => {
						const address = server.address()
						resume(
							Effect.succeed(
								address === null || typeof address === "string" ? undefined : address.port,
							),
						)
					})
				})
				if (at === undefined) {
					return
				}
				for (const name of ["localhost", "127.0.0.1"]) {
					names.add(`${name}:${at}`)
					own.add(`http://${name}:${at}`)
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => void shownAt.set(session, at)),
					() =>
						Effect.sync(() => {
							// the one that took this one's place may have said its own already
							if (shownAt.get(session) === at) {
								shownAt.delete(session)
							}
						}),
				)
				yield* Deferred.succeed(told, { _tag: "Picking", port: at, token, relayed: true })
				yield* Effect.timeoutOption(over, OPEN_FOR)
			}).pipe(Effect.scoped, Effect.ensuring(Deferred.succeed(told, { _tag: "Gone" })))

		/** Shows a session's app with the picker in it. The one it was shown at before is closed. */
		const pick = (
			session: string,
			want: PickWant,
			over: Effect.Effect<unknown>,
		): Effect.Effect<PickTold> =>
			Effect.gen(function* () {
				if ((yield* listens(session, want.port, true)) === undefined) {
					return { _tag: "Gone" } as const
				}
				const told = yield* Deferred.make<PickTold>()
				yield* FiberMap.run(open, session, serving(session, want, told, over))
				return yield* Deferred.await(told)
			})
		return {
			pick,
			/**
			 * Where kira may reach for a session: what its run listens on, and where its app is shown
			 * to pick from.
			 */
			listens: ((session, port, picked) =>
				picked && shownAt.get(session) === port
					? Effect.succeed("127.0.0.1")
					: listens(session, port, picked)) satisfies Listens,
		}
	})
