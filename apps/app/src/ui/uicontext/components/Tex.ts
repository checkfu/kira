import { Predicate } from "effect"

/**
 * Typeset math from TeX: the common subset people write by hand (fractions, roots, scripts, Greek
 * letters, operators, delimiters, text and spacing), read into a small tree the page lays out with
 * plain elements. No script runs and no library is loaded; what isn't in the subset is reported, not
 * guessed, so the page can show the source as written.
 *
 * @module
 */

/** How a run of text sets: a variable (italic), a number or word (upright), bold, an operator with air around it. */
export type TexStyle =
	| "var"
	| "upright"
	| "bold"
	| "bin"
	| "rel"
	| "punct"
	| "big"
	| "open"
	| "close"

export type Tex =
	| { readonly _tag: "text"; readonly text: string; readonly style: TexStyle }
	| { readonly _tag: "row"; readonly children: ReadonlyArray<Tex> }
	| { readonly _tag: "space"; readonly em: number }
	| { readonly _tag: "frac"; readonly numerator: Tex; readonly denominator: Tex }
	| { readonly _tag: "sqrt"; readonly body: Tex; readonly index?: Tex }
	| { readonly _tag: "script"; readonly base: Tex; readonly sup?: Tex; readonly sub?: Tex }
	| { readonly _tag: "over"; readonly body: Tex; readonly mark: string }
	| {
			readonly _tag: "matrix"
			readonly rows: ReadonlyArray<ReadonlyArray<Tex>>
			readonly open: string
			readonly close: string
	  }

/** The character a command writes, by the command's name. */
interface Glyphs {
	readonly [command: string]: string
}

const GREEK: Glyphs = {
	alpha: "α",
	beta: "β",
	gamma: "γ",
	delta: "δ",
	epsilon: "ϵ",
	varepsilon: "ε",
	zeta: "ζ",
	eta: "η",
	theta: "θ",
	vartheta: "ϑ",
	iota: "ι",
	kappa: "κ",
	lambda: "λ",
	mu: "μ",
	nu: "ν",
	xi: "ξ",
	pi: "π",
	varpi: "ϖ",
	rho: "ρ",
	varrho: "ϱ",
	sigma: "σ",
	varsigma: "ς",
	tau: "τ",
	upsilon: "υ",
	phi: "ϕ",
	varphi: "φ",
	chi: "χ",
	psi: "ψ",
	omega: "ω",
	Gamma: "Γ",
	Delta: "Δ",
	Theta: "Θ",
	Lambda: "Λ",
	Xi: "Ξ",
	Pi: "Π",
	Sigma: "Σ",
	Upsilon: "Υ",
	Phi: "Φ",
	Psi: "Ψ",
	Omega: "Ω",
}

/** A symbol and how it sits among its neighbours, by its command's name. */
interface Symbols {
	readonly [command: string]: readonly [string, TexStyle]
}

const SYMBOLS: Symbols = {
	times: ["×", "bin"],
	cdot: ["⋅", "bin"],
	pm: ["±", "bin"],
	mp: ["∓", "bin"],
	div: ["÷", "bin"],
	ast: ["∗", "bin"],
	star: ["⋆", "bin"],
	circ: ["∘", "bin"],
	oplus: ["⊕", "bin"],
	otimes: ["⊗", "bin"],
	cup: ["∪", "bin"],
	cap: ["∩", "bin"],
	wedge: ["∧", "bin"],
	vee: ["∨", "bin"],
	setminus: ["∖", "bin"],
	land: ["∧", "bin"],
	lor: ["∨", "bin"],
	leq: ["≤", "rel"],
	le: ["≤", "rel"],
	geq: ["≥", "rel"],
	ge: ["≥", "rel"],
	neq: ["≠", "rel"],
	ne: ["≠", "rel"],
	approx: ["≈", "rel"],
	equiv: ["≡", "rel"],
	sim: ["∼", "rel"],
	simeq: ["≃", "rel"],
	cong: ["≅", "rel"],
	propto: ["∝", "rel"],
	ll: ["≪", "rel"],
	gg: ["≫", "rel"],
	in: ["∈", "rel"],
	notin: ["∉", "rel"],
	ni: ["∋", "rel"],
	subset: ["⊂", "rel"],
	supset: ["⊃", "rel"],
	subseteq: ["⊆", "rel"],
	supseteq: ["⊇", "rel"],
	to: ["→", "rel"],
	rightarrow: ["→", "rel"],
	leftarrow: ["←", "rel"],
	leftrightarrow: ["↔", "rel"],
	Rightarrow: ["⇒", "rel"],
	Leftarrow: ["⇐", "rel"],
	Leftrightarrow: ["⇔", "rel"],
	implies: ["⟹", "rel"],
	iff: ["⟺", "rel"],
	mapsto: ["↦", "rel"],
	perp: ["⊥", "rel"],
	parallel: ["∥", "rel"],
	mid: ["∣", "rel"],
	infty: ["∞", "upright"],
	partial: ["∂", "upright"],
	nabla: ["∇", "upright"],
	forall: ["∀", "upright"],
	exists: ["∃", "upright"],
	neg: ["¬", "upright"],
	lnot: ["¬", "upright"],
	emptyset: ["∅", "upright"],
	varnothing: ["∅", "upright"],
	hbar: ["ℏ", "upright"],
	ell: ["ℓ", "var"],
	Re: ["ℜ", "upright"],
	Im: ["ℑ", "upright"],
	aleph: ["ℵ", "upright"],
	prime: ["′", "upright"],
	ldots: ["…", "upright"],
	dots: ["…", "upright"],
	cdots: ["⋯", "upright"],
	vdots: ["⋮", "upright"],
	ddots: ["⋱", "upright"],
	degree: ["°", "upright"],
	angle: ["∠", "upright"],
	triangle: ["△", "upright"],
	sum: ["∑", "big"],
	prod: ["∏", "big"],
	int: ["∫", "big"],
	iint: ["∬", "big"],
	oint: ["∮", "big"],
	bigcup: ["⋃", "big"],
	bigcap: ["⋂", "big"],
	coprod: ["∐", "big"],
	langle: ["⟨", "open"],
	rangle: ["⟩", "close"],
	lceil: ["⌈", "open"],
	rceil: ["⌉", "close"],
	lfloor: ["⌊", "open"],
	rfloor: ["⌋", "close"],
	lbrace: ["{", "open"],
	rbrace: ["}", "close"],
	"{": ["{", "open"],
	"}": ["}", "close"],
	"%": ["%", "upright"],
	$: ["$", "upright"],
	"&": ["&", "upright"],
	"#": ["#", "upright"],
	_: ["_", "upright"],
	"|": ["‖", "upright"],
	",": ["", "upright"],
}

/** Functions set upright: `\sin x`, `\lim_{n}`. */
const FUNCTIONS = new Set([
	"sin",
	"cos",
	"tan",
	"cot",
	"sec",
	"csc",
	"arcsin",
	"arccos",
	"arctan",
	"sinh",
	"cosh",
	"tanh",
	"log",
	"ln",
	"lg",
	"exp",
	"lim",
	"liminf",
	"limsup",
	"max",
	"min",
	"sup",
	"inf",
	"det",
	"dim",
	"gcd",
	"ker",
	"deg",
	"arg",
	"Pr",
	"mod",
])

/** How wide a space is, in ems, by its command. */
interface Spaces {
	readonly [command: string]: number
}

const SPACES: Spaces = {
	",": 0.17,
	":": 0.22,
	";": 0.28,
	"!": -0.17,
	quad: 1,
	qquad: 2,
	" ": 0.28,
}

const ACCENTS: Glyphs = {
	hat: "^",
	bar: "‾",
	overline: "‾",
	vec: "→",
	dot: "˙",
	ddot: "¨",
	tilde: "~",
	widehat: "^",
	widetilde: "~",
	underline: "_",
}

/** The brackets a matrix is drawn between, by its environment's name. */
interface Matrices {
	readonly [environment: string]: readonly [string, string]
}

const MATRICES: Matrices = {
	matrix: ["", ""],
	pmatrix: ["(", ")"],
	bmatrix: ["[", "]"],
	Bmatrix: ["{", "}"],
	vmatrix: ["|", "|"],
	Vmatrix: ["‖", "‖"],
	cases: ["{", ""],
}

class Failure extends Error {
	readonly _tag = "TexFailure"
}

const text = (value: string, style: TexStyle): Tex => ({ _tag: "text", text: value, style })
const row = (children: ReadonlyArray<Tex>): Tex =>
	children.length === 1 && children[0] !== undefined ? children[0] : { _tag: "row", children }

const BIN = new Set(["+", "-", "−", "*", "/"])
const REL = new Set(["=", "<", ">"])
const PUNCT = new Set([",", ";", "!", "?"])

/** The most nested groups, matrices and commands one formula can hold. */
const DEPTH = 24

const parse = (source: string): Tex => {
	let at = 0
	const peek = () => source[at]
	const word = () => {
		const m = /^[A-Za-z]+/u.exec(source.slice(at))
		if (m === null) {
			return undefined
		}
		at += m[0].length
		return m[0]
	}

	/** One argument: a `{group}` or a single token. */
	const argument = (depth: number): Tex => {
		while (peek() === " ") {
			at++
		}
		if (at >= source.length) {
			throw new Failure("missing argument")
		}
		if (peek() === "{") {
			at++
			const body = sequence(depth + 1, "}")
			if (peek() !== "}") {
				throw new Failure("unclosed group")
			}
			at++
			return body
		}
		const atom = single(depth + 1)
		if (atom === undefined) {
			throw new Failure("missing argument")
		}
		return atom
	}

	const rawGroup = (): string => {
		while (peek() === " ") {
			at++
		}
		if (peek() !== "{") {
			throw new Failure("missing text")
		}
		let level = 0
		const start = at + 1
		for (; at < source.length; at++) {
			if (source[at] === "{") {
				level++
			} else if (source[at] === "}" && --level === 0) {
				at++
				return source.slice(start, at - 1)
			}
		}
		throw new Failure("unclosed group")
	}

	const environment = (name: string, depth: number): Tex => {
		const kind = MATRICES[name]
		if (kind === undefined) {
			throw new Failure(`unsupported environment ${name}`)
		}
		const end = `\\end{${name}}`
		const stop = source.indexOf(end, at)
		if (stop < 0) {
			throw new Failure("unclosed environment")
		}
		const body = source.slice(at, stop)
		at = stop + end.length
		const rows = body
			.split(/\\\\/u)
			.map((line) => line.trim())
			.filter((line) => line !== "")
			.map((line) => line.split(/(?<!\\)&/u).map((cell) => parse(cell.trim())))
		void depth
		return { _tag: "matrix", rows, open: kind[0], close: kind[1] }
	}

	const command = (depth: number): Tex | undefined => {
		at++ // the backslash
		const next = peek()
		if (next === undefined) {
			throw new Failure("a lone backslash")
		}
		const name = /^[A-Za-z]/u.test(next) ? (word() ?? next) : next
		if (!/^[A-Za-z]/u.test(next)) {
			at++
		}
		if (name === "\\") {
			return undefined
		}
		const space = SPACES[name]
		if (space !== undefined) {
			return { _tag: "space", em: space }
		}
		const greek = GREEK[name]
		if (greek !== undefined) {
			return text(greek, "var")
		}
		const symbol = SYMBOLS[name]
		if (symbol !== undefined) {
			return symbol[0] === "" ? { _tag: "space", em: 0.17 } : text(symbol[0], symbol[1])
		}
		if (FUNCTIONS.has(name)) {
			return text(name === "Pr" ? "Pr" : name, "upright")
		}
		switch (name) {
			case "frac":
			case "dfrac":
			case "tfrac": {
				const numerator = argument(depth)
				return { _tag: "frac", numerator, denominator: argument(depth) }
			}
			case "binom": {
				const numerator = argument(depth)
				return { _tag: "matrix", rows: [[numerator], [argument(depth)]], open: "(", close: ")" }
			}
			case "sqrt": {
				let index: Tex | undefined
				if (peek() === "[") {
					const stop = source.indexOf("]", at)
					if (stop < 0) {
						throw new Failure("unclosed index")
					}
					index = parse(source.slice(at + 1, stop))
					at = stop + 1
				}
				const body = argument(depth)
				return index === undefined ? { _tag: "sqrt", body } : { _tag: "sqrt", body, index }
			}
			case "text":
			case "textrm":
			case "mathrm":
			case "operatorname":
			case "mbox":
				return text(name === "mathrm" ? flatten(argument(depth)) : rawGroup(), "upright")
			case "mathbf":
			case "boldsymbol":
			case "bm":
			case "textbf":
				return text(flatten(argument(depth)), "bold")
			case "mathit":
			case "mathcal":
			case "mathbb":
			case "mathsf":
			case "mathbfit":
				return mathFont(name, flatten(argument(depth)))
			case "left":
			case "right": {
				while (peek() === " ") {
					at++
				}
				if (peek() === "\\") {
					const c = command(depth)
					return c === undefined ? undefined : c
				}
				const delim = peek()
				if (delim === undefined) {
					throw new Failure("missing delimiter")
				}
				at++
				return delim === "." ? undefined : text(delim, name === "left" ? "open" : "close")
			}
			case "big":
			case "Big":
			case "bigg":
			case "Bigg":
			case "bigl":
			case "bigr":
			case "Bigl":
			case "Bigr": {
				const c = single(depth + 1)
				return c
			}
			case "begin": {
				const env = rawGroup()
				return environment(env, depth)
			}
			case "limits":
			case "nolimits":
			case "displaystyle":
			case "textstyle":
			case "scriptstyle":
				return undefined
			default: {
				const accent = ACCENTS[name]
				if (accent !== undefined) {
					return { _tag: "over", body: argument(depth), mark: accent }
				}
				throw new Failure(`unsupported command \\${name}`)
			}
		}
	}

	/** One token and its `^`/`_` scripts. */
	const single = (depth: number): Tex | undefined => {
		if (depth > DEPTH) {
			throw new Failure("too deeply nested")
		}
		const c = peek()
		if (c === undefined) {
			return undefined
		}
		if (c === "\\") {
			const atom = command(depth)
			if (atom === undefined) {
				return undefined
			}
			return atom
		}
		if (c === "{") {
			at++
			const body = sequence(depth + 1, "}")
			if (peek() !== "}") {
				throw new Failure("unclosed group")
			}
			at++
			return body
		}
		if (c === "}" || c === "^" || c === "_") {
			throw new Failure(`unexpected ${c}`)
		}
		if (c === " " || c === "\n" || c === "\t") {
			at++
			return undefined
		}
		const digits = /^\d+(?:\.\d+)?/u.exec(source.slice(at))
		if (digits !== null) {
			at += digits[0].length
			return text(digits[0], "upright")
		}
		at++
		if (c === "'") {
			return text("′", "upright")
		}
		if (BIN.has(c)) {
			return text(c === "-" ? "−" : c, "bin")
		}
		if (REL.has(c)) {
			return text(c, "rel")
		}
		if (PUNCT.has(c)) {
			return text(c, "punct")
		}
		if (c === "(" || c === "[") {
			return text(c, "open")
		}
		if (c === ")" || c === "]") {
			return text(c, "close")
		}
		if (c === "|" || c === ":" || c === "~") {
			return text(c === "~" ? " " : c, "upright")
		}
		if (/\p{L}/u.test(c)) {
			return text(c, "var")
		}
		return text(c, "upright")
	}

	const sequence = (depth: number, until: string | undefined): Tex => {
		const out: Array<Tex> = []
		for (;;) {
			const c = peek()
			if (c === undefined || (until !== undefined && c === until)) {
				break
			}
			if (c === "^" || c === "_") {
				const base = out.pop() ?? text("", "upright")
				at++
				let sup: Tex | undefined
				let sub: Tex | undefined
				let marker: string | undefined = c
				while (marker !== undefined) {
					const part = argument(depth)
					if (marker === "^") {
						if (sup !== undefined) {
							throw new Failure("double superscript")
						}
						sup = part
					} else {
						if (sub !== undefined) {
							throw new Failure("double subscript")
						}
						sub = part
					}
					const n = peek()
					marker = n === "^" || n === "_" ? n : undefined
					if (marker !== undefined) {
						at++
					}
				}
				out.push({
					_tag: "script",
					base,
					...(sup === undefined ? {} : { sup }),
					...(sub === undefined ? {} : { sub }),
				})
				continue
			}
			let atom = single(depth)
			if (
				atom !== undefined &&
				atom._tag === "text" &&
				atom.style === "bin" &&
				(atom.text === "−" || atom.text === "+")
			) {
				// a sign at the start, or after another operator or an opening bracket, hugs what follows
				const before = out.at(-1)
				const unary =
					before === undefined ||
					(before._tag === "text" &&
						(before.style === "bin" ||
							before.style === "rel" ||
							before.style === "open" ||
							before.style === "punct"))
				if (unary) {
					atom = text(atom.text, "upright")
				}
			}
			if (atom !== undefined) {
				out.push(atom)
			}
		}
		return row(out)
	}

	const result = sequence(0, undefined)
	if (at < source.length) {
		throw new Failure(`unexpected ${source[at]}`)
	}
	return result
}

const mathFont = (name: string, value: string): Tex => {
	if (name === "mathbb") {
		const doubled: Glyphs = {
			R: "ℝ",
			N: "ℕ",
			Z: "ℤ",
			Q: "ℚ",
			C: "ℂ",
			P: "ℙ",
			H: "ℍ",
			E: "𝔼",
		}
		return text(Array.from(value, (ch) => doubled[ch] ?? ch).join(""), "upright")
	}
	if (name === "mathcal") {
		return text(value, "var")
	}
	if (name === "mathsf") {
		return text(value, "upright")
	}
	return text(value, "var")
}

/** The plain text of a tree, for fonts and for labels. */
export const flatten = (tex: Tex): string => {
	switch (tex._tag) {
		case "text":
			return tex.text
		case "row":
			return tex.children.map(flatten).join("")
		case "space":
			return tex.em >= 0.25 ? " " : ""
		case "frac":
			return `(${flatten(tex.numerator)})/(${flatten(tex.denominator)})`
		case "sqrt":
			return `√(${flatten(tex.body)})`
		case "script":
			return `${flatten(tex.base)}${tex.sub === undefined ? "" : `_${flatten(tex.sub)}`}${tex.sup === undefined ? "" : `^${flatten(tex.sup)}`}`
		case "over":
			return flatten(tex.body)
		case "matrix":
			return tex.rows.map((cells) => cells.map(flatten).join(", ")).join("; ")
	}
}

/** The formula, or `undefined` when the source holds something outside the subset (so the page shows the source). */
export const parseTex = (source: string): Tex | undefined => {
	const trimmed = source.trim()
	if (trimmed === "" || trimmed.length > 4000) {
		return undefined
	}
	try {
		return parse(trimmed)
	} catch (error) {
		if (Predicate.isTagged(error, "TexFailure")) {
			return undefined
		}
		throw error
	}
}
