import { assert, describe, it } from "vitest"
import {
	chosen,
	fitted,
	forCanvas,
	kept,
	Picture,
	refused,
	waitsOn,
} from "../src/whiteboard/Picture.ts"

// The picture the image tool is about to place: each move from each state.

const keeping = Picture.Keeping({ src: "blob:a", w: 320, h: 240 })
const stored = Picture.Kept({ src: "/api/files/f1", w: 320, h: 240 })

describe("the picture a whiteboard's image tool places", () => {
	it("is ready to place once chosen, at a size that fits", () => {
		assert.deepStrictEqual(chosen("blob:a", { w: 320, h: 240 }), keeping)
		assert.deepStrictEqual(fitted({ w: 1280, h: 480 }), { w: 640, h: 240 })
		assert.deepStrictEqual(fitted({ w: 100, h: 2400 }), { w: 20, h: 480 })
	})

	it("takes its address once kept, and only for the one it is", () => {
		assert.deepStrictEqual(kept(keeping, "blob:a", "/api/files/f1"), stored)
		assert.deepStrictEqual(kept(keeping, "blob:other", "/api/files/f2"), keeping)
		assert.deepStrictEqual(kept(Picture.None(), "blob:a", "/api/files/f1"), Picture.None())
		assert.deepStrictEqual(kept(stored, "blob:a", "/api/files/f9"), stored)
	})

	it("is dropped when it could not be kept, and only the one it is", () => {
		assert.deepStrictEqual(refused(keeping, "blob:a"), Picture.None())
		assert.deepStrictEqual(refused(keeping, "blob:other"), keeping)
		assert.deepStrictEqual(refused(stored, "blob:a"), stored)
		assert.deepStrictEqual(refused(Picture.None(), "blob:a"), Picture.None())
	})

	it("says whether it waits on a picture being kept", () => {
		assert.strictEqual(waitsOn(keeping, "blob:a"), true)
		assert.strictEqual(waitsOn(keeping, "blob:other"), false)
		assert.strictEqual(waitsOn(stored, "/api/files/f1"), false)
		assert.strictEqual(waitsOn(Picture.None(), "blob:a"), false)
	})

	it("gives the canvas what to place, marked while it is being kept", () => {
		assert.strictEqual(forCanvas(Picture.None()), null)
		assert.deepStrictEqual(forCanvas(keeping), { src: "blob:a", w: 320, h: 240, uploading: true })
		assert.deepStrictEqual(forCanvas(stored), { src: "/api/files/f1", w: 320, h: 240 })
	})
})
