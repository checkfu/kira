import { assert, describe, it } from "vitest"
import {
	CAP_ALL,
	CAP_EACH,
	copiedTitle,
	declared,
	inside,
	standalone,
	storedIn,
} from "../src/design/CopyHtml.ts"

// Copied HTML is pasted somewhere else: nothing in it may point back into this site by a path
// only this site understands.

const html =
	'<div style="background-image:url(&quot;/api/files/file_b&quot;)"><img src="/api/files/file_a"><img src="/api/files/file_a"></div>'

describe("HTML copied out of a design", () => {
	it("finds each stored file it shows, once", () => {
		assert.deepStrictEqual(storedIn(html), ["/api/files/file_b", "/api/files/file_a"])
		assert.deepStrictEqual(storedIn("<p>none</p>"), [])
	})

	it("carries its pictures inside it, and never a path of this site's", () => {
		const out = standalone(
			html,
			"https://kira.example",
			new Map([["/api/files/file_a", "data:image/png;base64,AAAA"]]),
		)
		assert.strictEqual(
			out,
			'<div style="background-image:url(&quot;https://kira.example/api/files/file_b&quot;)"><img src="data:image/png;base64,AAAA"><img src="data:image/png;base64,AAAA"></div>',
		)
		assert.notMatch(out, /["(;]\/api\/files\//u)
	})

	it("keeps a file whose id starts with another's apart from it", () => {
		const out = standalone(
			'<img src="/api/files/a"><img src="/api/files/ab">',
			"https://k",
			new Map([["/api/files/a", "data:x"]]),
		)
		assert.strictEqual(out, '<img src="data:x"><img src="https://k/api/files/ab">')
	})

	it("takes inside it what fits: each under its cap, all of them under theirs, first come first", () => {
		const big = CAP_EACH + 1
		assert.deepStrictEqual(
			inside([
				{ path: "a", size: 10 },
				{ path: "b", size: big },
				{ path: "c", size: null },
			]),
			["a"],
		)
		assert.isBelow(CAP_EACH * 3, CAP_ALL)
		assert.isAbove(CAP_EACH * 4, CAP_ALL)
		const four = ["a", "b", "c", "d"].map((path) => ({ path, size: CAP_EACH }))
		assert.deepStrictEqual(inside(four), ["a", "b", "c"])
	})

	// a picture or a font: the toast names neither, and does not blame the size for a file it
	// could not read
	it("says so when files were left as addresses", () => {
		assert.strictEqual(copiedTitle(0), "Copied HTML")
		assert.strictEqual(
			copiedTitle(1),
			"Copied HTML. 1 file is linked, not inside it: too large, or not read",
		)
		assert.strictEqual(
			copiedTitle(2),
			"Copied HTML. 2 files are linked, not inside it: too large, or not read",
		)
	})

	it("reads a file's weight from what the answer says of it, before its bytes", () => {
		assert.strictEqual(declared({ "content-length": "2048" }), 2048)
		// not said, or not a count: unknown, and the bytes are read to find out
		assert.isNull(declared({}))
		assert.isNull(declared({ "content-length": "" }))
		assert.isNull(declared({ "content-length": "many" }))
		assert.isNull(declared({ "content-length": "-1" }))
	})
})
