// Code in colour, with no host: which stretches of a text are comments, strings, keywords and so on.
// It colours, it does not parse. Each language is read once, from left to right, with nothing that
// looks back or far ahead: the texts come from agents, and none may hold up the page. An unclosed
// string or comment shows as one, so code still being written reads as well as code that is done.
//
//   languageOf("ts"), languageOfPath("src/app.py")   // "script", "python"
//   coloured("const a = 1", "script").tokens         // [{ from: 0, to: 5, kind: "keyword" }, …]
import { Schema } from "effect"

export type TokenKind =
	| "comment"
	| "string"
	| "number"
	| "keyword"
	| "type"
	| "function"
	| "property"

/** A stretch of the text of one kind. What no token covers is plain. */
export interface Token {
	readonly from: number
	readonly to: number
	readonly kind: TokenKind
}

type Add = (from: number, to: number, kind: TokenKind) => void
type Reader = (text: string, add: Add) => void

/** Past any of these a text stays plain: nobody reads it for its colours, and each line costs elements. */
const MOST_LETTERS = 200 * 1024
const MOST_LINES = 5000

const wordsOf = (list: string): ReadonlySet<string> => new Set(list.split(" "))

/** Where `end` ends after `from`, or the text's end: what is not closed runs to it. */
const past = (text: string, end: string, from: number) => {
	const at = text.indexOf(end, from)
	return at === -1 ? text.length : at + end.length
}
const lineEnd = (text: string, from: number) => {
	const at = text.indexOf("\n", from)
	return at === -1 ? text.length : at
}
/** The first place from `from` that is no blank. */
const nonBlank = (text: string, from: number) => {
	let at = from
	while (text[at] === " " || text[at] === "\t") {
		at += 1
	}
	return at
}
/** What `shape` (sticky) takes from `at` on: where it ends, or `at` where it does not fit. */
const taken = (shape: RegExp, text: string, at: number) => {
	shape.lastIndex = at
	return shape.test(text) ? shape.lastIndex : at
}

const SPACE = /\s+/uy
const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/uy
/** `4.` is one as well, where no name or second point follows. */
const NUMBER =
	/(?:0[xXbBoO][\da-fA-F_]+|(?:\d[\d_]*(?:\.(?![.\p{L}])[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)\w*/uy
/** On one line: what is left open ends with it, so one stray quote never colours the rest of a file. */
const DOUBLE = /"(?:\\[\s\S]|[^"\\\n])*"?/uy
const SINGLE = /'(?:\\[\s\S]|[^'\\\n])*'?/uy
/** Over lines. */
const LONG_DOUBLE = /"(?:\\[\s\S]|[^"\\])*"?/uy
const LONG_SINGLE = /'(?:\\[\s\S]|[^'\\])*'?/uy
const DECORATOR = /@[\p{L}_][\p{L}\p{N}_.]*/uy

const lineComment =
	(opens: string): Shape =>
	(text, at) =>
		text.startsWith(opens, at) ? lineEnd(text, at) : at
const blockComment: Shape = (text, at) =>
	text.startsWith("/*", at) ? past(text, "*/", at + 2) : at
/** `"""` and the like, over lines. */
const tripled =
	(quote: string): Shape =>
	(text, at) =>
		text.startsWith(quote, at) ? past(text, quote, at + quote.length) : at
/** Only at the start of a line. */
const atLineStart =
	(shape: RegExp): Shape =>
	(text, at) =>
		at === 0 || text[at - 1] === "\n" ? taken(shape, text, at) : at

/** Where something of a grammar that begins at `at` ends; `at` itself where it is not one. */
type Shape = (text: string, at: number) => number

interface Grammar {
	/** the language's own shapes: the first that takes something wins */
	readonly shapes: ReadonlyArray<readonly [TokenKind, Shape | RegExp]>
	readonly keywords: ReadonlySet<string>
	/** words that are keywords only before what `before` fits: names anywhere else, as `type` is */
	readonly soft?: { readonly words: ReadonlySet<string>; readonly before: RegExp }
	/** its keywords read the same in any case */
	readonly anyCase?: boolean
	/** a capital begins the name of a type */
	readonly capitals?: boolean
	/** what a word is made of, where not the usual */
	readonly word?: RegExp
	/** its `template ${strings}` and /patterns/ */
	readonly script?: boolean
}

/** Where the /pattern/ that begins at `from` ends; null where its line ends first, so it is none. */
const patternEnd = (text: string, from: number): number | null => {
	let group = false
	for (let at = from + 1; at < text.length && text[at] !== "\n"; at += 1) {
		const letter = text[at]
		if (letter === "\\") {
			at += 1
		} else if (letter === "/" && !group) {
			return taken(WORD, text, at + 1)
		} else if (letter === "[" || letter === "]") {
			group = letter === "["
		}
	}
	return null
}
/** What a pattern can follow; after anything else a slash divides. */
const BEFORE_PATTERN = new Set("(,=:[!&|?{;+-*%~^>")
const WORDS_BEFORE_PATTERN = wordsOf("return typeof case do else in of void delete await yield")

/** Reads most languages: their own shapes, and words told apart by what stands beside them. */
const reader =
	(grammar: Grammar): Reader =>
	(text, add) => {
		const word = grammar.word ?? WORD
		// how many braces are open in each `${`: the one that closes at none ends it
		const holes: Array<number> = []
		// up to here a slash was found to begin no pattern
		let divides = 0
		// the last thing read that was not space
		let before = ""
		let at = 0

		const template = (from: number) => {
			let end = from
			while (end < text.length) {
				if (text[end] === "\\") {
					end += 2
				} else if (text[end] === "`") {
					end += 1
					before = "`"
					break
				} else if (text[end] === "$" && text[end + 1] === "{") {
					holes.push(0)
					before = "{"
					break
				} else {
					end += 1
				}
			}
			return Math.min(end, text.length)
		}
		const kindOf = (name: string, from: number, end: number): TokenKind | null => {
			const key = grammar.anyCase === true ? name.toLowerCase() : name
			if (before === "." && text[from - 1] === ".") {
				return text[end] === "(" ? "function" : "property"
			}
			if (grammar.keywords.has(key)) {
				return "keyword"
			}
			const next = nonBlank(text, end)
			if (grammar.soft?.words.has(key) === true && next > end) {
				if (taken(grammar.soft.before, text, next) > next) {
					return "keyword"
				}
			}
			if (text[next] === "(") {
				return "function"
			}
			return grammar.capitals === true && /^\p{Lu}/u.test(name) ? "type" : null
		}

		read: while (at < text.length) {
			const space = taken(SPACE, text, at)
			if (space > at) {
				at = space
				continue
			}
			for (const [kind, shape] of grammar.shapes) {
				const end = typeof shape === "function" ? shape(text, at) : taken(shape, text, at)
				if (end > at) {
					add(at, end, kind)
					if (kind !== "comment") {
						before = "x"
					}
					at = end
					continue read
				}
			}
			const letter = text[at] ?? ""
			if (grammar.script === true) {
				const inside = holes.at(-1)
				if (letter === "`" || (letter === "}" && inside === 0)) {
					if (letter === "}") {
						holes.pop()
					}
					const end = template(at + 1)
					add(at, end, "string")
					// the hole's own `${` is no string
					at = before === "{" ? end + 2 : end
					continue
				}
				if (inside !== undefined && (letter === "{" || letter === "}")) {
					holes[holes.length - 1] = inside + (letter === "{" ? 1 : -1)
				}
				if (
					letter === "/" &&
					at >= divides &&
					(before === "" || BEFORE_PATTERN.has(before) || WORDS_BEFORE_PATTERN.has(before))
				) {
					const end = patternEnd(text, at)
					if (end !== null) {
						add(at, end, "string")
						before = "x"
						at = end
						continue
					}
					divides = lineEnd(text, at)
				}
			}
			const end = taken(word, text, at)
			if (end > at) {
				const name = text.slice(at, end)
				const kind = kindOf(name, at, end)
				if (kind !== null) {
					add(at, end, kind)
				}
				before = kind === "keyword" ? name : "x"
				at = end
				continue
			}
			// `...` spreads: what follows it is no name of what stands before
			before = letter === "." && text[at - 1] === "." ? "" : letter
			at += 1
		}
	}

const SLASHED = [
	["comment", lineComment("//")],
	["comment", blockComment],
] as const

/** Rust's comments hold comments. */
const nestedComment: Shape = (text, at) => {
	if (!text.startsWith("/*", at)) {
		return at
	}
	const edges = /\/\*|\*\//gu
	edges.lastIndex = at + 2
	let open = 1
	for (let edge = edges.exec(text); edge !== null; edge = edges.exec(text)) {
		open += edge[0] === "/*" ? 1 : -1
		if (open === 0) {
			return edges.lastIndex
		}
	}
	return text.length
}
const RAW_RUST = /(?:br|cr|r)(#*)"/uy
const rawRust: Shape = (text, at) => {
	RAW_RUST.lastIndex = at
	const opened = RAW_RUST.exec(text)
	return opened === null ? at : past(text, `"${opened[1] ?? ""}`, RAW_RUST.lastIndex)
}
const DOLLARS = /\$\w*\$/uy
const dollarQuoted: Shape = (text, at) => {
	const end = taken(DOLLARS, text, at)
	return end === at ? at : past(text, text.slice(at, end), end)
}
/** `=begin` to `=end`, each at the start of its line. */
const rubyComment: Shape = (text, at) =>
	text.startsWith("=begin", at) && (at === 0 || text[at - 1] === "\n")
		? lineEnd(text, past(text, "\n=end", at))
		: at

const script = reader({
	shapes: [
		...SLASHED,
		["string", DOUBLE],
		["string", SINGLE],
		["number", NUMBER],
		["property", /[@#][\p{L}_$][\p{L}\p{N}_$.]*/uy],
	],
	keywords: wordsOf(
		"async await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null private protected public return satisfies static super switch this throw true try typeof undefined var void while with yield",
	),
	soft: {
		words: wordsOf(
			"abstract accessor as asserts declare from get global infer is keyof module namespace of out override readonly set type unique using",
		),
		before: /[\p{L}_$"'{[*#(\d]/uy,
	},
	capitals: true,
	script: true,
})

const json = reader({
	shapes: [
		...SLASHED,
		["property", /"(?:\\[\s\S]|[^"\\\n])*"(?=[ \t]*:)/uy],
		["string", DOUBLE],
		["number", /-?\d[\d.]*(?:[eE][+-]?\d+)?/uy],
	],
	keywords: wordsOf("true false null"),
})

const python = reader({
	shapes: [
		["comment", lineComment("#")],
		["string", /[bBfFrRtTuU]{0,2}"""(?:\\[\s\S]|(?!""")[^\\])*(?:""")?/uy],
		["string", /[bBfFrRtTuU]{0,2}'''(?:\\[\s\S]|(?!''')[^\\])*(?:''')?/uy],
		["string", /[bBfFrRtTuU]{0,2}"(?:\\[\s\S]|[^"\\\n])*"?/uy],
		["string", /[bBfFrRtTuU]{0,2}'(?:\\[\s\S]|[^'\\\n])*'?/uy],
		["number", NUMBER],
		["property", DECORATOR],
	],
	keywords: wordsOf(
		"False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield",
	),
	soft: { words: wordsOf("match case type"), before: /[\p{L}_"'[({\d]/uy },
	capitals: true,
})

const go = reader({
	shapes: [
		...SLASHED,
		["string", tripled("`")],
		["string", DOUBLE],
		["string", SINGLE],
		["number", NUMBER],
	],
	keywords: wordsOf(
		"break case chan const continue default defer else fallthrough false for func go goto if import interface iota map nil package range return select struct switch true type var",
	),
	capitals: true,
})

const rust = reader({
	shapes: [
		["comment", lineComment("//")],
		["comment", nestedComment],
		["string", rawRust],
		["string", /[bc]?"(?:\\[\s\S]|[^"\\])*"?/uy],
		["string", /b?'(?:\\(?:u\{[^}\n]*\}|x..|[^\n])|[^\\'\n])'/uy],
		// a lifetime
		["type", /'[\p{L}_][\p{L}\p{N}_]*/uy],
		["property", /#!?\[[^\]\n]*\]?/uy],
		// `1..5` is a range, not a number with two points
		["number", /(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)\w*/uy],
		["function", /[\p{L}_][\p{L}\p{N}_]*!(?!=)/uy],
	],
	keywords: wordsOf(
		"Self as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while yield",
	),
	soft: { words: wordsOf("union"), before: /[\p{L}_]/uy },
	capitals: true,
})

const cFamily = reader({
	shapes: [
		...SLASHED,
		["string", tripled('"""')],
		["string", DOUBLE],
		["string", SINGLE],
		["property", atLineStart(/[ \t]*#[ \t]*[a-z]+/uy)],
		["property", DECORATOR],
		// digits can be grouped as in 1'000
		["number", /(?:0[xXbB][\da-fA-F_']+|\d[\d_]*(?:'\d+)*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)\w*/uy],
	],
	keywords: wordsOf(
		"abstract as async auto await bool boolean break byte case catch char class const constexpr continue default defer delete do double else enum explicit export extends extension extern false final finally float for foreach fun func goto guard if implements import inline instanceof int interface internal let long mutable namespace new nil null nullptr override package private protected protocol public readonly return self short signed sizeof static struct super switch synchronized template this throw throws true try typealias typedef typename union unsigned using val var virtual void volatile when where while yield",
	),
	soft: {
		words: wordsOf(
			"actor companion data delegate in inout is lateinit lazy mutating object open operator out record sealed some string suspend weak",
		),
		before: /[\p{L}_]/uy,
	},
	capitals: true,
})

const ruby = reader({
	shapes: [
		["comment", rubyComment],
		["comment", lineComment("#")],
		["string", LONG_DOUBLE],
		["string", LONG_SINGLE],
		// `::` joins names; `:name` is one
		["string", /:[\p{L}_][\p{L}\p{N}_]*[?!]?/uy],
		["property", /@{1,2}[\p{L}_][\p{L}\p{N}_]*|\$[\p{L}_][\p{L}\p{N}_]*/uy],
		["property", /[\p{L}_][\p{L}\p{N}_]*[?!]?:(?!:)(?=\s)/uy],
		["number", NUMBER],
	],
	word: /::|[\p{L}_][\p{L}\p{N}_]*[?!]?/uy,
	keywords: wordsOf(
		"BEGIN END alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or raise redo require require_relative rescue retry return self super then true undef unless until when while yield",
	),
	capitals: true,
})

const sql = reader({
	shapes: [
		["comment", lineComment("--")],
		["comment", blockComment],
		["string", /'(?:''|[^'])*'?/uy],
		["string", dollarQuoted],
		["property", /"(?:""|[^"\n])*"?|`[^`\n]*`?/uy],
		["number", NUMBER],
	],
	keywords: wordsOf(
		"add all alter and any as asc autoincrement begin between bigint blob boolean by cascade case cast check collate column commit conflict constraint create cross current_date current_time current_timestamp database default delete desc distinct do drop else end except exists explain false fetch filter first for foreign from full function grant group having if ignore in index inner insert int integer intersect into is join json jsonb key last lateral left like limit materialized natural not nothing null nulls numeric offset on or order outer over partition pragma primary real recursive references rename replace returning revoke right rollback row rows select set strict table temp temporary text then timestamp to transaction trigger true truncate union unique update using uuid values varchar view virtual when where window with without",
	),
	anyCase: true,
})

const HERE = /<<-?[ \t]*(["']?)([A-Za-z_]\w*)\1/uy
const SHELL_KEYWORDS = wordsOf(
	"case do done elif else esac exit export fi for function if in local readonly return select set shift source then time trap unset until while",
)
/** What a command can follow: at any other place a word is one of its arguments. */
const BEFORE_COMMAND = new Set("\n;&|(`{")
const WORDS_BEFORE_COMMAND = wordsOf("do elif else if then time until while sudo exec !")
const shell: Reader = (text, add) => {
	// here-documents begun on this line: each is read from the next, in turn
	const here: Array<string> = []
	let command = true
	let at = 0
	while (at < text.length) {
		const letter = text[at] ?? ""
		if (letter === "\n") {
			at += 1
			command = true
			for (const word of here.splice(0)) {
				const from = at
				while (at < text.length) {
					const end = lineEnd(text, at)
					const line = text.slice(at, end)
					at = Math.min(end + 1, text.length)
					if (line.trim() === word) {
						break
					}
				}
				if (at > from) {
					add(from, at, "string")
				}
			}
			continue
		}
		if (letter === " " || letter === "\t") {
			at += 1
			continue
		}
		const fresh = at === 0 || /[\s;&|()]/u.test(text[at - 1] ?? "")
		if (letter === "#" && fresh) {
			const end = lineEnd(text, at)
			add(at, end, "comment")
			at = end
			continue
		}
		HERE.lastIndex = at
		const opened = HERE.exec(text)
		if (opened !== null) {
			here.push(opened[2] ?? "")
			at = HERE.lastIndex
			continue
		}
		const quoted =
			letter === '"' ? taken(LONG_DOUBLE, text, at) : letter === "'" ? past(text, "'", at + 1) : at
		if (quoted > at) {
			add(at, quoted, "string")
			command &&= text[at - 1] === "="
			at = quoted
			continue
		}
		const named = taken(/\$(?:\{[^}\n]*\}?|[A-Za-z_]\w*|[\d@*#?$!-])/uy, text, at)
		if (named > at) {
			add(at, named, "property")
			command &&= text[at - 1] === "="
			at = named
			continue
		}
		const end = taken(/[\p{L}\p{N}_./~+@%:,^-]+/uy, text, at)
		if (end === at) {
			// what is tested between brackets is no command
			command = BEFORE_COMMAND.has(letter) || (command && letter !== "[")
			at += 1
			continue
		}
		const word = text.slice(at, end)
		if (command && text[end] === "=") {
			add(at, end, "property")
			// what is assigned is no command, and what follows it on the line may be
			at = end + 1
			at = taken(/[\p{L}\p{N}_./~+@%:,^-]+/uy, text, at)
			continue
		}
		if (command) {
			const keyword = SHELL_KEYWORDS.has(word)
			add(at, end, keyword ? "keyword" : "function")
			command = WORDS_BEFORE_COMMAND.has(word)
		} else if (word.startsWith("-") && fresh && word.length > 1) {
			add(at, end, "property")
		} else if (word === "in" || word === "do" || word === "then") {
			add(at, end, "keyword")
			command = word !== "in"
		} else if (/^\d+$/u.test(word)) {
			add(at, end, "number")
		}
		at = end
	}
}

const YAML_KEY =
	/(?:"(?:\\.|[^"\\\n])*"|'[^'\n]*'|[^\s#"'&*{}[\],:!|>%@`][^\n#:{}[\],"]*)(?=:(?:\s|$))/uy
const YAML_ITEM = /[&*!][^\s,\]}]+/uy
const YAML_PLAIN = /[^\n,\]}#]+/uy
const YAML_WORD = /^(?:true|false|null|yes|no|on|off|~)$/iu
const YAML_NUMBER = /^[+-]?(?:\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?|0x[\da-fA-F]+)$/u
/** What begins a block of text: nothing but a remark may follow it on its line. */
const YAML_BLOCK = /[|>][+\-\d]*[ \t]*(?:#[^\n]*)?(?=\n|$)/uy
const yaml: Reader = (text, add) => {
	let at = 0
	while (at < text.length) {
		const start = at
		at = nonBlank(text, at)
		// how far in stands what a block of text belongs to: its key, or the dash of its item
		let indent = at - start
		// a line at a time; a value in quotes may take it over several
		let ended = false
		while (at < text.length && !ended) {
			const letter = text[at] ?? ""
			const next = text[at + 1]
			if (letter === "\n") {
				at += 1
				ended = true
			} else if (letter === " " || letter === "\t" || letter === "\r") {
				at += 1
			} else if (letter === "#" && (at === 0 || /\s/u.test(text[at - 1] ?? ""))) {
				const end = lineEnd(text, at)
				add(at, end, "comment")
				at = end
			} else if (at === start && (text.startsWith("---", at) || text.startsWith("...", at))) {
				add(at, at + 3, "keyword")
				at += 3
			} else if ((letter === "-" || letter === "?") && (next === " " || next === "\n")) {
				indent = at - start
				at += 1
			} else if ("{}[],:".includes(letter)) {
				at += 1
			} else if ((letter === "|" || letter === ">") && taken(YAML_BLOCK, text, at) > at) {
				// every line set further in than the one that began it
				const from = at
				at = lineEnd(text, at)
				while (at < text.length) {
					const line = at + 1
					const inner = nonBlank(text, line)
					if (inner < text.length && text[inner] !== "\n" && inner - line <= indent) {
						break
					}
					at = lineEnd(text, line)
				}
				add(from, at, "string")
			} else {
				const key = taken(YAML_KEY, text, at)
				const item = key > at ? at : taken(YAML_ITEM, text, at)
				if (key > at) {
					indent = at - start
					add(at, key, "property")
					at = key
				} else if (item > at) {
					add(at, item, "type")
					at = item
				} else if (letter === '"' || letter === "'") {
					const end = taken(letter === '"' ? LONG_DOUBLE : LONG_SINGLE, text, at)
					add(at, end, "string")
					at = end
				} else {
					const end = Math.max(taken(YAML_PLAIN, text, at), at + 1)
					const value = text.slice(at, end).trimEnd()
					if (YAML_WORD.test(value)) {
						add(at, at + value.length, "keyword")
					} else if (YAML_NUMBER.test(value)) {
						add(at, at + value.length, "number")
					}
					at = end
				}
			}
		}
	}
}

const toml = reader({
	shapes: [
		["comment", lineComment("#")],
		["type", atLineStart(/[ \t]*\[\[?[^\]\n]*\]\]?/uy)],
		["property", atLineStart(/[ \t]*[\w"-][\w".-]*(?=[ \t]*=)/uy)],
		["property", /[\w-]+(?=[ \t]*=)/uy],
		["string", tripled('"""')],
		["string", tripled("'''")],
		["string", DOUBLE],
		["string", /'[^'\n]*'?/uy],
		["number", /[+-]?\d[\w.:+-]*/uy],
	],
	keywords: wordsOf("true false inf nan"),
})

const CSS_NAME = /-{0,2}[a-zA-Z_][\w-]*/uy
const CSS_NUMBER = /#[\da-fA-F]{3,8}\b|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:%|[a-zA-Z]+)?/uy
const CSS_SELECTS = /[.#]-?[A-Za-z_][\w-]*|::?[a-z-]+/uy
const css: Reader = (text, add) => {
	/** Comments and strings, wherever they stand: where one ends. */
	const quiet = (at: number, say: boolean) => {
		const comment = blockComment(text, at)
		const end =
			comment > at
				? comment
				: text[at] === '"'
					? taken(DOUBLE, text, at)
					: text[at] === "'"
						? taken(SINGLE, text, at)
						: at
		if (say && end > at) {
			add(at, end, comment > at ? "comment" : "string")
		}
		return end
	}
	let at = 0
	while (at < text.length) {
		// up to its `;` or brace: before an opening one stand selectors, else a property and its value
		let end = at
		while (end < text.length && !";{}".includes(text[end] ?? "")) {
			end = Math.max(quiet(end, false), end + 1)
		}
		const selects = text[end] === "{"
		let named = false
		while (at < end) {
			const passed = quiet(at, true)
			if (passed > at) {
				at = passed
				continue
			}
			const letter = text[at] ?? ""
			const rule = letter === "@" || letter === "!" ? taken(/[@!][\w-]+/uy, text, at) : at
			const chosen = selects ? taken(CSS_SELECTS, text, at) : at
			const number = chosen > at ? at : taken(CSS_NUMBER, text, at)
			const name = taken(CSS_NAME, text, at)
			if (rule > at) {
				add(at, rule, "keyword")
				// what an at-rule takes is no property
				named = true
				at = rule
			} else if (chosen > at) {
				add(at, chosen, "type")
				at = chosen
			} else if (number > at) {
				add(at, number, "number")
				at = number
			} else if (name > at) {
				if (text[name] === "(") {
					add(at, name, "function")
				} else if (text.startsWith("--", at) || (!selects && !named)) {
					add(at, name, "property")
				}
				named = true
				at = name
			} else {
				at += 1
			}
		}
		at = end + 1
	}
}

const TAG = /<\/?[a-zA-Z][\w:.-]*/uy
const ATTRIBUTE = /[^\s"'<>/=]+/uy
const BARE_VALUE = /[^\s"'>]+/uy
const html: Reader = (text, add) => {
	let at = 0
	while (at < text.length) {
		at = text.indexOf("<", at)
		if (at === -1) {
			return
		}
		if (text.startsWith("<!--", at)) {
			const end = past(text, "-->", at + 4)
			add(at, end, "comment")
			at = end
			continue
		}
		if (text[at + 1] === "!" || text[at + 1] === "?") {
			const end = past(text, ">", at)
			add(at, end, "keyword")
			at = end
			continue
		}
		const opened = taken(TAG, text, at)
		if (opened === at) {
			at += 1
			continue
		}
		const name = text.slice(at + 1, opened).toLowerCase()
		add(at, opened, "keyword")
		at = opened
		let value = false
		while (at < text.length && text[at] !== ">") {
			const letter = text[at] ?? ""
			const end =
				letter === '"' || letter === "'"
					? past(text, letter, at + 1)
					: taken(value ? BARE_VALUE : ATTRIBUTE, text, at)
			if (end > at) {
				add(at, end, value || letter === '"' || letter === "'" ? "string" : "property")
				value = false
				at = end
			} else {
				value = letter === "=" || (value && /\s/u.test(letter))
				at += 1
			}
		}
		if (at < text.length) {
			add(at, at + 1, "keyword")
			at += 1
		}
		if (name === "script" || name === "style") {
			const close = text.indexOf(`</${name}`, at)
			const end = close === -1 ? text.length : close
			const from = at
			;(name === "script" ? script : css)(text.slice(from, end), (a, b, kind) =>
				add(from + a, from + b, kind),
			)
			at = end
		}
	}
}

/** A grammar's name. One serves several languages: "script" is TypeScript and JavaScript, "c" the C family. */
export const Language = /* @__PURE__ */ Schema.Literals([
	"script",
	"json",
	"python",
	"go",
	"rust",
	"c",
	"ruby",
	"shell",
	"sql",
	"yaml",
	"toml",
	"css",
	"html",
])
export type Language = typeof Language.Type

const READERS: Readonly<Record<Language, Reader>> = {
	script,
	json,
	python,
	go,
	rust,
	c: cFamily,
	ruby,
	shell,
	sql,
	yaml,
	toml,
	css,
	html,
}

/** What a fence or a file's ending calls each. */
const NAMES: Readonly<Record<Language, string>> = {
	script: "ts tsx mts cts js jsx mjs cjs typescript javascript",
	json: "json jsonc json5 webmanifest",
	python: "py pyi python python3",
	go: "go golang",
	rust: "rs rust",
	c: "c h cc cpp cxx hpp c++ cs csharp c# java kt kts kotlin swift m objc",
	ruby: "rb ruby rake gemspec",
	shell: "sh bash zsh shell console env",
	sql: "sql sqlite postgres postgresql mysql",
	yaml: "yaml yml",
	toml: "toml",
	css: "css scss less",
	html: "html htm xml svg vue svelte",
}
const LANGUAGES: ReadonlyMap<string, Language> = new Map(
	Language.literals.flatMap((language) =>
		NAMES[language].split(" ").map((name) => [name, language] as const),
	),
)

/** The grammar a fence names: "ts", "TypeScript", "bash"; null where there is none for it. */
export const languageOf = (name: string): Language | null =>
	LANGUAGES.get(name.trim().toLowerCase()) ?? null

/** The grammar of a file, by its name; null where there is none for it. */
export const languageOfPath = (path: string): Language | null => {
	const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase()
	return /^(?:gemfile|rakefile)$/u.test(name)
		? "ruby"
		: name.includes(".")
			? languageOf(name.slice(name.lastIndexOf(".") + 1))
			: null
}

const lineCount = (text: string) => {
	let lines = 1
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) {
		lines += 1
	}
	return lines
}

/** The text's tokens in order, none over another; none at all for a text too large to colour. */
const tokenize = (text: string, language: Language): ReadonlyArray<Token> => {
	const tokens: Array<Token> = []
	if (text.length <= MOST_LETTERS && lineCount(text) <= MOST_LINES) {
		READERS[language](text, (from, to, kind) => {
			tokens.push({ from, to, kind })
		})
	}
	return tokens
}

/** What of the tokens falls between two places, counted from the first. */
export const cut = (tokens: ReadonlyArray<Token>, from: number, to: number): ReadonlyArray<Token> =>
	tokens.flatMap((token) =>
		Math.min(token.to, to) > Math.max(token.from, from)
			? [
					{
						from: Math.max(token.from, from) - from,
						to: Math.min(token.to, to) - from,
						kind: token.kind,
					},
				]
			: [],
	)

/** The tokens of each line, counted from its start: one over several lines is in each of them. */
const byLine = (
	text: string,
	tokens: ReadonlyArray<Token>,
): ReadonlyArray<ReadonlyArray<Token>> => {
	const lines: Array<ReadonlyArray<Token>> = []
	let start = 0
	let first = 0
	for (const line of tokens.length === 0 ? [] : text.split("\n")) {
		const end = start + line.length
		let last = first
		while ((tokens[last]?.from ?? Infinity) < end) {
			last += 1
		}
		lines.push(cut(tokens.slice(first, last), start, end))
		start = end + 1
		// the last one may go on into the next line
		first = Math.max(first, last - 1)
	}
	return lines
}

interface Coloured {
	readonly tokens: ReadonlyArray<Token>
	/** each line's own, from the first */
	readonly lines: ReadonlyArray<ReadonlyArray<Token>>
}

// a view runs often (each word of a reply that streams in), and most of its texts are as they were
const known: Array<{
	readonly text: string
	readonly language: Language
	readonly value: Coloured
}> = []

/** A text's colours, whole, so a line inside a long comment or string is coloured as what it is in. */
export const coloured = (text: string, language: Language): Coloured => {
	const hit = known.find((each) => each.language === language && each.text === text)
	if (hit !== undefined) {
		return hit.value
	}
	const tokens = tokenize(text, language)
	const value = { tokens, lines: byLine(text, tokens) }
	known.unshift({ text, language, value })
	if (known.length > 64) {
		known.pop()
	}
	return value
}
