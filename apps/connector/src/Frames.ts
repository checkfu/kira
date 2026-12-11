/**
 * The frames herdr-core speaks once a connection is in framed mode:
 *
 *   [channel u32 LE][kind u8][length u32 LE][payload]
 *
 * Channel 0 carries JSON-RPC both ways. Every other channel is one stream:
 * a terminal's bytes, or a subscription's events.
 */

export const Kind = {
	/** Channel 0: one JSON-RPC message. Other channels: stream bytes. */
	Data: 0,
	/** u32 LE: bytes the receiver has consumed. */
	Credit: 1,
	/** The channel is over. From the core, a JSON reason. */
	Close: 2,
	/** u16 LE columns, u16 LE rows. */
	Resize: 3,
} as const

export interface Frame {
	readonly channel: number
	readonly kind: number
	readonly payload: Uint8Array
}

const HEADER = 9
/** The most a payload may hold. A longer one means the line is not speaking frames. */
export const MAX_PAYLOAD = 16 * 1024 * 1024

export const encodeFrame = ({ channel, kind, payload }: Frame): Uint8Array => {
	const bytes = new Uint8Array(HEADER + payload.byteLength)
	const view = new DataView(bytes.buffer)
	view.setUint32(0, channel, true)
	view.setUint8(4, kind)
	view.setUint32(5, payload.byteLength, true)
	bytes.set(payload, HEADER)
	return bytes
}

const u32 = (value: number) => {
	const bytes = new Uint8Array(4)
	new DataView(bytes.buffer).setUint32(0, value, true)
	return bytes
}

export const creditFrame = (channel: number, consumed: number): Uint8Array =>
	encodeFrame({ channel, kind: Kind.Credit, payload: u32(consumed) })

export const resizeFrame = (channel: number, cols: number, rows: number): Uint8Array => {
	const payload = new Uint8Array(4)
	const view = new DataView(payload.buffer)
	view.setUint16(0, cols, true)
	view.setUint16(2, rows, true)
	return encodeFrame({ channel, kind: Kind.Resize, payload })
}

export const closeFrame = (channel: number): Uint8Array =>
	encodeFrame({ channel, kind: Kind.Close, payload: new Uint8Array(0) })

export type Decoded =
	| { readonly _tag: "frames"; readonly frames: ReadonlyArray<Frame> }
	| { readonly _tag: "oversized"; readonly length: number }

/**
 * Bytes in, whole frames out. A frame split across reads is held until its
 * rest arrives. After `oversized` the decoder is spent: the line is broken.
 */
export const makeFrameDecoder = () => {
	let held = new Uint8Array(0)
	return (chunk: Uint8Array): Decoded => {
		const bytes = new Uint8Array(held.byteLength + chunk.byteLength)
		bytes.set(held, 0)
		bytes.set(chunk, held.byteLength)
		const view = new DataView(bytes.buffer)
		const frames: Array<Frame> = []
		let at = 0
		while (bytes.byteLength - at >= HEADER) {
			const length = view.getUint32(at + 5, true)
			if (length > MAX_PAYLOAD) {
				return { _tag: "oversized", length }
			}
			if (bytes.byteLength - at < HEADER + length) {
				break
			}
			frames.push({
				channel: view.getUint32(at, true),
				kind: view.getUint8(at + 4),
				payload: bytes.slice(at + HEADER, at + HEADER + length),
			})
			at += HEADER + length
		}
		held = bytes.slice(at)
		return { _tag: "frames", frames }
	}
}
