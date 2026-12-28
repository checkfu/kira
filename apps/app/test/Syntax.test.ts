import { assert, describe, it } from "vitest"
import {
	coloured,
	languageOf,
	languageOfPath,
} from "../src/ui/uicontext/components/domain/Syntax.ts"
import type { Language } from "../src/ui/uicontext/components/domain/Syntax.ts"

/** The text with each token between marks: `‹keyword const›`. */
const read = (text: string, language: Language) => {
	let out = ""
	let at = 0
	for (const { from, to, kind } of coloured(text, language).tokens) {
		out += `${text.slice(at, from)}‹${kind} ${text.slice(from, to)}›`
		at = to
	}
	return out + text.slice(at)
}

describe("code in colour", () => {
	it("has a comment over several lines as one on every line it covers", () => {
		const { lines } = coloured("a()\n/* one\n\n  two */ b()\n", "script")
		assert.deepStrictEqual(lines, [
			[{ from: 0, to: 1, kind: "function" }],
			[{ from: 0, to: 6, kind: "comment" }],
			[],
			[
				{ from: 0, to: 8, kind: "comment" },
				{ from: 9, to: 10, kind: "function" },
			],
			[],
		])
	})

	it.each<[Language, string, string]>([
		[
			"script",
			"const a = `x ${ { b: `y${1}` }.b } z` // `",
			"‹keyword const› a = ‹string `x ›${ { b: ‹string `y›${‹number 1›‹string }`› }.‹property b› ‹string } z`› ‹comment // `›",
		],
		["script", "a / b / c", "a / b / c"],
		["script", "x = /[/]'/u.test(y)", "x = ‹string /[/]'/u›.‹function test›(y)"],
		// a word that is a keyword in one place and a name in most others
		["script", "type T = { type: 1 }", "‹keyword type› ‹type T› = { type: ‹number 1› }"],
		[
			"json",
			'{ "a": "b", "c": null }',
			'{ ‹property "a"›: ‹string "b"›, ‹property "c"›: ‹keyword null› }',
		],
		[
			"python",
			'def f(x):\n  """a\n  b"""\n  return x.match(4.)',
			'‹keyword def› ‹function f›(x):\n  ‹string """a\n  b"""›\n  ‹keyword return› x.‹function match›(‹number 4.›)',
		],
		["go", "s := `a\n//b` // c", "s := ‹string `a\n//b`› ‹comment // c›"],
		[
			"rust",
			"/* a /* b */ c */ fn f<'a>(c: 'x')",
			"‹comment /* a /* b */ c */› ‹keyword fn› f<‹type 'a›>(c: ‹string 'x'›)",
		],
		["c", "data = 1'000; #x", "data = ‹number 1'000›; #x"],
		[
			"ruby",
			"A::B.go(k: :v) # c",
			"‹type A›::‹type B›.‹function go›(‹property k:› ‹string :v›) ‹comment # c›",
		],
		[
			"shell",
			"A=1 run -x a#b <<E # c\n$no\nE\nfi",
			"‹property A›=1 ‹function run› ‹property -x› a#b <<E ‹comment # c›\n‹string $no\nE\n›‹keyword fi›",
		],
		["sql", "select 'it''s' -- c", "‹keyword select› ‹string 'it''s'› ‹comment -- c›"],
		[
			"yaml",
			"- run: |\n    # in\n\n    x: y\n  env: *a # c",
			"- ‹property run›: ‹string |\n    # in\n\n    x: y›\n  ‹property env›: ‹type *a› ‹comment # c›",
		],
		["toml", "[a]\nb.c = 1 # d", "‹type [a]›\n‹property b.c› = ‹number 1› ‹comment # d›"],
		[
			"css",
			"a:hover { color: #fff } /* c */",
			"a‹type :hover› { ‹property color›: ‹number #fff› } ‹comment /* c */›",
		],
		[
			"html",
			'<a b="c">d</a><script>let x</script>',
			'‹keyword <a› ‹property b›=‹string "c"›‹keyword >›d‹keyword </a›‹keyword >›‹keyword <script›‹keyword >›‹keyword let› x‹keyword </script›‹keyword >›',
		],
	])("reads %s: %s", (language, text, want) => {
		assert.strictEqual(read(text, language), want)
	})

	it("ends an open quote with its line, so one stray quote never colours the rest", () => {
		assert.strictEqual(read("a = 'open\nlet b", "script"), "a = ‹string 'open›\n‹keyword let› b")
	})

	it.each(["é", "界", "🚀"])("counts %s in UTF-8 bytes at the colour limit", (letter) => {
		const room = 200 * 1024 - 2
		const width = new TextEncoder().encode(letter).length
		const exact = "//" + letter.repeat(Math.floor(room / width)) + " ".repeat(room % width)
		assert.lengthOf(coloured(exact, "script").tokens, 1)
		const over = coloured(exact + " ", "script")
		assert.deepStrictEqual(over.tokens, [])
		assert.deepStrictEqual(over.lines, [])
	})

	it("leaves a text plain that is too large to read", () => {
		assert.deepStrictEqual(coloured("let a\n".repeat(5001), "script").tokens, [])
		assert.deepStrictEqual(coloured(`"${"a".repeat(200 * 1024)}"`, "script").tokens, [])
	})

	// each of these once took seconds, or for ever, in a pattern that looked far ahead
	it.each<[Language, string]>([
		["script", "/["],
		["script", "`${"],
		["toml", "a."],
		["yaml", "a: | "],
		["shell", "<<a "],
		["html", "<a "],
	])("reads %s that repeats %s in no time", (language, bit) => {
		const text = bit.repeat(Math.floor(200_000 / bit.length))
		const started = performance.now()
		coloured(text, language)
		assert.isBelow(performance.now() - started, 3000)
	})

	it("knows a language by its fence or a file's name, and says when it knows none", () => {
		assert.strictEqual(languageOf("TypeScript"), "script")
		assert.strictEqual(languageOf("mermaid"), null)
		assert.strictEqual(languageOfPath("a.b/src/x.test.tsx"), "script")
		assert.strictEqual(languageOfPath("sh/notes"), null)
	})
})
