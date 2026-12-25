import {
	CHUNK,
	MESSAGE_MOST,
	packFrame,
	readFrame,
	REQUEST_MOST,
	sizeOf,
	WINDOW,
} from "@kira/wire/DataLine"
import type { Open, Opened } from "@kira/wire/DataLine"
import type * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FiberMap from "effect/FiberMap"
import * as Queue from "effect/Queue"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import type { Line } from "./Bridge.ts"

// The machine's side of its data line (@kira/wire/DataLine): kira opens channels on it, and each is
// served here by itself until it ends, breaks, or kira closes it.

/** Why something could not be opened here, or broke, in words for whoever asked. */
export class Broken extends Data.TaggedError("Broken")<{ readonly message: string }> {}

/** One channel, as who serves it sees it. */
export interface Channel {
	/** What kira sent on it, until kira had no more to send. */
	readonly incoming: Stream.Stream<string | Uint8Array>
	/** It is open: said once, before anything is sent on it. */
	readonly opened: (opened: Opened) => Effect.Effect<void>
	/** Sends one message whole, once kira has room for it. */
	readonly send: (message: string | Uint8Array) => Effect.Effect<void, Broken>
}

/** Serves one channel: it ends well when this does, and is closed with why when this fails. */
export type Serve = (open: Open, channel: Channel) => Effect.Effect<void, Broken>

/** How much kira may send on a channel ahead of what takes it here. */
const AHEAD_MOST = REQUEST_MOST + MESSAGE_MOST

interface Held {
	readonly said: Queue.Queue<string | Uint8Array, Cause.Done>
	readonly room: Semaphore.Semaphore
	/** how much waits in `said` */
	ahead: number
}

/** Sends bytes in pieces small enough for other channels to have their turn. */
export const inChunks = (channel: Channel, bytes: Uint8Array): Effect.Effect<void, Broken> =>
	Effect.forEach(
		Array.from({ length: Math.ceil(bytes.length / CHUNK) }, (_, at) => at * CHUNK),
		(at) => channel.send(bytes.subarray(at, at + CHUNK)),
		{ discard: true },
	)

/** Serves what kira opens on a data line, until the line ends. What is open then goes with it. */
export const serveChannels = (line: Line, serve: Serve): Effect.Effect<void> =>
	Effect.gen(function* () {
		const held = new Map<number, Held>()
		const serving = yield* FiberMap.make<number>()
		const close = (number: number, reason: string) =>
			line.send(packFrame(number, { _tag: "Close", reason }))
		const letGo = (number: number) =>
			Effect.andThen(
				FiberMap.remove(serving, number),
				Effect.sync(() => void held.delete(number)),
			)

		const start = (number: number, open: Open) =>
			Effect.gen(function* () {
				const own: Held = {
					said: yield* Queue.unbounded<string | Uint8Array, Cause.Done>(),
					room: yield* Semaphore.make(WINDOW),
					ahead: 0,
				}
				held.set(number, own)
				const channel: Channel = {
					incoming: Stream.fromQueue(own.said).pipe(
						Stream.tap((message) =>
							Effect.sync(() => {
								own.ahead -= sizeOf(message)
							}),
						),
					),
					opened: (opened) => line.send(packFrame(number, { _tag: "Opened", opened })),
					send: (message) => {
						const size = sizeOf(message)
						// more than there is ever room for would wait for ever
						return size > MESSAGE_MOST
							? Effect.fail(new Broken({ message: "A message was too large to pass on" }))
							: Effect.andThen(
									own.room.take(size),
									line.send(
										packFrame(
											number,
											typeof message === "string"
												? { _tag: "Text", text: message }
												: { _tag: "Bytes", bytes: message },
										),
									),
								)
					},
				}
				yield* FiberMap.run(
					serving,
					number,
					serve(open, channel).pipe(
						Effect.matchEffect({
							onSuccess: () => line.send(packFrame(number, { _tag: "End" })),
							onFailure: ({ message }) => close(number, message),
						}),
						// what it did not foresee is no reason for whoever asked to wait
						Effect.tapDefect(() => close(number, "It broke on the machine")),
						Effect.ensuring(Effect.sync(() => void held.delete(number))),
					),
				)
			})

		yield* Stream.runForEach(line.incoming, (message) => {
			const read = typeof message === "string" ? undefined : readFrame(message)
			if (read === undefined) {
				return Effect.void
			}
			const { channel: number, frame } = read
			const own = held.get(number)
			switch (frame?._tag) {
				case "Open":
					return start(number, frame.open)
				case "Text":
				case "Bytes": {
					if (own === undefined) {
						return Effect.void
					}
					const said = frame._tag === "Text" ? frame.text : frame.bytes
					own.ahead += sizeOf(said)
					return own.ahead > AHEAD_MOST
						? Effect.andThen(letGo(number), close(number, "The app did not take what was sent"))
						: Effect.asVoid(Queue.offer(own.said, said))
				}
				case "End":
					return own === undefined ? Effect.void : Effect.asVoid(Queue.end(own.said))
				case "More":
					return own === undefined ? Effect.void : Effect.asVoid(own.room.release(frame.bytes))
				case "Close":
					return letGo(number)
				case "Opened":
				case undefined:
					// from a kira newer than this connector: it can't be done here
					return own === undefined
						? close(number, "This machine's connector is too old for that. Update it.")
						: Effect.void
			}
		})
	}).pipe(Effect.scoped)
