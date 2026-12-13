import { describe, expect, it } from "vitest"
import {
	Kind,
	MAX_PAYLOAD,
	creditFrame,
	encodeFrame,
	makeFrameDecoder,
	resizeFrame,
} from "../src/Frames.ts"

const text = (value: string) => new TextEncoder().encode(value)

describe("frames", () => {
	it("lays a frame out as channel, kind, length, payload", () => {
		expect([...encodeFrame({ channel: 258, kind: Kind.Data, payload: text("hi") })]).toEqual([
			2, 1, 0, 0, 0, 2, 0, 0, 0, 104, 105,
		])
		expect([...creditFrame(1, 65_536)]).toEqual([1, 0, 0, 0, 1, 4, 0, 0, 0, 0, 0, 1, 0])
		expect([...resizeFrame(3, 80, 24)]).toEqual([3, 0, 0, 0, 3, 4, 0, 0, 0, 80, 0, 24, 0])
	})

	it("reads frames however the bytes are split", () => {
		const frames = [
			{ channel: 0, kind: Kind.Data, payload: text('{"id":1}') },
			{ channel: 7, kind: Kind.Data, payload: text("") },
			{ channel: 7, kind: Kind.Close, payload: text('{"reason":"exited"}') },
		]
		const wire = frames.flatMap((frame) => [...encodeFrame(frame)])
		for (const size of [1, 2, 9, 10, wire.length]) {
			const decode = makeFrameDecoder()
			const read = []
			for (let at = 0; at < wire.length; at += size) {
				const decoded = decode(Uint8Array.from(wire.slice(at, at + size)))
				expect(decoded._tag).toBe("frames")
				if (decoded._tag === "frames") {
					read.push(...decoded.frames)
				}
			}
			expect(read, `in pieces of ${size}`).toEqual(frames)
		}
	})

	it("refuses a payload longer than a frame may hold", () => {
		const header = encodeFrame({ channel: 1, kind: Kind.Data, payload: new Uint8Array(0) })
		new DataView(header.buffer).setUint32(5, MAX_PAYLOAD + 1, true)
		expect(makeFrameDecoder()(header)).toEqual({ _tag: "oversized", length: MAX_PAYLOAD + 1 })
	})
})
