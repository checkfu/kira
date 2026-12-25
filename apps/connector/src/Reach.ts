import { PREVIEW_COOKIE, RESPONSE_MOST } from "@kira/wire/DataLine"
import type { HeaderList, Open } from "@kira/wire/DataLine"
import * as Effect from "effect/Effect"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import { request as httpRequest } from "node:http"
import type { ClientRequest, IncomingMessage } from "node:http"
import type { Duplex } from "node:stream"
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib"
import { Broken, inChunks } from "./DataLine.ts"
import type { Channel, Serve } from "./DataLine.ts"
import type { Browsers } from "./Browsers.ts"

// Opening the app a session runs, for kira to pass on: one request, or one WebSocket, to a port of
// this computer that the session's own run listens on (RunScripts.ts says which). It asks as a browser
// on this computer would, and never goes where an answer sends it: that is for the reader's browser.

/**
 * Where a session's run listens on a port, for kira to reach: nothing where it may not, or where what
 * answers could be another program's.
 */
export type Listens = (
	session: string,
	port: number,
	/** its owner opened this port, one not kept for the session */
	picked: boolean,
) => Effect.Effect<string | undefined>

/** The headers of one hop, which the next makes for itself (RFC 9110, 7.6.1). */
const HOP = new Set([
	"connection",
	"expect",
	"keep-alive",
	"proxy-connection",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
])
/** What is said of the way here, or is between kira and its reader: the app is told none of it. */
const OURS = /^(?:x-kira-|cf-|x-forwarded-|x-real-ip$|cdn-loop$|true-client-ip$|forwarded$)/u

const homeOf = (port: number) => `localhost:${port}`

/** What the app is asked with: what the reader's browser sent, less what is kira's own. */
export const askedWith = (port: number, headers: HeaderList): Record<string, string> => {
	const asked: Record<string, string> = {}
	for (const [name, value] of headers) {
		const lower = name.toLowerCase()
		if (HOP.has(lower) || OURS.test(lower) || lower === "host" || lower === "accept-encoding") {
			continue
		}
		if (lower === "cookie") {
			const theirs = value
				.split(";")
				.map((each) => each.trim())
				.filter((each) => each !== "" && !each.startsWith(`${PREVIEW_COOKIE}=`))
				.join("; ")
			if (theirs !== "") {
				asked[lower] = theirs
			}
		} else if (lower === "origin") {
			// the app checks it against its own address, which kira's preview address is not
			asked[lower] = value === "null" ? value : `http://${homeOf(port)}`
		} else if (lower === "referer") {
			const path = URL.canParse(value) ? new URL(value).pathname : "/"
			asked[lower] = `http://${homeOf(port)}${path}`
		} else {
			asked[lower] = lower in asked ? `${asked[lower]}, ${value}` : value
		}
	}
	return { ...asked, host: homeOf(port), "accept-encoding": "identity" }
}

/** An address the app sent its reader to, from its own root where it is the app's own. */
const sentTo = (port: number, to: string): string => {
	if (!URL.canParse(to)) {
		return to
	}
	const url = new URL(to)
	const own =
		url.port === String(port) && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
	if (!own) {
		return to
	}
	// a path that begins with two slashes would be read as another address
	const path = url.pathname.startsWith("//") ? `/.${url.pathname}` : url.pathname
	return `${path}${url.search}${url.hash}`
}

/** How a body the app packed all the same is unpacked: kira passes on what it holds. */
export const unpacking = (how: string | undefined): (() => Duplex) | undefined =>
	how === "gzip"
		? createGunzip
		: how === "br"
			? createBrotliDecompress
			: how === "deflate"
				? createInflate
				: undefined

/** What the app answered with, less what is only for this hop. */
export const answeredWith = (
	port: number,
	raw: ReadonlyArray<string>,
	unpacked: boolean,
): HeaderList =>
	Array.from({ length: raw.length / 2 }, (_, at) => at * 2).flatMap((at) => {
		const name = (raw[at] ?? "").toLowerCase()
		const value = raw[at + 1] ?? ""
		if (HOP.has(name) || (unpacked && (name === "content-encoding" || name === "content-length"))) {
			return []
		}
		return [[name, name === "location" ? sentTo(port, value) : value] as const]
	})

const broken = (message: string) => new Broken({ message })
const UNREACHED = "The app did not answer"
const NOT_ITS = "The app is not running on that port, or another program there has the same one"
const CUT = "The app stopped before it had answered in full"

/** Gives a request its body, as fast as the app takes it. */
const giving = (request: ClientRequest, { incoming }: Channel) =>
	Stream.runForEach(incoming, (message) =>
		Effect.callback<void>((resume) => {
			if (request.write(message)) {
				resume(Effect.void)
				return Effect.void
			}
			const drained = () => resume(Effect.void)
			request.once("drain", drained)
			return Effect.sync(() => request.off("drain", drained))
		}),
	).pipe(Effect.andThen(Effect.sync(() => request.end())))

const asking = (
	host: string,
	{ port, method, path, headers }: Extract<Open, { readonly _tag: "Request" }>,
	channel: Channel,
) =>
	Effect.gen(function* () {
		const request = yield* Effect.acquireRelease(
			Effect.try({
				try: () =>
					httpRequest({
						host,
						port,
						method,
						path,
						headers: askedWith(port, headers),
						agent: false,
					}),
				catch: () => broken("That can't be asked of the app"),
			}),
			(made) => Effect.sync(() => void made.destroy()),
		)
		// one that breaks once it has answered breaks its answer too, which says so
		request.on("error", () => {})
		const answered = Effect.callback<IncomingMessage, Broken>((resume) => {
			request.once("response", (response) => resume(Effect.succeed(response)))
			request.once("error", () => resume(Effect.fail(broken(UNREACHED))))
			request.once("close", () => resume(Effect.fail(broken(UNREACHED))))
		})
		yield* Effect.forkScoped(giving(request, channel))
		const response = yield* answered
		const unpack = method === "HEAD" ? undefined : unpacking(response.headers["content-encoding"])
		yield* channel.opened({
			_tag: "Response",
			status: response.statusCode ?? 502,
			headers: answeredWith(port, response.rawHeaders, unpack !== undefined),
		})
		const unpacker = unpack?.()
		// a break before it is passed on as one after, so reading ends either way
		response.once("error", (error) => unpacker?.destroy(error))
		let answeredBytes = 0
		yield* Stream.runForEach(
			Stream.fromAsyncIterable<Uint8Array, Broken>(
				unpacker === undefined ? response : response.pipe(unpacker),
				() => broken(CUT),
			),
			(bytes) => {
				answeredBytes += bytes.length
				return answeredBytes > RESPONSE_MOST
					? Effect.fail(broken("The answer was too large to pass on"))
					: inChunks(channel, bytes)
			},
		)
	}).pipe(Effect.scoped)

const talking = (
	host: string,
	{ port, path, headers, protocols }: Extract<Open, { readonly _tag: "Socket" }>,
	channel: Channel,
	connect: Socket.WebSocketConstructor["Service"],
) =>
	Effect.gen(function* () {
		// the handshake is the constructor's own
		const asked = Object.fromEntries(
			Object.entries(askedWith(port, headers)).filter(
				([name]) => !name.startsWith("sec-websocket-") && name !== "host",
			),
		)
		let protocol = ""
		const socket = yield* Socket.fromWebSocket(
			Effect.acquireRelease(
				Effect.sync(() =>
					connect(`ws://${host.includes(":") ? `[${host}]` : host}:${port}${path}`, {
						protocols: [...protocols],
						headers: { ...asked, host: homeOf(port) },
					}),
				),
				(made) => Effect.sync(() => made.close()),
			).pipe(
				Effect.tap((made) =>
					Effect.sync(() =>
						made.addEventListener(
							"open",
							() => {
								protocol =
									"protocol" in made && typeof made.protocol === "string" ? made.protocol : ""
							},
							{ once: true },
						),
					),
				),
			),
			{ disableReconnects: true },
		)
		const reader = yield* Effect.mapError(socket.reader, () => broken(UNREACHED))
		const writer = yield* socket.writer
		yield* channel.opened({ _tag: "Socket", protocol })
		const out = Effect.forever(
			Effect.flatMap(
				Effect.mapError(reader.pull, ({ reason }) => reason),
				(messages) => Effect.forEach(messages, channel.send, { discard: true }),
			),
		)
		// kira ends its side only by closing it all
		const into = Stream.runForEach(channel.incoming, (message) =>
			Effect.mapError(writer.write(message), ({ reason }) => reason),
		).pipe(Effect.andThen(Effect.never))
		yield* Effect.raceFirst(out, into).pipe(
			Effect.catchTag("SocketCloseError", () => Effect.void),
			Effect.mapError((error) => (error._tag === "Broken" ? error : broken(CUT))),
		)
	}).pipe(Effect.scoped)

/** Opens what kira names on this machine: the app where the session's own run listens, or its browser. */
export const reaching =
	(
		listens: Listens,
		connect: Socket.WebSocketConstructor["Service"],
		showBrowser: Browsers["show"],
	): Serve =>
	(open, channel) =>
		Effect.gen(function* () {
			if (open._tag === "Browser") {
				return yield* showBrowser(open.session, channel)
			}
			const host = yield* listens(open.session, open.port, open.picked)
			if (host === undefined) {
				return yield* broken(NOT_ITS)
			}
			return yield* open._tag === "Request"
				? asking(host, open, channel)
				: talking(host, open, channel, connect)
		})
