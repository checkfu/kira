import { Command, UiSchema } from "effect/ui"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import { addressToTellApart } from "./Mentions.ts"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Import } from "@kira/board/Imports"
import { failedWhy, waitingOn } from "@kira/board/Imports"
import {
	ConfirmImport,
	failureText,
	GetMe,
	ImportsOf,
	People,
	peopleOf,
	Projects,
	liveProjectsOf,
	refusalWords,
	refusedAs,
	isOpenImport,
	StartExportImport,
	StartImport,
	StopImport,
} from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { FileField } from "./ui/uicontext/components/upload/FileField.ts"
import { importChangesHref } from "./routes.ts"
import { githubKey } from "@kira/board/GitHubKey"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { fullMoment } from "./Dates.ts"
import { plural } from "./Plural.ts"
import type { Paged } from "@kira/board/TrackerImport"
import { stillOpen } from "./StillOpen.ts"

// Import from another tracker, or from GitHub's issues: paste its key (for GitHub, name the
// repositories, and give a token only for a private one), say who is who, and watch it come in.
// The key goes to the workspace in a request of its own and is kept only while the import runs.
// An import can be stopped at any point; what came in can be undone as one.

/** A person there, as a member here or kept as a contact (""). */
const CONTACT = ""

/** No project picked for GitHub's issues. */
const NO_PROJECT = ""

/** No key typed. */
const NO_KEY = Redacted.make("")

const Source = Schema.Literals(["tracker", "github", "workspace", "chat"])

const ImportTrackerMessage = UiSchema.TaggedEnum({
	ChoseSource: { source: Source },
	TypedRepos: { repos: Schema.String },
	PickedExport: { file: Schema.instanceOf(File) },
	PickedProject: { project: Schema.String },
	TypedKey: { key: Schema.Redacted(Schema.String) },
	ClickedStart: {},
	Started: { error: Schema.NullOr(Schema.String) },
	PickedPerson: { job: Schema.String, id: Schema.String, email: Schema.String },
	ToggledPrivate: { job: Schema.String, id: Schema.String, on: Schema.Boolean },
	ClickedConfirm: { id: Schema.String },
	ClickedStop: { id: Schema.String },
	Settled: { error: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.md },
	row: { display: "flex", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
	grow: { flexGrow: 1, flexBasis: 0, minWidth: "12rem" },
	hint: { margin: 0, fontSize: font.sm, color: color.muted },
	people: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
		gap: space.sm,
		alignItems: "center",
		margin: 0,
		padding: 0,
	},
	sourceName: { fontSize: font.sm, overflowWrap: "anywhere" },
	name: { fontSize: font.sm, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	past: { display: "flex", flexDirection: "column", gap: space.sm, margin: 0, padding: 0 },
	// on a narrow width the link to what it brought in goes under the words, which are read whole
	pastItem: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		listStyle: "none",
		fontSize: font.sm,
	},
	// what stayed behind, folded away under the line that ended the import
	behind: { flexBasis: "100%", color: color.muted },
	behindList: { margin: 0, padding: 0, listStyle: "none", overflowWrap: "anywhere" },
	pastWords: { fontSize: font.sm, flex: "1 1 16rem", minWidth: 0 },
	heading: { margin: 0, fontSize: font.sm, fontWeight: 600 },
})

/** One of each kind an import counts, as its count says it: "1 channel". */
const ONE: Record<Paged | "rows" | "tables" | "files", string> = {
	labels: "label",
	milestones: "milestone",
	projects: "project",
	issues: "issue",
	comments: "comment",
	relations: "relation",
	documents: "document",
	channels: "channel",
	messages: "message",
	tables: "table",
	rows: "row",
	files: "file",
}

const isCounted = (kind: string): kind is keyof typeof ONE => kind in ONE

/** What came in, said: "12 issues, 1 project". */
const countsText = (counts: Import["counts"]) => {
	const said = Object.entries(counts).flatMap(([kind, count]) =>
		count <= 0 ? [] : [isCounted(kind) ? plural(count, ONE[kind], kind) : `${count} ${kind}`],
	)
	return said.length === 0 ? "nothing" : said.join(", ")
}

/** The ending of an import, in a line. */
const endedText = (each: Import) =>
	each.state === "done"
		? `Brought in ${countsText(each.counts)}`
		: each.state === "stopped"
			? `Stopped after ${each.done} records`
			: `Failed: ${failedWhy(each) ?? "it stopped answering"}`

/** What an import left behind, each with why. */
const leftBehindView = <M>(h: Html.H<M>, each: Import) =>
	h.details.attrs(sx(styles.behind)).children(
		h.summary.children(`Left behind: ${each.leftInAll}`),
		h.ul.attrs(sx(styles.behindList)).children(
			each.left.map(({ what, why }, at) => h.li.key(String(at)).children(`${what}: ${why}`)),
			each.leftInAll > each.left.length &&
				h.li.key("more").children(`and ${each.leftInAll - each.left.length} more`),
		),
	)

/** The repositories typed for a GitHub import. */
const reposIn = (typed: string) => typed.split(/[\s,]+/u).filter((repo) => repo !== "")

/** Whether the form holds enough to start: a key, or for GitHub at least one repository. */
const startable = (model: {
	readonly source: string
	readonly repos: string
	readonly key: Redacted.Redacted<string>
}) =>
	model.source === "github"
		? reposIn(model.repos).length > 0
		: Redacted.value(model.key).trim() !== ""

const Review = Schema.Struct({
	job: Schema.String,
	picks: Schema.Record(Schema.String, Schema.String),
	ticked: Schema.Array(Schema.String),
})
const reviewFor = (job: string, review: typeof Review.Type | null): typeof Review.Type =>
	review?.job === job ? review : { job, picks: {}, ticked: [] }
const activeMembers = (people: Parameters<typeof peopleOf>[0]) =>
	peopleOf(people).filter((each) => each.state === "active")
interface SourceItem {
	readonly id: string
	readonly name: string
}
const sourceLabel = (items: ReadonlyArray<SourceItem>) => {
	const key = (item: SourceItem) => item.name.trim().toLowerCase()
	const groups = Map.groupBy(items, key)
	return (item: SourceItem) =>
		groups.get(key(item))?.length === 1 ? item.name : `${item.name} (${item.id})`
}
const choiceOf = (
	review: typeof Review.Type,
	each: Import["offered"]["people"][number],
	members: ReturnType<typeof activeMembers>,
) => {
	const picked = review.picks[each.id]
	return picked === undefined
		? defaultOf(each.email, members)
		: members.some((member) => member.email === picked)
			? picked
			: CONTACT
}

/** The Import section's part for another tracker, or GitHub's issues. */
export const ImportTracker = Html.component({
	name: "ImportTracker",
	reads: { locale: localeSource },
	model: Schema.Struct({
		source: Source,
		/** for GitHub: the repositories, owner/name, one or more */
		repos: Schema.String,
		/** for GitHub: the project the issues go into, "" for none */
		project: Schema.String,
		key: Schema.Redacted(Schema.String),
		/** what was last asked about an import: on its way, or why it did not happen */
		asked: Asked,
		review: Schema.NullOr(Review),
	}),
	message: ImportTrackerMessage,
	// a key being typed is never written to the browser's history: the form starts again empty
	restore: false,
	queries: {
		imports: { query: ImportsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({
		source: "github" as const,
		repos: "",
		project: NO_PROJECT,
		key: NO_KEY,
		asked: IDLE,
		review: null,
	}),
	update: ($, message) => {
		const open = Option.getOrUndefined(stillOpen($.queries.imports))?.find(isOpenImport)
		const settled = Command.match({
			onSuccess: () => ImportTrackerMessage.Settled({ error: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				ImportTrackerMessage.Settled({ error: failureText(failure) }),
		})
		return ImportTrackerMessage.match(message, {
			ChoseSource: ({ source }) => $.evolve({ source, key: NO_KEY, asked: withoutFailure }),
			TypedRepos: ({ repos }) => $.evolve({ repos, asked: withoutFailure }),
			PickedExport: ({ file }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							StartExportImport.make({
								file,
								source: $.model.source === "chat" ? "chat" : "workspace",
							}).pipe(Command.map(({ error }) => ImportTrackerMessage.Started({ error }))),
						),
			PickedProject: ({ project }) => $.evolve({ project, asked: withoutFailure }),
			TypedKey: ({ key }) => $.evolve({ key, asked: withoutFailure }),
			ClickedStart: () => {
				const github = $.model.source === "github"
				if (isBusy($.model.asked) || !startable($.model)) {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					StartImport.make(
						github
							? {
									source: "github",
									key: Redacted.make(
										githubKey(reposIn($.model.repos), Redacted.value($.model.key)),
									),
									...($.model.project === NO_PROJECT ? {} : { project: $.model.project }),
								}
							: { key: $.model.key },
					).pipe(Command.map(({ error }) => ImportTrackerMessage.Started({ error }))),
				)
			},
			// the key leaves the page as soon as the workspace answers, whatever it says
			Started: ({ error }) =>
				error === null
					? $.evolve({ asked: IDLE, key: NO_KEY, repos: "", project: NO_PROJECT, review: null })
					: $.evolve({ asked: ended(error), key: NO_KEY }),
			PickedPerson: ({ job, id, email }) => {
				if (open?.id !== job) {
					return $.model
				}
				const review = reviewFor(job, $.model.review)
				return $.evolve({ review: { ...review, picks: { ...review.picks, [id]: email } } })
			},
			ToggledPrivate: ({ job, id, on }) => {
				if (open?.id !== job) {
					return $.model
				}
				const review = reviewFor(job, $.model.review)
				const rest = review.ticked.filter((each) => each !== id)
				return $.evolve({ review: { ...review, ticked: on ? [...rest, id] : rest } })
			},
			ClickedConfirm: ({ id }) => {
				if (open?.id !== id || open.state !== "uploaded" || isBusy($.model.asked)) {
					return $.model
				}
				const members = activeMembers($.queries.people)
				const review = reviewFor(id, $.model.review)
				const people = Object.fromEntries(
					open.offered.people.map((each) => {
						const picked = choiceOf(review, each, members)
						return [each.id, picked === CONTACT ? null : picked]
					}),
				)
				return $.evolve({ asked: BUSY }).run(
					ConfirmImport.make({ id, people, ticked: review.ticked }).pipe(settled),
				)
			},
			ClickedStop: ({ id }) => $.evolve({ asked: BUSY }).run(StopImport.make({ id }).pipe(settled)),
			Settled: ({ error }) => $.evolve({ asked: ended(error) }),
		})
	},
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const imports = Option.getOrUndefined(stillOpen(h.queries.imports))
		const members = activeMembers(h.queries.people)
		const open = imports?.find(isOpenImport)
		const past = (imports ?? []).filter((each) => !isOpenImport(each))
		const stop = (id: string) =>
			Button(h, { size: "sm", emphasis: "ghost" })
				.attrs({ disabled: busy ? "" : undefined })
				.on("click", ImportTrackerMessage.ClickedStop({ id }))
				.children("Stop")
		const github = model.source === "github"
		const exported = model.source === "workspace" || model.source === "chat"
		const chat = model.source === "chat"
		/** For an export: the file, which starts the import once picked. */
		const exportView = () => [
			h.p
				.attrs(sx(styles.hint))
				.children(
					chat
						? "Pick a chat export (.zip). Each public channel comes in with its messages and threads, and you say who is who. Private channels and direct messages come in only if you turn them on. A file on a message comes in where the export holds it; most hold only its name, which is left as text. Joins and pins stay behind."
						: "Pick a docs export (.zip). Each page comes in as a doc, nested as it was, and each table of rows as a table, with each row's own page on its row. Pictures and files come in on the page that shows them. What stays behind is listed here at the end.",
				),
			FileField(h, {
				key: chat ? "chat-export" : "docs-export",
				props: {
					label: chat ? "Chat export" : "Docs export",
					accept: { types: [".zip", "application/zip"], typeLabel: "ZIP" },
					value: [],
					placeholder: busy
						? "Sending it up…"
						: chat
							? "Drop a chat export, or pick one"
							: "Drop a docs export, or pick one",
					disabled: busy,
				},
				onEmit: only({
					RequestedPick: ({ files }) => {
						const [file] = files
						return file === undefined ? undefined : ImportTrackerMessage.PickedExport({ file })
					},
				}),
			}),
		]
		const openView = () => {
			// one may be running that is not known of yet: nothing offers to start another
			if (imports === undefined) {
				return [
					// for an admin alone: the refusal says who to ask, where trying again never helps
					refusedAs(h.queries.imports, "NotYours")
						? h.p.attrs(sx(styles.hint)).children(refusalWords(h.queries.imports))
						: AsyncResult.isFailure(h.queries.imports)
							? NotLoaded(h, { key: "not-loaded", props: { what: "the imports" } })
							: h.p.attrs(sx(styles.hint)).children("Loading…"),
				]
			}
			if (open === undefined) {
				return [
					SegmentedControl(h, {
						key: "source",
						label: "Import from",
						disabled: busy,
						size: "sm",
						value: model.source,
						options: [
							{ value: "github", label: "GitHub" },
							{ value: "workspace", label: "Docs (.zip)" },
							{ value: "chat", label: "Chat (.zip)" },
							// read from the address the deployment sets: with none, there is nothing to read
							...(Option.getOrUndefined(stillOpen(h.queries.me))?.tracker === true
								? [{ value: "tracker", label: "Tracker" }]
								: []),
						],
						onChange: (value) =>
							ImportTrackerMessage.ChoseSource({
								source:
									value === "tracker" || value === "workspace" || value === "chat"
										? value
										: "github",
							}),
					}),
					...(exported ? exportView() : []),
					!exported &&
						h.p
							.attrs(sx(styles.hint))
							.children(
								github
									? "Name the repositories, owner/name. A public one needs nothing more, nor does one connected in Settings → GitHub. For another private one, paste a token that can read its issues: kira keeps it only while the import runs, then forgets it. Issues come in with their comments and labels; pull requests stay behind."
									: "Paste an API key from the tracker you're leaving. kira keeps it only while the import runs, then forgets it.",
							),
					!exported &&
						h.form
							.attrs(sx(styles.row))
							.on("submit", () => ImportTrackerMessage.ClickedStart())
							.children(
								github &&
									Input(h, { style: styles.grow })
										.attrs({
											name: "github-repos",
											"aria-label": "Repositories",
											placeholder: "owner/name, owner/other",
											autocomplete: "off",
											spellcheck: "false",
											readonly: busy ? "" : undefined,
										})
										.value(model.repos)
										.on("input", ({ value }) => ImportTrackerMessage.TypedRepos({ repos: value })),
								Input(h, { style: styles.grow })
									.attrs({
										type: "password",
										name: github ? "github-token" : "tracker-key",
										"aria-label": github ? "Token, for a private repository" : "API key",
										placeholder: github ? "Token (private only)" : "API key",
										autocomplete: "off",
										spellcheck: "false",
										readonly: busy ? "" : undefined,
									})
									.value(Redacted.value(model.key))
									.on("input", ({ value }) =>
										ImportTrackerMessage.TypedKey({ key: Redacted.make(value) }),
									),
								github &&
									Select(h)
										.attrs({ "aria-label": "Project", disabled: busy ? "" : undefined })
										.on("change", ({ value }) =>
											ImportTrackerMessage.PickedProject({ project: value }),
										)
										.children(
											h.option
												.attrs({
													value: NO_PROJECT,
													selected: model.project === NO_PROJECT ? "" : undefined,
												})
												.children("No project"),
											...liveProjectsOf(h.queries.projects).map((project) =>
												h.option
													.key(project.id)
													.attrs({
														value: project.id,
														selected: model.project === project.id ? "" : undefined,
													})
													.children(project.title),
											),
										),
								Button(h, { size: "sm", emphasis: "outline", type: "submit" })
									.attrs({ disabled: busy || !startable(model) ? "" : undefined })
									.children(busy ? "Starting…" : "Start"),
							),
					github &&
						h.p
							.attrs(sx(styles.hint))
							.children(
								model.project === NO_PROJECT
									? "Milestones belong to a project: with none picked, they are left out."
									: "The issues go into this project, and the repositories' milestones with them.",
							),
				]
			}
			// the source is not answering and the job waits to try it again: said, so a wait does
			// not look like work going on
			const held = waitingOn(open)
			const waiting = held !== null && InlineNotice(h, { tone: "info", text: held })
			if (open.state === "running") {
				return [
					waiting,
					h.div
						.attrs(sx(styles.row))
						.children(
							h.span
								.attrs(sx(styles.grow, styles.name))
								.children(`Bringing it in: ${open.done} records so far.`),
							stop(open.id),
						),
				]
			}
			const review = reviewFor(open.id, model.review)
			if (open.offered.people.length === 0 && open.offered.private.length === 0) {
				return [
					waiting,
					h.div
						.attrs(sx(styles.row))
						.children(
							h.span.attrs(sx(styles.grow, styles.name)).children("Reading who's there…"),
							stop(open.id),
						),
				]
			}
			const personLabel = sourceLabel(open.offered.people)
			const privateLabel = sourceLabel(open.offered.private)
			const choices = members.map((member) => {
				const address = addressToTellApart(member, members)
				return {
					email: member.email,
					label: address === undefined ? member.name : `${member.name} (${address})`,
				}
			})
			return [
				h.p
					.attrs(sx(styles.hint))
					.children(
						"Who is who? Someone matched to a member brings their work in as theirs; anyone else is kept as a contact, and what they wrote comes in marked as from outside.",
					),
				h.div.attrs(sx(styles.people)).children(
					open.offered.people.flatMap((each) => {
						const picked = choiceOf(review, each, members)
						const label = personLabel(each)
						return [
							h.span
								.key(`${each.id}:name`)
								.attrs(sx(styles.sourceName))
								.children(each.email === null ? label : `${label} (${each.email})`),
							Select(h)
								.key(`${open.id}:${each.id}:pick`)
								.attrs({ "aria-label": `${label} here`, disabled: busy ? "" : undefined })
								.on("change", ({ value }) =>
									ImportTrackerMessage.PickedPerson({ job: open.id, id: each.id, email: value }),
								)
								.children(
									h.option
										.attrs({ value: CONTACT, selected: picked === CONTACT ? "" : undefined })
										.children("Keep as a contact"),
									...choices.map((member) =>
										h.option
											.key(member.email)
											.attrs({
												value: member.email,
												selected: picked === member.email ? "" : undefined,
											})
											.children(member.label),
									),
								),
						]
					}),
				),
				open.offered.private.length > 0 &&
					h.div.attrs(sx(styles.root)).children(
						h.p
							.attrs(sx(styles.hint))
							.children(
								"These were private there. Each comes in only if you turn it on, and then everyone in kira, people and bots, can see it and all its messages.",
							),
						...open.offered.private.map((each) =>
							Switch(h, {
								key: `private:${each.id}`,
								size: "sm",
								disabled: busy,
								checked: review.ticked.includes(each.id),
								label:
									each.seenBy === null || each.seenBy.length === 0
										? privateLabel(each)
										: `${privateLabel(each)}, seen by ${each.seenBy.join(", ")}`,
								onToggle: (on) =>
									ImportTrackerMessage.ToggledPrivate({ job: open.id, id: each.id, on }),
							}),
						),
					),
				h.div.attrs(sx(styles.row)).children(
					Button(h, { size: "sm", tone: "primary" })
						.attrs({ disabled: busy ? "" : undefined })
						.on("click", ImportTrackerMessage.ClickedConfirm({ id: open.id }))
						.children("Import"),
					stop(open.id),
				),
			]
		}
		return h.div.attrs(sx(styles.root)).children(
			h.h3.attrs(sx(styles.heading)).children("From another app"),
			...openView(),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			past.length > 0 &&
				h.div.attrs(sx(styles.root)).children(
					h.h3.attrs(sx(styles.heading)).children("Past imports"),
					h.ul.attrs(sx(styles.past)).children(
						past.map((each) =>
							h.li
								.key(each.id)
								.attrs(sx(styles.pastItem))
								.children(
									h.span
										.attrs(sx(styles.pastWords))
										.children(`${fullMoment(each.startedAt)} · ${endedText(each)}`),
									// named for what the page shows, which is true before and after it is
									// undone there: this list does not know whether it was
									each.done > 0 &&
										ButtonLink(h, importChangesHref(each.id), {
											size: "sm",
											emphasis: "ghost",
										}).children("What it brought in"),
									each.left.length > 0 && leftBehindView(h, each),
								),
						),
					),
				),
		)
	},
})

/** A person there matched to the member with the same address, or kept as a contact. */
const defaultOf = (
	email: string | null,
	members: ReadonlyArray<{ readonly email: string }>,
): string => {
	const lower = email?.toLowerCase()
	return members.find((member) => member.email.toLowerCase() === lower)?.email ?? CONTACT
}
