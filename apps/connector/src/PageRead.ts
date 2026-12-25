import * as Schema from "effect/Schema"

// What a page says, for an agent: what is written on it, in order, and what can be acted on, each with
// a number that a click or typing names. It is read from what the browser tells a screen reader, so
// nothing is run in the page.

const Word = Schema.optionalKey(Schema.Struct({ value: Schema.optionalKey(Schema.Json) }))
export const PageNode = Schema.Struct({
	nodeId: Schema.String,
	ignored: Schema.optionalKey(Schema.Boolean),
	role: Word,
	name: Word,
	value: Word,
	properties: Schema.optionalKey(
		Schema.Array(
			Schema.Struct({
				name: Schema.String,
				value: Schema.Struct({ value: Schema.optionalKey(Schema.Json) }),
			}),
		),
	),
	childIds: Schema.optionalKey(Schema.Array(Schema.String)),
	/** the browser's own number for it, the same for as long as it is on the page */
	backendDOMNodeId: Schema.optionalKey(Schema.Int),
})
type PageNode = typeof PageNode.Type

/** What a person can press, pick or write in. */
const ACTED = new Set([
	"button",
	"checkbox",
	"combobox",
	"link",
	"listbox",
	"menuitem",
	"menuitemcheckbox",
	"menuitemradio",
	"option",
	"radio",
	"searchbox",
	"slider",
	"spinbutton",
	"switch",
	"tab",
	"textbox",
	"treeitem",
])
/** What is said of one, where it is so. */
const STATES = new Set(["checked", "disabled", "expanded", "selected", "required"])

/** The most of a page an agent is given at once. */
const READ_MOST = 40_000

const wordOf = (word: PageNode["name"]) =>
	typeof word?.value === "string" || typeof word?.value === "number" ? String(word.value) : ""

const actedOn = (node: PageNode, role: string, name: string): string => {
	const value = wordOf(node.value)
	const states = (node.properties ?? []).flatMap(({ name: state, value: is }) =>
		STATES.has(state) && (is.value === true || is.value === "true") ? [state] : [],
	)
	return [
		`[${node.backendDOMNodeId}] ${role}`,
		...(name === "" ? [] : [JSON.stringify(name)]),
		...(value === "" ? [] : [`holding ${JSON.stringify(value)}`]),
		...(states.length === 0 ? [] : [`(${states.join(", ")})`]),
	].join(" ")
}

/** A page in words, a line for each thing on it. */
export const pageRead = (nodes: ReadonlyArray<PageNode>): string => {
	const byId = new Map(nodes.map((node) => [node.nodeId, node]))
	const lines: Array<string> = []
	const next = nodes.slice(0, 1)
	for (let node = next.pop(); node !== undefined; node = next.pop()) {
		const role = wordOf(node.role)
		const name = wordOf(node.name).trim()
		const shown = node.ignored !== true
		if (shown && ACTED.has(role) && node.backendDOMNodeId !== undefined) {
			lines.push(actedOn(node, role, name))
			// what can be picked in it is on the page only once it is open
			if (role !== "listbox" && role !== "combobox" && role !== "treeitem") {
				continue
			}
		} else if (shown && role === "StaticText") {
			if (name !== "") {
				lines.push(name)
			}
			continue
		} else if (shown && role === "image" && name !== "") {
			lines.push(`(picture: ${name})`)
		}
		for (const id of (node.childIds ?? []).toReversed()) {
			const child = byId.get(id)
			if (child !== undefined) {
				// each is read once, whatever the browser says of it
				byId.delete(id)
				next.push(child)
			}
		}
	}
	const read = lines.join("\n")
	return read.length > READ_MOST
		? `${read.slice(0, READ_MOST)}\n(The rest of the page was left out.)`
		: read
}
