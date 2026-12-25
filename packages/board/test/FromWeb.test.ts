import { assert, describe, it } from "vitest"
import { kindOfBytes, leftOut, picturesIn, webAddress, withFiles } from "../src/FromWeb.ts"

const of = (...bytes: ReadonlyArray<number>) => new Uint8Array(bytes)

const text = (words: string) => new TextEncoder().encode(words)

describe("pictures and fonts named by a web address", () => {
	it("only https addresses of named hosts on the web are read", () => {
		assert.isDefined(webAddress("https://images.example.com/a.png?w=2"))
		for (const address of [
			"http://example.com/a.png",
			"https://example.com:8443/a.png",
			"https://me:secret@example.com/a.png",
			"https://localhost/a.png",
			"https://printer.local/a.png",
			"https://db.internal./a.png",
			"https://127.0.0.1/a.png",
			"https://2130706433/a.png",
			"https://0x7f.1/a.png",
			"https://[::1]/a.png",
			"https://[::ffff:10.0.0.1]/a.png",
			"data:image/png;base64,AAAA",
			"file:///etc/passwd",
			"a.png",
		]) {
			assert.isUndefined(webAddress(address), address)
		}
	})

	it("finds an img's src and a url() in a tag, never in words, and puts files in their place", () => {
		const html =
			`<div style="background-image: url('https://a.example/b.png')"><img alt="A" src="https://a.example/c.png?x=1&amp;y=2">` +
			`<p>url(https://a.example/words.png)</p><svg><path fill="url(#g)"/></svg><img src='/api/files/f1'></div>`
		assert.deepStrictEqual(picturesIn(html), [
			"https://a.example/b.png",
			"https://a.example/c.png?x=1&y=2",
		])
		const put = withFiles(
			html,
			new Map([
				["https://a.example/b.png", "/api/files/f2"],
				["https://a.example/c.png?x=1&y=2", "/api/files/f3"],
			]),
		)
		assert.include(put, "background-image: url(&quot;/api/files/f2&quot;)")
		assert.include(put, `src="/api/files/f3"`)
		assert.include(put, "url(https://a.example/words.png)")
		assert.strictEqual(leftOut(put, undefined), "")
		assert.include(
			leftOut(html, new Map([["https://a.example/b.png", "the site answered 404"]])),
			"https://a.example/b.png (the site answered 404)",
		)
	})

	it("goes through HTML once, however much of it is left open", () => {
		const many = 100_000
		const before = performance.now()
		for (const style of [
			`url(${" ".repeat(many)}x x`,
			"url(".repeat(many),
			"url(&quot;".repeat(many),
		]) {
			assert.deepStrictEqual(picturesIn(`<p style="background:${style}">`), [])
		}
		// tried again from each place, any one of these alone is minutes
		assert.isBelow(performance.now() - before, 20_000)
		assert.deepStrictEqual(
			picturesIn('<p style="a:url( &quot;/a b.png&quot; ) url( /c.png ) url(&quot;/d.png&quot;)">'),
			["/a b.png", "/c.png", "/d.png"],
		)
	})

	it("goes by a file's first bytes, not its name", () => {
		assert.strictEqual(kindOfBytes(of(0xff, 0xd8, 0xff, 0xe0), "picture"), "image/jpeg")
		assert.strictEqual(kindOfBytes(text("wOF2...."), "font"), "font/woff2")
		assert.strictEqual(kindOfBytes(of(0, 1, 0, 0, 0), "font"), "font/ttf")
		assert.isUndefined(kindOfBytes(text("<svg onload=x>"), "picture"))
		assert.isUndefined(kindOfBytes(text("wOF2...."), "picture"))
	})
})
