// Pulling fields out of emails, with no host. A person shows the parser a value in a sample email;
// the parser keeps the text just before it and where it ends (its mark), so the next email of the
// same kind gives up its own value there: "Invoice number: NW-4471" today, "NW-4502" tomorrow.
// Written as lines, `Invoice number = NW-4471`, so it fits any text field on web and Native.

/** Where a field reads from. */
export type EmailPart = "subject" | "body"

/** A field to pull out: its name for later steps, and where its value sits. */
export interface EmailPull {
	/** safe to map: `invoice_number` */
	readonly name: string
	readonly label: string
	readonly part: EmailPart
	/** the text right before the value ("" = it starts the text) */
	readonly before: string
	/** the text right after it ("" = it runs to the end of its line) */
	readonly after: string
}

/** An email as the parser reads it. */
export type ParsedEmail = Readonly<Record<string, string>>

/** Fields every email has, so a pulled one can't take their names. */
export const EMAIL_FIELDS = ["from", "subject", "body"] as const
export const MAX_PULLS = 20
const MAX_MARK = 60

/** A label as a name later steps can map: lower case, letters, digits and underscores. */
export const pullName = (label: string) =>
	label
		.trim()
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/gu, "_")
		.replaceAll(/^_+|_+$/gu, "")

const flat = (text: string) => text.replaceAll("\r\n", "\n")
const find = (text: string, needle: string, from: number) => {
	const at = text.indexOf(needle, from)
	return at >= 0 ? at : text.toLowerCase().indexOf(needle.toLowerCase(), from)
}

/** The value a mark finds in a text, or "" when the text around it isn't there. */
export const extract = (text: string, mark: Pick<EmailPull, "before" | "after">): string => {
	const t = flat(text)
	let start = 0
	if (mark.before !== "") {
		const at = find(t, mark.before, 0)
		if (at < 0) {
			return ""
		}
		start = at + mark.before.length
	}
	const end =
		mark.after === ""
			? t.indexOf("\n", start) < 0
				? t.length
				: t.indexOf("\n", start)
			: find(t, mark.after, start)
	return end < 0 ? "" : t.slice(start, end).trim()
}

/**
 * The shortest mark that finds the text from `start` to `end` again: the label on its line
 * ("Invoice number: "), else a line above, else everything before it. Null when the selection is
 * blank, or nothing around it tells it apart from the same text elsewhere.
 */
export const markAt = (
	text: string,
	start: number,
	end: number,
): Pick<EmailPull, "before" | "after"> | null => {
	const t = flat(text)
	let s = Math.max(0, Math.min(start, end))
	let e = Math.min(t.length, Math.max(start, end))
	while (s < e && /\s/u.test(t[s] ?? "")) {
		s += 1
	}
	while (e > s && /\s/u.test(t[e - 1] ?? "")) {
		e -= 1
	}
	if (s >= e) {
		return null
	}
	const wanted = t.slice(s, e)
	const lineStart = t.lastIndexOf("\n", s - 1) + 1
	const own = t.slice(lineStart, s)
	// the lines above, nearest first, skipping blank ones
	const above: Array<string> = []
	for (let at = lineStart; at > 0 && above.length < 3;) {
		const prev = t.lastIndexOf("\n", at - 2) + 1
		if (t.slice(prev, at - 1).trim() !== "") {
			above.push(t.slice(prev, s))
		}
		at = prev
	}
	const befores = [
		...(own.trim() === "" ? [] : [own.trimStart().slice(-24), own.trimStart()]),
		...above,
		t.slice(0, s),
	]
	const lineEnd = t.indexOf("\n", e) < 0 ? t.length : t.indexOf("\n", e)
	const rest = t.slice(e, lineEnd)
	const afters = rest.trim() === "" ? [""] : [rest.slice(0, 12), rest]
	for (const before of befores) {
		for (const after of afters) {
			if (
				before.length <= MAX_MARK &&
				after.length <= MAX_MARK &&
				extract(t, { before, after }) === wanted
			) {
				return { before, after }
			}
		}
	}
	return null
}

/** The mark for `value` where it first shows in `text`; null when it isn't there. */
export const markOf = (text: string, value: string): Pick<EmailPull, "before" | "after"> | null => {
	const t = flat(text)
	const wanted = value.trim()
	const at = wanted === "" ? -1 : find(t, wanted, 0)
	return at < 0 ? null : markAt(t, at, at + wanted.length)
}

/** A value a line labels, "Invoice number: NW-4471", as one a person can mark at a tap. */
export interface LabelledValue {
	readonly label: string
	readonly value: string
	readonly start: number
	readonly end: number
}
const LABELLED = /^([^:\n]{2,40}?):[ \t]+(\S[^\n]*?)[ \t]*$/gmu

/** Every "Label: value" line in a text, with where its value sits. */
export const labelledValues = (text: string): ReadonlyArray<LabelledValue> =>
	[...flat(text).matchAll(LABELLED)].map((m) => {
		const end = m.index + m[0].trimEnd().length
		return { label: m[1]!.trim(), value: m[2]!, start: end - m[2]!.length, end }
	})

/** A spec's lines as written: `Invoice number = NW-4471` is { label: "Invoice number", value: "NW-4471" }. */
export const pullLines = (
	spec: string,
): ReadonlyArray<{ readonly label: string; readonly value: string }> =>
	spec.split("\n").flatMap((line) => {
		const at = line.indexOf("=")
		return at < 0 ? [] : [{ label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() }]
	})

/** A spec with one more field: its line goes at the end. */
export const withPull = (spec: string, label: string, value: string) => {
	const kept = spec.replace(/\s+$/u, "")
	return `${kept}${kept === "" ? "" : "\n"}${label.trim()} = ${value.trim()}`
}

/** A spec's lines read against the sample: the fields to pull out, or the first problem. */
export const pullsFrom = (
	spec: string,
	sample: ParsedEmail,
): { readonly pulls: ReadonlyArray<EmailPull>; readonly problem?: string } => {
	const pulls: Array<EmailPull> = []
	const lines = spec
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l !== "")
	if (lines.length > MAX_PULLS) {
		return { pulls, problem: `Pull out at most ${MAX_PULLS} fields.` }
	}
	for (const line of lines) {
		const at = line.indexOf("=")
		const label = at < 0 ? "" : line.slice(0, at).trim()
		const value = at < 0 ? "" : line.slice(at + 1).trim()
		if (label === "" || value === "") {
			return {
				pulls,
				problem: `Write "${line}" as a name, then = and the value as it reads in the sample.`,
			}
		}
		const name = pullName(label)
		if (name === "") {
			return { pulls, problem: `Name "${label}" with letters or digits.` }
		}
		if ((EMAIL_FIELDS as ReadonlyArray<string>).includes(name)) {
			return { pulls, problem: `Every email has "${name}" already. Pick another name.` }
		}
		if (pulls.some((p) => p.name === name)) {
			return { pulls, problem: `Two fields are named "${name}".` }
		}
		const part: EmailPart = markOf(sample["subject"] ?? "", value) !== null ? "subject" : "body"
		const mark = markOf(sample[part] ?? "", value)
		if (mark === null) {
			return {
				pulls,
				problem: `"${value}" isn't in the sample email, or it repeats with nothing to tell the copies apart.`,
			}
		}
		pulls.push({ name, label, part, ...mark })
	}
	return { pulls }
}

/** The values the fields find in an email, by name. */
export const parseWith = (
	pulls: ReadonlyArray<EmailPull>,
	email: ParsedEmail,
): Readonly<Record<string, string>> =>
	Object.fromEntries(pulls.map((p) => [p.name, extract(email[p.part] ?? "", p)]))

/** Whether an email is one the step takes: its sender contains `fromContains` ("" = any). */
export const fromMatches = (fromContains: string, email: ParsedEmail) =>
	fromContains.trim() === "" ||
	(email["from"] ?? "").toLowerCase().includes(fromContains.trim().toLowerCase())

/**
 * A mailbox's template: the emails it reads (by sender and subject) and the fields it pulls out of
 * them. A mailbox tries its templates in order; the first that takes an email reads it.
 */
export interface ParserTemplate {
	readonly id: string
	readonly name: string
	/** reads senders containing this ("" = any) */
	readonly fromContains: string
	/** and subjects containing this ("" = any) */
	readonly subjectContains: string
	readonly pulls: ReadonlyArray<EmailPull>
}
export const MAX_TEMPLATES = 20

const holds = (text: string, part: string) =>
	part.trim() === "" || text.toLowerCase().includes(part.trim().toLowerCase())

/** Whether a template reads an email: it has fields, and the sender and subject fit. */
export const applies = (template: ParserTemplate, email: ParsedEmail) =>
	template.pulls.length > 0 &&
	holds(email["from"] ?? "", template.fromContains) &&
	holds(email["subject"] ?? "", template.subjectContains)

/** What a mailbox's templates make of an email: the first that reads it, and its values; null when none does. */
export const parseEmail = (
	templates: ReadonlyArray<ParserTemplate>,
	email: ParsedEmail,
): {
	readonly template: ParserTemplate | null
	readonly values: Readonly<Record<string, string>>
} => {
	const template = templates.find((t) => applies(t, email)) ?? null
	return { template, values: template === null ? {} : parseWith(template.pulls, email) }
}

/** A pull for the text a person selected, from `start` to `end` of the email's part; null when no mark finds it again. */
export const pullAt = (
	label: string,
	part: EmailPart,
	email: ParsedEmail,
	start: number,
	end: number,
): EmailPull | null => {
	const mark = markAt(email[part] ?? "", start, end)
	return mark === null ? null : { name: pullName(label), label: label.trim(), part, ...mark }
}

/** Why a mailbox's templates can't be saved, or undefined when they can. */
export const templatesProblem = (templates: ReadonlyArray<ParserTemplate>): string | undefined => {
	if (templates.length > MAX_TEMPLATES) {
		return `A mailbox takes up to ${MAX_TEMPLATES} templates.`
	}
	for (const t of templates) {
		if (t.name.trim() === "") {
			return "Name every template."
		}
		if (t.pulls.length > MAX_PULLS) {
			return `${t.name} pulls out more than ${MAX_PULLS} fields.`
		}
		const names = t.pulls.map((p) => p.name)
		if (
			names.some(
				(n) => n === "" || (EMAIL_FIELDS as ReadonlyArray<string>).includes(n) || n === "template",
			)
		) {
			return `${t.name} has a field named like one every email has.`
		}
		if (new Set(names).size < names.length) {
			return `${t.name} has two fields with the same name.`
		}
	}
	return undefined
}
