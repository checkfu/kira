import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * A machine's second line to kira, for what is large or never still: pages of an app that runs there,
 * and what else is opened on it. The first line carries messages, answers and Stop, and nothing here
 * ever makes one wait.
 *
 * Its connector dials it when kira asks (`dial` on the first line) and keeps it as long as the first.
 * What passes is binary frames, each of one channel, by the number kira gave it. Only kira opens a
 * channel. The machine sends no more on one than kira has said it has room for, so a reader who is
 * slow holds up their own channel and no other, and kira never keeps what nobody has read.
 */

/** What a connector says it can do: dial this line, and open what kira names on it. */
export const DATA_LINE = "data_line"

/** Where a connector dials it. */
export const DATA_PATH = "/machine/data"

/** The most bytes of a response in one frame, so channels take turns on the line. */
export const CHUNK = 64 * 1024
/** The most of one message of a WebSocket that is passed on: it is never cut in two. */
export const MESSAGE_MOST = 1024 * 1024
/** How much a machine may send on a channel ahead of its reader. */
export const WINDOW = MESSAGE_MOST
/** The most a request may carry to a machine. */
export const REQUEST_MOST = 10 * 1024 * 1024
/** The most a machine answers one request with. */
export const RESPONSE_MOST = 100 * 1024 * 1024
/** The most channels open at once on a machine's line. */
export const CHANNELS_MOST = 128

const Port = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 }))
/** Headers in the order they came: a name may come more than once. */
const HeaderList = Schema.Array(Schema.Tuple([Schema.String, Schema.String]))
export type HeaderList = typeof HeaderList.Type

/** A port of the app a session runs. */
const App = {
	session: Schema.String.check(Schema.isMaxLength(200)),
	port: Port,
	/** its owner opened this port, which is not one kept for the session: it has to be the run's own */
	picked: Schema.Boolean,
	/** the path and what is asked of it, from its "/" on */
	path: Schema.String.check(Schema.isStartingWith("/"), Schema.isMaxLength(16_000)),
	headers: HeaderList,
}

/** What kira opens on a machine. */
export const Open = Schema.Union([
	/** One request to the app a session runs. Its body follows, and then its end. */
	Schema.TaggedStruct("Request", { ...App, method: Schema.String }),
	/** A WebSocket to it. */
	Schema.TaggedStruct("Socket", { ...App, protocols: Schema.Array(Schema.String) }),
	/** The browser its agent drives there, for its owner to watch and take over (BrowserView.ts). */
	Schema.TaggedStruct("Browser", { session: App.session }),
])
export type Open = typeof Open.Type

/** What a machine says once a channel is open, before anything else on it. */
const Opened = Schema.Union([
	Schema.TaggedStruct("Response", { status: Schema.Int, headers: HeaderList }),
	/** `protocol` is the one the app took of those offered; "" for none */
	Schema.TaggedStruct("Socket", { protocol: Schema.String }),
])
export type Opened = typeof Opened.Type

/** Why a channel was closed before its end, in words from a machine: cut, never refused. */
const REASON_MOST = 300

/** One frame, of the channel its number names. */
export type Frame =
	| { readonly _tag: "Open"; readonly open: Open }
	| { readonly _tag: "Opened"; readonly opened: Opened }
	| { readonly _tag: "Text"; readonly text: string }
	| { readonly _tag: "Bytes"; readonly bytes: Uint8Array }
	/** whoever sent it sends no more on the channel, and nothing went wrong */
	| { readonly _tag: "End" }
	/** the channel is over, both ways */
	| { readonly _tag: "Close"; readonly reason: string }
	/** kira has room for this many bytes more */
	| { readonly _tag: "More"; readonly bytes: number }

// the order is the wire's: a new one goes at the end
const TAGS = [
	"Open",
	"Opened",
	"Text",
	"Bytes",
	"End",
	"Close",
	"More",
] as const satisfies ReadonlyArray<Frame["_tag"]>

const HEAD = 5
const letters = new TextEncoder()
const words = new TextDecoder()
const socketText = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true })

const OpenText = Schema.fromJsonString(Open)
const OpenedText = Schema.fromJsonString(Opened)
const writeOpen = Schema.encodeSync(OpenText)
const writeOpened = Schema.encodeSync(OpenedText)
const readOpen = Schema.decodeOption(OpenText)
const readOpened = Schema.decodeOption(OpenedText)

const bodyOf = (frame: Frame): Uint8Array => {
	switch (frame._tag) {
		case "Open":
			return letters.encode(writeOpen(frame.open))
		case "Opened":
			return letters.encode(writeOpened(frame.opened))
		case "Text":
			return letters.encode(frame.text)
		case "Bytes":
			return frame.bytes
		case "End":
			return new Uint8Array()
		case "Close":
			return letters.encode(frame.reason.slice(0, REASON_MOST))
		case "More":
			return letters.encode(String(frame.bytes))
	}
}

/** A frame as it goes on the line: its channel's number, what it is, and the rest. */
export const packFrame = (channel: number, frame: Frame): Uint8Array => {
	const body = bodyOf(frame)
	const packed = new Uint8Array(HEAD + body.length)
	const view = new DataView(packed.buffer)
	view.setUint32(0, channel, true)
	view.setUint8(4, TAGS.indexOf(frame._tag))
	packed.set(body, HEAD)
	return packed
}

const frameOf = (tag: Frame["_tag"], body: Uint8Array): Frame | undefined => {
	switch (tag) {
		case "Open": {
			const open = Option.getOrUndefined(readOpen(words.decode(body)))
			return open === undefined ? undefined : { _tag: "Open", open }
		}
		case "Opened": {
			const opened = Option.getOrUndefined(readOpened(words.decode(body)))
			return opened === undefined ? undefined : { _tag: "Opened", opened }
		}
		case "Text":
			return { _tag: "Text", text: socketText.decode(body) }
		case "Bytes":
			return { _tag: "Bytes", bytes: body }
		case "End":
			return { _tag: "End" }
		case "Close":
			return { _tag: "Close", reason: words.decode(body).slice(0, REASON_MOST) }
		case "More": {
			const bytes = Number(words.decode(body))
			return Number.isSafeInteger(bytes) && bytes > 0 ? { _tag: "More", bytes } : undefined
		}
	}
}

/**
 * The channel a message on the line names, and its frame: undefined for one that can't be read, which
 * a newer side may have sent. Whoever opened a channel must not wait on it for ever, so its number is
 * known all the same.
 */
export const readFrame = (
	packed: Uint8Array,
): { readonly channel: number; readonly frame: Frame | undefined } | undefined => {
	if (packed.length < HEAD) {
		return undefined
	}
	const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
	const tag = TAGS[view.getUint8(4)]
	return {
		channel: view.getUint32(0, true),
		frame: tag === undefined ? undefined : frameOf(tag, packed.subarray(HEAD)),
	}
}

/**
 * What lets a browser look at an app from another device, on that app's own address alone. The app is
 * never told of it, and can't set it.
 */
export const PREVIEW_COOKIE = "__Host-kira-preview"

/** How much of a channel's room a message takes: an empty one takes some too. */
export const sizeOf = (message: string | Uint8Array): number =>
	Math.max(1, typeof message === "string" ? letters.encode(message).length : message.length)
