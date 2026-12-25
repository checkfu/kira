import {
	CHANNELS_MOST,
	packFrame,
	readFrame,
	REQUEST_MOST,
	CHUNK,
	MESSAGE_MOST,
	sizeOf,
} from "@kira/wire/DataLine"
import type { Frame, Open, Opened } from "@kira/wire/DataLine"
import * as Schema from "effect/Schema"
import type { Holder } from "./LineHolder.ts"

/**
 * What passes on a machine's data line (@kira/wire/DataLine), kira's side: each channel is one request
 * with its answer, or one page's WebSocket. As the relay beside it, it holds no sockets and keeps no
 * bytes, but for those an answer's reader has not taken, which the channel's window bounds.
 *
 * A request's channel is known only here, for as long as its answer goes. A page's socket has its
 * channel's number kept with it, so it goes on once the object that holds it has slept.
 */

type Message = string | Uint8Array

/** The machine's data line. */
interface DataSocket {
	readonly send: (message: Uint8Array) => void
	readonly close: (reason: string) => void
}

/** A page's WebSocket, passed on over a channel. */
export interface ChannelSocket {
	readonly channel: number
	readonly send: (message: Message) => void
	readonly close: (code: number, reason: string) => void
}

interface DataLines {
	readonly data: () => DataSocket | undefined
	readonly sockets: () => ReadonlyArray<ChannelSocket>
}

/** Why a channel came to nothing, in words for whoever asked. */
export class NotOpened extends Schema.TaggedError<NotOpened, { readonly brand: unique symbol }>()(
	"NotOpened",
	{ message: Schema.String },
) {}
export const isNotOpened = Schema.is(NotOpened)
const notOpened = (message: string) => new NotOpened({ message })

const LINE_LEFT = "The machine's line went"
/** The code a page's socket is closed with when what is behind it broke. */
const BROKE = 1011
const ENDED = 1000

/** Who hears a channel that is known only here. */
interface Hearing {
	/** who it is open for */
	readonly holder: Holder | null
	readonly heard: (frame: Frame) => void
}

/** A channel whose WebSocket is open on the machine, and whose page's socket is still to be made. */
interface SocketOpened {
	readonly channel: number
	readonly protocol: string
	/** The page's socket is made, and has the number: what came before it goes to it first. */
	readonly made: () => void
}

export const makeChannels = (lines: DataLines, first: number) => {
	const hearing = new Map<number, Hearing>()
	let last = first

	const tell = (channel: number, frame: Frame) => lines.data()?.send(packFrame(channel, frame))
	const socketOf = (channel: number) => lines.sockets().find((each) => each.channel === channel)

	/** A number no channel has. */
	const fresh = () => {
		const taken = new Set([...hearing.keys(), ...lines.sockets().map(({ channel }) => channel)])
		if (taken.size >= CHANNELS_MOST) {
			return undefined
		}
		do {
			last = (last + 1) % 0x1_00_00_00_00
		} while (taken.has(last))
		return last
	}

	const start = (open: Open, holder: Holder | null, heard: Hearing["heard"]): number => {
		if (lines.data() === undefined) {
			throw notOpened(LINE_LEFT)
		}
		const channel = fresh()
		if (channel === undefined) {
			throw notOpened("Too much is open on this machine at once")
		}
		hearing.set(channel, { holder, heard })
		tell(channel, { _tag: "Open", open })
		return channel
	}
	/** Whoever asked has gone, or was told all: the machine is told to stop. */
	const leave = (channel: number, reason: string) => {
		if (hearing.delete(channel)) {
			tell(channel, { _tag: "Close", reason })
		}
	}

	/** Passes what a machine said on to the page's socket of that channel. */
	const passOn = (channel: number, frame: Frame) => {
		const socket = socketOf(channel)
		if (socket === undefined) {
			// nobody hears it: whoever did left, or the object that knew of them has slept
			if (frame._tag !== "End" && frame._tag !== "Close") {
				tell(channel, { _tag: "Close", reason: "Nobody hears it any more" })
			}
			return
		}
		switch (frame._tag) {
			case "Text":
			case "Bytes": {
				const message = frame._tag === "Text" ? frame.text : frame.bytes
				socket.send(message)
				// a socket says nothing of how fast it is read: what was handed to it has gone
				tell(channel, { _tag: "More", bytes: sizeOf(message) })
				return
			}
			case "End": {
				socket.close(ENDED, "")
				return
			}
			case "Close": {
				socket.close(BROKE, frame.reason)
				return
			}
			case "Open":
			case "Opened":
			case "More":
		}
	}

	/** Gives a request's body to the machine, up to the most it may carry. */
	const carry = async (channel: number, body: ReadableStream<Uint8Array> | null) => {
		if (body !== null) {
			let carried = 0
			const reader = body.getReader()
			try {
				for (;;) {
					const { done, value } = await reader.read()
					if (done || !hearing.has(channel)) {
						break
					}
					carried += value.length
					if (carried > REQUEST_MOST) {
						throw notOpened("That is too large to send to the machine")
					}
					for (let at = 0; at < value.length; at += CHUNK) {
						tell(channel, { _tag: "Bytes", bytes: value.subarray(at, at + CHUNK) })
					}
				}
			} finally {
				// one that was read to its end is not let go of twice
				await reader.cancel().catch(() => {})
			}
		}
		if (hearing.has(channel)) {
			tell(channel, { _tag: "End" })
		}
	}

	return {
		/**
		 * Asks the app for something. Answered with its response, whose body is read from the machine as
		 * fast as its reader takes it. Rejects with why, where there is none. `signal` gives it up.
		 */
		request: (
			open: Extract<Open, { readonly _tag: "Request" }>,
			holder: Holder | null,
			body: ReadableStream<Uint8Array> | null,
			signal: AbortSignal,
		): Promise<{
			readonly response: Extract<Opened, { readonly _tag: "Response" }>
			readonly body: ReadableStream<Uint8Array>
		}> =>
			new Promise((resolve, reject) => {
				let into: ReadableStreamDefaultController<Uint8Array> | undefined
				let answered = false
				/** how much was handed to the stream since the machine was last told of room */
				let unread = 0
				const fail = (reason: string) => {
					hearing.delete(channel)
					const error = notOpened(reason === "" ? "The machine closed it" : reason)
					if (answered) {
						into?.error(error)
					} else {
						reject(error)
					}
				}
				const channel = start(open, holder, (frame) => {
					switch (frame._tag) {
						case "Opened": {
							if (frame.opened._tag !== "Response" || answered) {
								return
							}
							answered = true
							resolve({
								response: frame.opened,
								body: new ReadableStream<Uint8Array>(
									{
										start: (controller) => {
											into = controller
										},
										// asked for only once what was handed over before has been read
										pull: () => {
											if (unread > 0 && hearing.has(channel)) {
												tell(channel, { _tag: "More", bytes: unread })
											}
											unread = 0
										},
										cancel: () => leave(channel, "Nobody reads it any more"),
									},
									{ highWaterMark: 1 },
								),
							})
							return
						}
						case "Bytes": {
							unread += sizeOf(frame.bytes)
							// a copy: the frame it is part of is the runtime's
							into?.enqueue(frame.bytes.slice())
							return
						}
						case "End": {
							hearing.delete(channel)
							if (answered) {
								into?.close()
							} else {
								reject(notOpened("The machine answered nothing"))
							}
							return
						}
						case "Close": {
							fail(frame.reason)
							return
						}
						case "Open":
						case "Text":
						case "More":
					}
				})
				signal.addEventListener("abort", () => {
					leave(channel, "It was given up")
					fail("It was given up")
				})
				carry(channel, body).catch((error: unknown) => {
					const reason = isNotOpened(error) ? error.message : "The request was cut short"
					leave(channel, reason)
					fail(reason)
				})
			}),

		/** Opens a WebSocket to the app. Rejects with why it was not opened. `signal` gives it up. */
		socket: (open: Open, holder: Holder | null, signal: AbortSignal): Promise<SocketOpened> =>
			new Promise((resolve, reject) => {
				/** what the app said before the page's socket was made; none before it was opened */
				let early: Array<Frame> | undefined
				const channel = start(open, holder, (frame) => {
					if (early !== undefined) {
						early.push(frame)
						return
					}
					if (frame._tag === "Opened") {
						if (frame.opened._tag === "Socket") {
							early = []
							resolve({
								channel,
								protocol: frame.opened.protocol,
								made: () => {
									hearing.delete(channel)
									for (const each of early ?? []) {
										passOn(channel, each)
									}
								},
							})
						}
						return
					}
					if (frame._tag === "Close") {
						hearing.delete(channel)
						reject(notOpened(frame.reason === "" ? "The app closed it" : frame.reason))
					}
				})
				signal.addEventListener("abort", () => {
					leave(channel, "It was given up")
					reject(notOpened("It was given up"))
				})
			}),

		/** Something came on the machine's data line. */
		lineSaid: (message: Message) => {
			const read = typeof message === "string" ? undefined : readFrame(message)
			if (read === undefined) {
				return
			}
			const { channel, frame } = read
			const here = hearing.get(channel)
			if (here !== undefined) {
				// one that can't be read is from a newer connector: nobody waits on it for ever
				here.heard(frame ?? { _tag: "Close", reason: "The machine said what kira can't read" })
			} else if (frame !== undefined) {
				passOn(channel, frame)
			}
		},
		/** The machine's data line is gone: nothing that was on it can go on. */
		lineLeft: () => {
			for (const { heard } of hearing.values()) {
				heard({ _tag: "Close", reason: LINE_LEFT })
			}
			hearing.clear()
			for (const socket of lines.sockets()) {
				socket.close(BROKE, LINE_LEFT)
			}
		},
		/** A page said something on its socket. */
		socketSaid: (socket: ChannelSocket, message: Message) => {
			if (lines.data() === undefined) {
				socket.close(BROKE, LINE_LEFT)
			} else if (sizeOf(message) > MESSAGE_MOST) {
				tell(socket.channel, { _tag: "Close", reason: "A message was too large" })
				socket.close(1009, "That is too large")
			} else {
				tell(
					socket.channel,
					typeof message === "string"
						? { _tag: "Text", text: message }
						: { _tag: "Bytes", bytes: message },
				)
			}
		},
		/** A page's socket has gone. */
		socketLeft: (socket: ChannelSocket) => tell(socket.channel, { _tag: "Close", reason: "" }),
		/** Who holds each channel that is known only here. */
		holding: () => [...hearing].map(([channel, { holder }]) => ({ channel, holder })),
		/** What let these open no longer holds: they end, and nothing else does. */
		end: (channels: ReadonlySet<number>, reason: string) => {
			for (const channel of channels) {
				const here = hearing.get(channel)
				if (here !== undefined) {
					leave(channel, reason)
					here.heard({ _tag: "Close", reason })
					continue
				}
				const socket = socketOf(channel)
				if (socket !== undefined) {
					// told now: the page's end of its socket may be slow to go
					tell(channel, { _tag: "Close", reason })
					socket.close(BROKE, reason)
				}
			}
		},
		/** What let these open may no longer hold: all of it ends. */
		drop: (reason: string) => {
			for (const { heard } of hearing.values()) {
				heard({ _tag: "Close", reason })
			}
			hearing.clear()
			for (const socket of lines.sockets()) {
				socket.close(BROKE, reason)
			}
			lines.data()?.close(reason)
		},
	}
}
