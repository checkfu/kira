import type { Definition, Problem } from "./Automations.ts"
import { SECRET_PATH, SECRET_SHOWN } from "./WebHeaders.ts"

// A format step reshapes what a run holds into text, or into JSON when its template is JSON. It runs
// as a code step of its own, with no tools: the script below fills each `{{path}}` of the template
// from the trigger and the steps before, and a path may be followed by formatters,
// `{{trigger.body.title | trim | truncate:60}}`. This table is the one list of them: saving checks a
// template against it, the script does what it says, and a test runs the script on each.

/** What a formatter takes after its colon. */
type Argument = "none" | "count" | "shift" | "text" | "pairs" | "day"

/** The formatters: what each says in words, and what it takes. */
export const FORMATTERS = [
	{ name: "upper", takes: "none", words: "UPPER CASE" },
	{ name: "lower", takes: "none", words: "lower case" },
	{ name: "trim", takes: "none", words: "no spaces at either end" },
	{ name: "truncate", takes: "count", words: "cut to a number of letters, with … when cut" },
	{ name: "shift", takes: "shift", words: "a date moved: +3d, -2h, +1w, +1mo, +15m" },
	{ name: "date", takes: "day", words: "a date as day (2026-12-15), time (09:30) or iso" },
	{ name: "number", takes: "count", words: "a number with this many decimals" },
	{ name: "pick", takes: "text", words: "one field of a JSON value: a.b.c" },
	{ name: "default", takes: "text", words: "this, when there is nothing" },
	{ name: "map", takes: "pairs", words: "a lookup: open=Open,closed=Done" },
] as const satisfies ReadonlyArray<{ name: string; takes: Argument; words: string }>

export type FormatterName = (typeof FORMATTERS)[number]["name"]

/** How many formatters a path may be followed by. */
export const CHAIN_MOST = 6

/** Each `{{…}}` of a text, inside the braces; one never closed has no second group. */
const FILLED = /\{\{([^}]*)(\}\})?/gu

const UNITS = ["m", "h", "d", "w", "mo"] as const
const SHIFT = /^[+-]\d{1,4}(?:m|h|d|w|mo)$/u
const DAY_FORMATS = ["day", "time", "iso"] as const

/** What is wrong with one formatter and its argument, or nothing. */
const formatterProblem = (name: string, argument: string | undefined): string | null => {
	const known = FORMATTERS.find((each) => each.name === name)
	if (known === undefined) {
		return `"${name}" is not a formatter. They are ${FORMATTERS.map((each) => each.name).join(", ")}.`
	}
	switch (known.takes) {
		case "none":
			return argument === undefined ? null : `${name} takes nothing after it.`
		case "count":
			return argument !== undefined && /^\d{1,3}$/u.test(argument)
				? null
				: `${name} takes a number: ${name}:2.`
		case "shift":
			return argument !== undefined && SHIFT.test(argument)
				? null
				: `${name} takes an amount of time: ${name}:+3d (${UNITS.join(", ")}).`
		case "day":
			return argument !== undefined && DAY_FORMATS.some((each) => each === argument)
				? null
				: `${name} takes ${DAY_FORMATS.join(", ")}: ${name}:day.`
		case "text":
			return argument !== undefined && argument !== "" ? null : `${name} takes a value: ${name}:x.`
		case "pairs":
			return argument !== undefined &&
				argument.split(",").every((pair) => pair.includes("=") && !pair.startsWith("="))
				? null
				: `${name} takes pairs: ${name}:open=Open,closed=Done.`
	}
}

/** What is wrong with a template's formatters, in words, one for each. */
export const formatProblems = (template: string): ReadonlyArray<string> => {
	const problems: Array<string> = []
	if (template.trim() === "") {
		return ["There is nothing to format: write what it should make."]
	}
	for (const found of template.matchAll(FILLED)) {
		if (found[2] === undefined) {
			continue
		}
		const [path, ...chain] = (found[1] ?? "").split("|").map((part) => part.trim())
		if (path === undefined || path === "") {
			problems.push("A {{ }} has no path in it.")
			continue
		}
		if (chain.length > CHAIN_MOST) {
			problems.push(`${path} has more than ${CHAIN_MOST} formatters after it.`)
		}
		for (const each of chain) {
			const at = each.indexOf(":")
			const why = formatterProblem(
				at === -1 ? each : each.slice(0, at),
				at === -1 ? undefined : each.slice(at + 1),
			)
			if (why !== null) {
				problems.push(`${path}: ${why}`)
			}
		}
	}
	return problems
}

/** Why a format step's template cannot be sent, step by step. */
export const formatProblemsOf = (definition: Definition): ReadonlyArray<Problem> =>
	Object.entries(definition.steps).flatMap(([name, step]) =>
		step.kind === "transform"
			? formatProblems(step.template).map((why) => ({ step: name, why }))
			: [],
	)

/**
 * The script of a format step, run by the agent service as a code step: Checkfu hands it the
 * trigger and each step's answer as `trigger` and `nodes`. It fills the template and answers the
 * text, or its JSON when the template is JSON: each string inside is filled, so a value with a
 * quote in it cannot break it, and a string that is one `{{path}}` alone keeps the value's own
 * type. Anything it cannot make sense of stops the step with a sentence.
 */
export const formatScript = (template: string): string =>
	[
		"const scope = { trigger, nodes };",
		'const read = (path) => path.trim().split(".").reduce((at, key) => (at === null || at === undefined ? undefined : at[key]), scope);',
		`const secret = ${SECRET_PATH.toString()};`,
		`const SECRET_SHOWN = ${JSON.stringify(SECRET_SHOWN)};`,
		"const empty = (value) => value === undefined || value === null || value === '';",
		"const text = (value) => empty(value) ? '' : typeof value === 'string' ? value : JSON.stringify(value);",
		"const when = (path, value) => { const moment = typeof value === 'number' ? new Date(value) : new Date(String(value)); if (Number.isNaN(moment.getTime())) { throw new Error(path + ': \"' + text(value) + '\" is not a date.'); } return moment; };",
		"const two = (n) => String(n).padStart(2, '0');",
		"const SHIFTS = { m: 60000, h: 3600000, d: 86400000, w: 604800000 };",
		"const formatters = {",
		"  upper: (value) => text(value).toUpperCase(),",
		"  lower: (value) => text(value).toLowerCase(),",
		"  trim: (value) => text(value).trim(),",
		String.raw`  truncate: (value, count) => { const words = text(value); const most = Number(count); return words.length <= most ? words : words.slice(0, Math.max(0, most - 1)) + '\u2026'; },`,
		String.raw`  shift: (value, amount, path) => { if (empty(value)) { return ''; } const moment = when(path, value); const found = amount.match(/^([+-]\d+)(mo|m|h|d|w)$/u); if (found === null) { throw new Error(path + ': "' + amount + '" is not an amount of time.'); } if (found[2] === 'mo') { moment.setUTCMonth(moment.getUTCMonth() + Number(found[1])); } else { moment.setTime(moment.getTime() + Number(found[1]) * SHIFTS[found[2]]); } return moment.toISOString(); },`,
		"  date: (value, how, path) => { if (empty(value)) { return ''; } const moment = when(path, value); const day = moment.getUTCFullYear() + '-' + two(moment.getUTCMonth() + 1) + '-' + two(moment.getUTCDate()); return how === 'day' ? day : how === 'time' ? two(moment.getUTCHours()) + ':' + two(moment.getUTCMinutes()) : moment.toISOString(); },",
		"  number: (value, places, path) => { if (empty(value)) { return ''; } const n = Number(value); if (Number.isNaN(n)) { throw new Error(path + ': \"' + text(value) + '\" is not a number.'); } return n.toFixed(Number(places)); },",
		"  pick: (value, inside) => { const held = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return undefined; } })() : value; return inside.split('.').reduce((at, key) => (at === null || at === undefined ? undefined : at[key]), held); },",
		"  default: (value, instead) => empty(value) ? instead : value,",
		"  map: (value, pairs) => { const kept = text(value); const found = pairs.split(',').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]).find(([key]) => key === kept); return found === undefined ? value : found[1]; },",
		"};",
		"const valueOf = (inside) => { const [path, ...chain] = inside.split('|').map((part) => part.trim()); if (secret.test(path)) { return SECRET_SHOWN; } return chain.reduce((value, each) => { const at = each.indexOf(':'); const name = at === -1 ? each : each.slice(0, at); const make = formatters[name]; if (make === undefined) { throw new Error(path + ': \"' + name + '\" is not a formatter.'); } return make(value, at === -1 ? undefined : each.slice(at + 1), path); }, read(path)); };",
		String.raw`const fill = (words) => { const whole = words.match(/^\{\{([^}]*)\}\}$/u); if (whole !== null) { const value = valueOf(whole[1]); return value === undefined ? '' : value; } return words.replace(/\{\{([^}]*)\}\}/gu, (_, inside) => text(valueOf(inside))); };`,
		"const walk = (shape) => typeof shape === 'string' ? fill(shape) : Array.isArray(shape) ? shape.map(walk) : shape !== null && typeof shape === 'object' ? Object.fromEntries(Object.entries(shape).map(([key, each]) => [key, walk(each)])) : shape;",
		`const template = ${JSON.stringify(template)};`,
		"const shaped = (() => { const first = template.trim()[0]; if (first !== '{' && first !== '[') { return undefined; } try { return JSON.parse(template); } catch { return undefined; } })();",
		"const made = shaped === undefined ? fill(template) : walk(shaped);",
		"return made;",
	].join("\n")
