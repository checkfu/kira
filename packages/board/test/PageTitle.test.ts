import { assert, describe, it } from "vitest"
import { frameInOembed, mayBeFramed, oembedIn, playerIn, titleIn } from "../src/PageTitle.ts"

describe("a web page's title", () => {
	it("is the one it gives to be shared by, else its own", () => {
		const own = "<html><head><title>Own</title>"
		assert.strictEqual(titleIn(own), "Own")
		assert.strictEqual(titleIn(`${own}<meta property="og:title" content="Shared">`), "Shared")
		assert.strictEqual(titleIn(`${own}<meta content='Shared' name='og:title'/>`), "Shared")
		assert.strictEqual(titleIn(`${own}<meta property="og:title" content=" ">`), "Own")
		assert.strictEqual(titleIn(`${own}<meta property="og:title:alt" content="No">`), "Own")
	})

	it("is words on one line, with nothing that isn't seen", () => {
		assert.strictEqual(
			titleIn("<title>\n A &amp; B &#39;c&#x27;\n d&nbsp;&mdash; e </title>"),
			"A & B 'c' d — e",
		)
		assert.strictEqual(titleIn("<title>a‮b\u0000&#0;&#xD800;&unknown;</title>"), "ab&unknown;")
		// markup in a title is words, never markup
		assert.strictEqual(titleIn("<title>&lt;script&gt;x</title>"), "<script>x")
	})

	it("is cut when long, and none when there is none", () => {
		assert.strictEqual(Array.from(titleIn(`<title>${"é".repeat(900)}</title>`) ?? "").length, 200)
		for (const none of ["", "<title></title>", "%PDF-1.7", "<p>title</p>"]) {
			assert.isUndefined(titleIn(none))
		}
	})
})

const PAGE = "https://tube.example.com/watch?v=9"

describe("where a page may be shown from", () => {
	const meta = (name: string, content: string) => `<meta property="${name}" content="${content}">`

	it("is the player its head names, the secure address first", () => {
		const url = meta("og:video:url", "https://tube.example.com/e/1")
		const secure = meta("og:video:secure_url", "https://tube.example.com/e/2")
		const player = "<meta content=https://x.test name=x><meta name=twitter:player content='/e/3'>"
		assert.strictEqual(playerIn(url, PAGE), "https://tube.example.com/e/1")
		assert.strictEqual(playerIn(url + secure, PAGE), "https://tube.example.com/e/2")
		assert.strictEqual(playerIn(player, PAGE), "https://tube.example.com/e/3")
	})

	it("is found, with the title, behind a head that begins with a megabyte of script", () => {
		const long = `<script>${"a<b;".repeat(260_000)}</script>`
		const head = `${long}<title>Far in</title>${meta("og:video:url", "/e/1")}`
		assert.strictEqual(titleIn(head), "Far in")
		assert.strictEqual(playerIn(head, PAGE), "https://tube.example.com/e/1")
	})

	it("is never an address that isn't https on the public web", () => {
		for (const address of [
			"http://tube.example.com/e/1",
			"javascript:alert(1)",
			"data:text/html,hi",
			"https://localhost/e",
			"https://10.0.0.1/e",
			"//printer.local/e",
			"",
		]) {
			assert.isUndefined(playerIn(meta("og:video:url", address), PAGE), address)
			assert.isUndefined(
				frameInOembed(JSON.stringify({ html: `<iframe src="${address}">` }), PAGE),
				address,
			)
		}
		assert.isUndefined(playerIn(meta("og:video:width", "https://tube.example.com/"), PAGE))
	})

	it("is asked by its oEmbed link, and of the answer only the frame's address is taken", () => {
		const link = (type: string) =>
			`<link rel="alternate" type="${type}" href="/oembed?format=json&amp;u=9">`
		assert.strictEqual(
			oembedIn(link("text/xml+oembed") + link("application/json+oembed"), PAGE),
			"https://tube.example.com/oembed?format=json&u=9",
		)
		assert.isUndefined(oembedIn(link("text/xml+oembed"), PAGE))
		const answer = (html: unknown) => frameInOembed(JSON.stringify({ html }), PAGE)
		assert.strictEqual(
			answer(
				'<script>x</script><iframe title="a" src="//tube.example.com/e/9?a&amp;b" onload="x">',
			),
			"https://tube.example.com/e/9?a&b",
		)
		for (const none of ["<blockquote>words</blockquote><script src='https://a.example/'>", 7]) {
			assert.isUndefined(answer(none))
		}
		assert.isUndefined(frameInOembed("<html>", PAGE))
	})

	it("is the page itself only where its headers let any site frame it", () => {
		const may = (policy?: string, options?: string) => mayBeFramed({ policy, options })
		assert.isTrue(may())
		assert.isTrue(may("default-src 'self'"))
		assert.isTrue(may("frame-ancestors *"))
		assert.isTrue(may("default-src 'self'; frame-ancestors https: 'self'"))
		assert.isFalse(may("frame-ancestors 'none'"))
		assert.isFalse(may("frame-ancestors 'self' https://friend.example"))
		assert.isFalse(may("Frame-Ancestors"))
		// each policy sent must allow it
		assert.isFalse(may("frame-ancestors *, frame-ancestors 'self'"))
		for (const options of ["DENY", "sameorigin", "SAMEORIGIN, DENY"]) {
			assert.isFalse(may(undefined, options), options)
			// and where a policy says who may, that is the one a browser reads
			assert.isTrue(may("frame-ancestors *", options), options)
		}
	})
})
