import { Schema } from "effect"

// A file's text as a field can hold it, and what Tab does to it.

/** A file's text to change: a field ends every line with "\n", so how the file ends them is beside it. */
export const FieldText = Schema.Struct({
	text: Schema.String,
	ends: Schema.Literals(["\n", "\r\n"]),
})
export type FieldText = typeof FieldText.Type

/** A file's text for a field; null where its lines end in more than one way, which a field would change. */
export const forField = (text: string): FieldText | null => {
	if (!text.includes("\r")) {
		return { text, ends: "\n" }
	}
	const plain = text.replaceAll("\r\n", "\n")
	return plain.includes("\r") || plain.replaceAll("\n", "\r\n") !== text
		? null
		: { text: plain, ends: "\r\n" }
}

/** The text as the file holds it. */
export const forFile = ({ text, ends }: FieldText): string =>
	ends === "\n" ? text : text.replaceAll("\n", ends)

/** What a text is indented with: a tab, or as many spaces as its least indented line has. */
export const indentOf = (text: string): string => {
	const spaces = [...text.matchAll(/^( {2,8}|\t)\S/gmu)].map(([, lead = ""]) => lead)
	return spaces.length === 0 || spaces.includes("\t")
		? "\t"
		: spaces.reduce((least, each) => (each.length < least.length ? each : least))
}

/** A field's text after a key, and what is selected in it. */
interface Indented {
	readonly text: string
	readonly start: number
	readonly end: number
}

/** The text with the selected lines moved in, or out; with nothing selected, moved in at the caret. */
export const indented = (
	text: string,
	start: number,
	end: number,
	out: boolean,
	unit = indentOf(text),
): Indented => {
	if (!out && start === end) {
		const at = start + unit.length
		return { text: `${text.slice(0, start)}${unit}${text.slice(end)}`, start: at, end: at }
	}
	const top = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1
	// a selection that ends at the start of a line has none of that line
	const last = end > start && text[end - 1] === "\n" ? end - 1 : end
	const next = text.indexOf("\n", last)
	const bottom = next === -1 ? text.length : next
	const lines = text.slice(top, bottom).split("\n")
	const moved = lines.map((line) =>
		out
			? line.startsWith(unit)
				? line.slice(unit.length)
				: line.replace(/^[ \t]/u, "")
			: line === ""
				? line
				: `${unit}${line}`,
	)
	const first = (moved[0] ?? "").length - (lines[0] ?? "").length
	const all = moved.join("\n")
	return {
		text: `${text.slice(0, top)}${all}${text.slice(bottom)}`,
		start: Math.max(top, start + first),
		end: Math.max(top, end + all.length - (bottom - top)),
	}
}
