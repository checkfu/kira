import { nameOf } from "./Kira.ts"
import type { ActivityPages } from "./Kira.ts"
import type { Left } from "./thread/ChannelRead.ts"
import { AsyncResult } from "effect/reactivity"
import type { Component } from "effect/ui"
import { saysYes } from "@kira/board/ProjectTools"
import type { IssueRef } from "@kira/board/Issues"
import { dayLabel } from "./Dates.ts"
import { automationRunHref } from "./routes.ts"
import { saidText } from "./StreamLines.ts"
import type { Said, StreamLine } from "./StreamLines.ts"
import { an } from "@kira/board/Automations"
import { CodeEffort } from "@kira/board/SpendLimits"
import { cloudOf, NO_CLOUD } from "@kira/board/CloudEnvironment"
import { Option, Schema } from "effect"
import { limitWords } from "./SpendWords.ts"
import { effortName } from "./ui/uicontext/components/domain/AgentDefault.ts"
import type { LinkShown } from "@kira/board/Links"
import type { ActivityLine, Actor } from "./Issue.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { stillOpen } from "./StillOpen.ts"

/**
 * A field's value as a sentence names it: its option's label ("In Progress",
 * "Launch", "Ada"), a day for a date, or the value itself. Null when it held nothing.
 */
const valueText = (
	field: Property | undefined,
	value: ActivityLine["now"],
	actors: ReadonlyArray<Actor>,
): string | null => {
	if (value === null || value === "" || value === "none") {
		return null
	}
	const plain = typeof value === "string" ? value : JSON.stringify(value)
	// a field's own choice names its value, an id among them ("Launch" for a project's)
	const named = field?.options?.find((each) => each.value === plain)?.label
	if (named !== undefined) {
		return named
	}
	// a setting's own text (JSON, an id the host made) is nothing a person reads: the line says it changed
	if (opaque(plain)) {
		return ""
	}
	if (field?.kind === "person") {
		return nameOf(actors, plain)
	}
	// a field with choices names a value only through them: one it no longer
	// offers (an archived project, an earlier parent) is left out of the sentence
	if (field?.options !== undefined) {
		return ""
	}
	if (field?.kind === "date" && typeof value === "number") {
		return dayLabel(value)
	}
	return plain
}

/** Text that is a record's own data and not words: JSON, or one of the ids kira and its host make. */
const opaque = (text: string): boolean =>
	/^[{[]/u.test(text) ||
	/\b(?:env|vlt|vault|agent|machine|project|code|doc|issue|channel|message|bot)_[0-9a-z]{6,}/u.test(
		text,
	)

/** The cloud environment a line's value holds; none where it holds none or one that cannot be read. */
const cloudIn = (value: ActivityLine["was"]) => {
	const found = typeof value === "string" ? cloudOf(value) : ({ _tag: "None" } as const)
	return found._tag === "Set" ? found.stored.cloud : undefined
}

/** What a project's cloud environment became, in words: what was added or taken away, and what was set. */
const cloudSaid = (was: ActivityLine["was"], now: ActivityLine["now"]): Said => {
	const after = cloudIn(now)
	if (after === undefined) {
		return [now === null ? "removed the cloud environment" : "changed the cloud environment"]
	}
	const before = cloudIn(was) ?? NO_CLOUD
	const parts: Array<Said> = []
	for (const manager of ["apt", "npm", "pip"] as const) {
		const added = after[manager].filter((one) => !before[manager].includes(one))
		const removed = before[manager].filter((one) => !after[manager].includes(one))
		if (added.length > 0) {
			parts.push(["added ", ...factsListed(added)])
		}
		if (removed.length > 0) {
			parts.push(["removed ", ...factsListed(removed)])
		}
	}
	if (after.size !== before.size) {
		parts.push(words`set the machine size to ${fact(after.size)}`)
	}
	if (after.idleMinutes !== before.idleMinutes) {
		parts.push(words`set the idle time to ${fact(`${after.idleMinutes} minutes`)}`)
	}
	if (after.setup !== before.setup) {
		parts.push([after.setup === "" ? "removed the setup script" : "changed the setup script"])
	}
	if (
		after.network._tag !== before.network._tag ||
		JSON.stringify(after.network) !== JSON.stringify(before.network)
	) {
		parts.push([
			after.network._tag === "Default"
				? "set the network to the host's default"
				: "limited the network to the hosts listed",
		])
	}
	if (after.browser !== before.browser) {
		parts.push([after.browser ? "turned the browser on" : "turned the browser off"])
	}
	return parts.length === 0
		? ["changed the cloud environment"]
		: [
				"changed the cloud environment: ",
				...parts.flatMap((part, at) => (at === 0 ? part : ["; ", ...part])),
			]
}

/** A value a line names, drawn to stand out from the words around it. */
const fact = (value: string): Said[number] => ({ fact: value })

/** A line's words with its values in them: words`set the ${label} to ${fact(to)}`. */
const words = (
	strings: TemplateStringsArray,
	...parts: ReadonlyArray<string | Said[number]>
): Said =>
	strings.flatMap((each, index) => {
		const part = index < parts.length ? parts[index] : undefined
		return [each, ...(part === undefined ? [] : [part])].filter((one) => one !== "")
	})

const both = new Intl.ListFormat("en", { type: "conjunction" })

/** Names in a list, each a value: "Bug and Old", "A, B, and C". */
const factsListed = (names: ReadonlyArray<string>): Said =>
	both.formatToParts(names).map((part) => (part.type === "element" ? fact(part.value) : part.value))

/** An archive or a restore of a record, in the words every place that draws one uses. */
export const archiveSaid = (now: unknown, what: string): string =>
	now === true ? `archived the ${what}` : `restored the ${what}`

/**
 * What a line says, worded from the record's own field descriptions: the
 * same for an issue, a project or any record that describes its fields. The
 * values it names are marked: a status, a person, a label.
 */
/** A milestone's line, with the name it had then: its own page of the project's. */
const milestoneSaid = (line: ActivityLine, name: string): Said => {
	switch (line.field) {
		case "created":
			return words`made the milestone “${fact(name)}”`
		case "archived":
			return line.now === true
				? words`deleted the milestone “${fact(name)}”`
				: words`brought back the milestone “${fact(name)}”`
		case "name":
			return words`renamed the milestone “${fact(typeof line.was === "string" ? line.was : "")}” to “${fact(name)}”`
		case "target":
			return words`changed the day of the milestone “${fact(name)}”`
		case "position":
			return words`moved the milestone “${fact(name)}”`
		case "purged":
			return ["erased a milestone"]
		default:
			return words`changed the milestone “${fact(name)}”`
	}
}

const wordsOf = (line: ActivityLine, record: Described, actors: ReadonlyArray<Actor>): Said => {
	const { what } = record
	switch (line.field) {
		case "created":
			// what an import brought in was made somewhere else, by whoever made it there: the
			// line is the importing person's, and its time is when it was filed there
			return [line.door === "import" ? `brought in the ${what} as filed` : `created the ${what}`]
		case "purged":
			return [`erased the ${what}`]
		case "archived":
			return [archiveSaid(line.now, what)]
		case "title":
			return words`renamed the ${what} to “${fact(typeof line.now === "string" ? line.now : "")}”`
		case "description":
			return ["changed the description"]
		// a list of names and texts: the section says what it holds now
		case "prompts":
			return ["changed the saved prompts"]
		case "setup_script":
			return [line.now === null ? "removed the setup script" : "changed the setup script"]
		case "run_script":
			return [line.now === null ? "removed the run script" : "changed the run script"]
		case "run_alone":
			return [
				line.now === null ? "let it run more than once at a time" : "had it run one at a time",
			]
		case "copy_files":
			return ["changed the files to copy"]
		case "checkout_paths":
			return [
				line.now === null
					? "had sessions check out the whole repository"
					: "changed the folders to check out",
			]
		case "base_branch":
			return [line.now === null ? "removed the base branch" : "changed the base branch"]
		case "more_repos":
			return [
				line.now === null ? "removed the other repositories" : "changed the other repositories",
			]
		case "tool_servers":
			return [line.now === null ? "removed the tool servers" : "changed the tool servers"]
		case "tools_allowed":
			return [
				saysYes(line.was, line.now)
					? "allowed a tool server in cloud sessions"
					: "stopped giving a tool server to cloud sessions",
			]
		case "archive_script":
			return [line.now === null ? "removed the archive script" : "changed the archive script"]
		case "delete_branch":
			return [
				line.now === true
					? "set branches to be deleted when their sessions are archived"
					: "set branches to be kept when their sessions are archived",
			]
		// the host's own settings: said as what they do, never as the ids or the JSON they are kept as
		case "cloud":
			return cloudSaid(line.was, line.now)
		case "vaults":
			return [
				line.now === null
					? "removed the passwords and keys its sessions get"
					: "chose the passwords and keys its sessions get",
			]
		case "environment":
			return [
				line.now === null
					? "took back the cloud environment it chose"
					: "chose a cloud environment of the agent service",
			]
		case "review_looks":
			return ["changed what to look for in review"]
		case "spend_limit":
			return typeof line.now === "number"
				? words`set the spending limit to ${fact(limitWords(line.now))}`
				: ["removed the spending limit"]
		case "effort":
			return Option.match(Schema.decodeUnknownOption(CodeEffort)(line.now), {
				onNone: () => ["set the effort to the model's own"],
				onSome: (effort) => words`set the effort to ${fact(effortName[effort])}`,
			})
	}
	const field = record.fields.find((each) => each.key === line.field)
	const label = (field?.label ?? line.field).toLowerCase()
	// a field of several (labels) says what went on and what came off, by name
	if (field?.kind === "multiSelect") {
		return severalSaid(field, label, line.was, line.now)
	}
	const from = valueText(field, line.was, actors)
	const to = valueText(field, line.now, actors)
	if (to === null) {
		if (label.endsWith(" of")) {
			return from === null || from === ""
				? [`unmarked it as ${an(label)}`]
				: words`unmarked it as ${an(label)} ${fact(from)}`
		}
		return from === null || from === ""
			? [`removed the ${label}`]
			: words`removed ${fact(from)} as the ${label}`
	}
	if (field?.kind === "person") {
		return line.now === line.for
			? [`made themselves the ${label}`]
			: words`made ${fact(to)} the ${label}`
	}
	if (to === "") {
		return [`changed the ${label}`]
	}
	// a change made only because another was (a start taken to a target picked before it) is
	// that one's consequence, not a second thing the person did
	if (line.along !== null) {
		const by = record.fields.find((each) => each.key === line.along)
		return words`moved the ${label} to ${fact(to)} to match the ${(by?.label ?? line.along).toLowerCase()}`
	}
	// a field named for what the record is of another ("Duplicate of") reads as that
	if (label.endsWith(" of")) {
		return from === null || from === ""
			? words`made it ${an(label)} ${fact(to)}`
			: words`made it ${an(label)} ${fact(to)} instead of ${fact(from)}`
	}
	return from === null || from === ""
		? words`set the ${label} to ${fact(to)}`
		: words`changed the ${label} from ${fact(from)} to ${fact(to)}`
}

/** The same as one sentence. */
export const saidOf = (
	line: ActivityLine,
	record: Described,
	actors: ReadonlyArray<Actor>,
): string => saidText(wordsOf(line, record, actors))

/** A field of several's values in a line: a list, or the JSON text of one as an issue's labels are kept. */
const severalOf = (value: unknown): ReadonlyArray<string> => {
	if (Array.isArray(value)) {
		return value.filter((each): each is string => typeof each === "string")
	}
	if (typeof value === "string" && value.startsWith("[")) {
		try {
			return severalOf(JSON.parse(value))
		} catch {
			return []
		}
	}
	return []
}

/** "added the label Perf", "removed the labels Bug and Old", "added Perf and removed Bug". */
const severalSaid = (field: Property, label: string, was: unknown, now: unknown): Said => {
	const before = severalOf(was)
	const after = severalOf(now)
	const name = (value: string) => field.options?.find((o) => o.value === value)?.label ?? value
	const added = after.filter((value) => !before.includes(value)).map(name)
	const removed = before.filter((value) => !after.includes(value)).map(name)
	const one = label.endsWith("s") ? label.slice(0, -1) : label
	const these = (names: ReadonlyArray<string>): Said => [
		`the ${names.length === 1 ? one : label} `,
		...factsListed(names),
	]
	if (added.length > 0 && removed.length > 0) {
		return ["added ", ...factsListed(added), " and removed ", ...factsListed(removed)]
	}
	if (added.length > 0) {
		return ["added ", ...these(added)]
	}
	return removed.length > 0 ? ["removed ", ...these(removed)] : [`changed the ${label}`]
}

/** A record as its activity needs it: what to call it, and its fields. */
export interface Described {
	/** "issue", "project" */
	readonly what: string
	readonly fields: ReadonlyArray<Property>
}

/** What a link reads as from one of its ends: "blocks KIR-5", "blocked by KIR-3", "relates to Launch". */
const linkPhrase = (link: LinkShown, prefix: string): Said => {
	const other = fact(
		link.other.number === null ? link.other.title : `${prefix}-${link.other.number}`,
	)
	return link.kind === "refs"
		? words`relates to ${other}`
		: link.direction === "out"
			? words`blocks ${other}`
			: words`blocked by ${other}`
}

/**
 * A link's line in an end's activity, worded from that end: "linked: blocks
 * KIR-5", "unlinked: …". The link names the other end; history lines don't.
 */
export const linkSaid = (
	line: ActivityLine,
	links: ReadonlyArray<LinkShown>,
	prefix: string,
): Said => {
	const link = links.find((each) => each.id === line.record)
	const phrase = link === undefined ? ["a link"] : linkPhrase(link, prefix)
	return [line.field === "archived" && line.now === true ? "unlinked: " : "linked: ", ...phrase]
}

/** The mark a line shows: the glyph of the option the field now holds, such as a status ring. */
const glyphOf = (line: ActivityLine, record: Described) =>
	record.fields
		.find((field) => field.key === line.field)
		?.options?.find((option) => option.value === line.now)?.glyph

/**
 * Who a line names: the person, or the bot when the page knows it (it
 * reads as the person via the bot). Someone else's bot shows as its person.
 */
const byOf = (event: ActivityLine, people: ReadonlyArray<Actor>) =>
	people.some((p) => p.email === event.by) ? event.by : (event.for ?? event.by)

interface Told {
	readonly activity: ReadonlyArray<ActivityLine>
	readonly actors: ReadonlyArray<Actor>
	readonly record: Described
	/** The links the record is an end of, which name the other end of a link's line. */
	readonly links?: ReadonlyArray<LinkShown> | undefined
	readonly prefix?: string | undefined
	/** whether lines are offered an undo here at all: each that can be put back then is */
	readonly undo: boolean
	/** the record can be set back to how it was just after a line: every line but the newest */
	readonly goBack: boolean
}

/** How close two changes of a description by one person come to read as one line, in milliseconds. */
export const DESCRIPTION_RUN = 10 * 60_000

/** Whether `line` goes on the run of description changes that `last` ends. */
const sameRun = (last: ActivityLine, line: ActivityLine) =>
	line.field === "description" &&
	last.field === "description" &&
	line.type === last.type &&
	line.record === last.record &&
	line.by === last.by &&
	line.for === last.for &&
	line.door === last.door &&
	line.outside === last.outside &&
	line.run?.id === last.run?.id &&
	line.undoes === null &&
	last.undoes === null &&
	line.at - last.at <= DESCRIPTION_RUN

/**
 * A record's history, oldest first, with each run of description changes one person made
 * (each within ten minutes of the one before) read as one line. A description saves as it is
 * typed, at each pause, and the board keeps each save as a line of its own. The run's line is its
 * newest, from what the description was before the run began: Undo and Go back act from there.
 */
export const foldedDescriptions = (
	activity: ReadonlyArray<ActivityLine>,
): ReadonlyArray<ActivityLine> => {
	const lines: Array<ActivityLine> = []
	for (const line of activity) {
		const last = lines.at(-1)
		if (last !== undefined && sameRun(last, line)) {
			lines[lines.length - 1] = { ...line, was: last.was }
		} else {
			lines.push(line)
		}
	}
	return lines
}

/** The fields whose values are words someone wrote, as the host keeps them: a script, a prompt. */
const WORDS_OF_THE_HOST = new Set([
	"prompts",
	"setup_script",
	"run_script",
	"copy_files",
	"checkout_paths",
	"base_branch",
	"more_repos",
	"archive_script",
	"review_looks",
	"tool_servers",
])

/**
 * Whether a change brought words in: the title and description a record is made with or given
 * later, a text field, a script or prompt of the host. Only such a line can carry what an agent
 * that reads outside content wrote, so only it may wear the mark that says so. A status, a
 * priority, a project, a person, a label, a day, a link, a parent, a duplicate or an archive
 * only picks among what the board offers: nobody's words came in with it. The board keeps who
 * made each, outside or not.
 */
const carriesWords = (line: ActivityLine, record: Described): boolean =>
	line.type !== "link" &&
	(line.field === "created" ||
		line.field === "title" ||
		line.field === "description" ||
		WORDS_OF_THE_HOST.has(line.field) ||
		record.fields.find((each) => each.key === line.field)?.kind === "text")

/**
 * A record's history as lines, oldest first, for any record: its own changes
 * and its links'. Nothing in it is about one type: the record's field
 * descriptions word every line. A run of description saves is one line.
 */
export const activityLines = (options: Told): ReadonlyArray<StreamLine> => {
	const activity = foldedDescriptions(options.activity)
	return activity.map((line, index) => {
		const told =
			line.type === "link"
				? linkSaid(line, options.links ?? [], options.prefix ?? "")
				: line.type === "milestone"
					? milestoneSaid(line, line.called ?? "")
					: wordsOf(line, options.record, options.actors)
		const shown: Said = line.undoes === null ? told : [...told, ", undoing an earlier change"]
		const said = saidText(shown)
		const glyph = line.type === "link" ? undefined : glyphOf(line, options.record)
		return {
			id: String(line.seq),
			at: line.at,
			by: byOf(line, options.actors),
			...(line.for === null ? {} : { for: line.for }),
			...(line.run === null
				? {}
				: {
						run: {
							words: `${line.run.title}, run ${line.run.number}`,
							href: automationRunHref(line.run.automation, line.run.number),
						},
					}),
			said: shown,
			...(glyph === undefined ? {} : { glyph }),
			...(line.outside === undefined || !carriesWords(line, options.record)
				? {}
				: { outside: line.outside }),
			actions: [
				...(options.undo && line.undo !== false
					? [{ key: "undo", label: "Undo", name: `Undo: ${said}`, title: "Undo this change" }]
					: []),
				...(options.goBack &&
				line.field !== "purged" &&
				line.type !== "milestone" &&
				index < activity.length - 1
					? [
							{
								// not "Restore", which beside Undo read as its synonym: this sets every field back
								// to how it stood just after this line, undoing all that came later
								key: "go-back",
								label: "Go back to this",
								name: `Go back to how it stood after this change: ${said}`,
								title: "Set it back to how it stood just after this change",
							},
						]
					: []),
			],
		}
	})
}

export interface HistoryRead {
	readonly history: ReadonlyArray<ActivityLine>
	/** what is left before its first line */
	readonly earlier: Left
	/** the issues its older lines name */
	readonly named: ReadonlyArray<IssueRef>
}

/** The history a page holds: the newest lines its own read gave, and those before them once asked for. */
export const historyRead = <A extends ActivityLine>(
	newest: { readonly history: ReadonlyArray<A>; readonly earlier: number | null } | undefined,
	pages: AsyncResult.AsyncResult<Component.InfiniteData<typeof ActivityPages>, unknown>,
): HistoryRead => {
	const history = newest?.history ?? []
	const read = Option.getOrUndefined(stillOpen(pages))
	if (read === undefined) {
		return {
			history,
			earlier: AsyncResult.isWaiting(pages)
				? "Loading"
				: AsyncResult.isFailure(pages)
					? "Failed"
					: newest === undefined || newest.earlier === null
						? "End"
						: "Available",
			named: [],
		}
	}
	const lines = new Map([...read.items, ...history].map((line) => [line.seq, line]))
	return {
		history: [...lines.values()].toSorted((a, b) => a.seq - b.seq),
		earlier: read.more._tag,
		named: read.pages.flatMap((page) => page.named),
	}
}
