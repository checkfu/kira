import { Command, Subscription, UiSchema } from "effect/ui"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "./Asked.ts"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Import } from "@kira/board/Imports"
import { failedWhy, waitingOn } from "@kira/board/Imports"
import {
	ConfirmImport,
	failureText,
	ImportsOf,
	People,
	peopleOf,
	RefreshImports,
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
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Import from another tracker, or from GitHub's issues: paste its key (for GitHub, name the
// repositories, and give a token only for a private one), say who is who, and watch it come in.
// The key goes to the workspace in a request of its own and is kept only while the import runs.
// An import can be stopped at any point; what came in can be undone as one.

/** While this section is open, how often it reads the imports again. */
const WATCH = "3 seconds"

/** A person there, as a member here or kept as a contact (""). */
const CONTACT = ""

const Source = Schema.Literals(["tracker", "github", "workspace", "chat"])

const ImportTrackerMessage = UiSchema.TaggedEnum({
	ChoseSource: { source: Source },
	TypedRepos: { repos: Schema.String },
	PickedExport: { file: Schema.instanceOf(File) },
	TypedKey: { key: Schema.String },
	ClickedStart: {},
	Started: { error: Schema.NullOr(Schema.String) },
	PickedPerson: { id: Schema.String, email: Schema.String },
	ToggledPrivate: { id: Schema.String, on: Schema.Boolean },
	ClickedConfirm: { id: Schema.String },
	ClickedStop: { id: Schema.String },
	Settled: { error: Schema.NullOr(Schema.String) },
	Watched: {},
	Refreshed: {},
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
	name: { fontSize: font.sm, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	past: { display: "flex", flexDirection: "column", gap: space.sm, margin: 0, padding: 0 },
	pastItem: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		listStyle: "none",
		fontSize: font.sm,
	},
	heading: { margin: 0, fontSize: font.sm, fontWeight: 600 },
})

/** Whether an import can still move: started, and not yet ended. */
const isOpen = (each: Import) => each.state === "uploaded" || each.state === "running"

/** What came in, said: "12 issues, 3 projects". */
const countsText = (counts: Import["counts"]) => {
	const said = Object.entries(counts)
		.filter(([, count]) => count > 0)
		.map(([kind, count]) => `${count} ${kind}`)
	return said.length === 0 ? "nothing" : said.join(", ")
}

const when = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

/** The ending of an import, in a line. */
const endedText = (each: Import) =>
	each.state === "done"
		? `Brought in ${countsText(each.counts)}`
		: each.state === "stopped"
			? `Stopped after ${each.done} records`
			: `Failed: ${failedWhy(each) ?? "it stopped answering"}`

/** The repositories typed for a GitHub import. */
const reposIn = (typed: string) => typed.split(/[\s,]+/u).filter((repo) => repo !== "")

/** Whether the form holds enough to start: a key, or for GitHub at least one repository. */
const startable = (model: {
	readonly source: string
	readonly repos: string
	readonly key: string
}) => (model.source === "github" ? reposIn(model.repos).length > 0 : model.key.trim() !== "")

/** The Import section's part for another tracker, or GitHub's issues. */
export const ImportTracker = Html.component({
	name: "ImportTracker",
	reads: { locale: localeSource },
	model: Schema.Struct({
		source: Source,
		/** for GitHub: the repositories, owner/name, one or more */
		repos: Schema.String,
		key: Schema.String,
		/** what was last asked about an import: on its way, or why it did not happen */
		asked: Asked,
		/** the person's picks over the defaults: who each person there is here */
		picks: Schema.Record(Schema.String, Schema.String),
		ticked: Schema.Array(Schema.String),
	}),
	message: ImportTrackerMessage,
	// the key is never written to the browser's history; the rest of the form is there on Back
	restore: (model) => ({ ...model, key: "", asked: askedAtRest(model.asked) }),
	queries: {
		imports: { query: ImportsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({
		source: "tracker" as const,
		repos: "",
		key: "",
		asked: IDLE,
		picks: {},
		ticked: [],
	}),
	subscriptions: () => [
		Subscription.make("watch", "imports", () =>
			Stream.tick(WATCH).pipe(Stream.map(() => ImportTrackerMessage.Watched())),
		),
	],
	update: ($, message) => {
		const settled = Command.match({
			onSuccess: () => ImportTrackerMessage.Settled({ error: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				ImportTrackerMessage.Settled({ error: failureText(failure) }),
		})
		return ImportTrackerMessage.match(message, {
			ChoseSource: ({ source }) => $.evolve({ source, key: "", asked: withoutFailure }),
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
			TypedKey: ({ key }) => $.evolve({ key, asked: withoutFailure }),
			ClickedStart: () => {
				const github = $.model.source === "github"
				if (isBusy($.model.asked) || !startable($.model)) {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					StartImport.make(
						github
							? { source: "github", key: githubKey(reposIn($.model.repos), $.model.key) }
							: { key: $.model.key },
					).pipe(Command.map(({ error }) => ImportTrackerMessage.Started({ error }))),
				)
			},
			// the key leaves the page as soon as the workspace answers, whatever it says
			Started: ({ error }) =>
				error === null
					? $.evolve({ asked: IDLE, key: "", repos: "", picks: {}, ticked: [] })
					: $.evolve({ asked: ended(error), key: "" }),
			PickedPerson: ({ id, email }) => $.evolve({ picks: { ...$.model.picks, [id]: email } }),
			ToggledPrivate: ({ id, on }) =>
				$.evolve({
					ticked: on
						? [...$.model.ticked.filter((each) => each !== id), id]
						: $.model.ticked.filter((each) => each !== id),
				}),
			ClickedConfirm: ({ id }) => {
				const open = Option.getOrUndefined(AsyncResult.value($.queries.imports))?.find(
					(each) => each.id === id,
				)
				if (open === undefined || isBusy($.model.asked)) {
					return $.model
				}
				const members = peopleOf($.queries.people).filter((each) => each.state !== "removed")
				const people = Object.fromEntries(
					open.offered.people.map((each) => {
						const picked = $.model.picks[each.id] ?? defaultOf(each.email, members)
						return [each.id, picked === CONTACT ? null : picked]
					}),
				)
				return $.evolve({ asked: BUSY }).run(
					ConfirmImport.make({ id, people, ticked: $.model.ticked }).pipe(settled),
				)
			},
			ClickedStop: ({ id }) => $.evolve({ asked: BUSY }).run(StopImport.make({ id }).pipe(settled)),
			Settled: ({ error }) => $.evolve({ asked: ended(error) }),
			Refreshed: () => $.model,
			Watched: () => {
				const open = Option.getOrUndefined(AsyncResult.value($.queries.imports))?.some(isOpen)
				return open === true
					? $.set($.model).run(
							RefreshImports.make({}).pipe(Command.as(ImportTrackerMessage.Refreshed())),
						)
					: $.model
			},
		})
	},
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const imports = Option.getOrUndefined(AsyncResult.value(h.queries.imports))
		const members = peopleOf(h.queries.people).filter((each) => each.state === "active")
		const open = imports?.find(isOpen)
		const past = (imports ?? []).filter((each) => !isOpen(each))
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
						? "Pick a chat export (.zip). Each public channel comes in with its messages and threads, and you say who is who. Private channels and direct messages come in only if you turn them on. Joins, pins and files stay behind, with file names left as text."
						: "Pick a docs export (.zip). Each page comes in as a doc, nested as it was, and each table of rows as a doc with the rows in it. Pictures and other files in it stay behind, with their links left as text.",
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
			if (open === undefined) {
				return [
					SegmentedControl(h, {
						key: "source",
						label: "Import from",
						size: "sm",
						value: model.source,
						options: [
							{ value: "tracker", label: "Issues from another tracker" },
							{ value: "github", label: "GitHub" },
							{ value: "workspace", label: "Docs (.zip)" },
							{ value: "chat", label: "Chat (.zip)" },
						],
						onChange: (value) =>
							ImportTrackerMessage.ChoseSource({
								source:
									value === "github" || value === "workspace" || value === "chat"
										? value
										: "tracker",
							}),
					}),
					...(exported ? exportView() : []),
					!exported &&
						h.p
							.attrs(sx(styles.hint))
							.children(
								github
									? "Name the repositories, owner/name. A public one needs nothing more. For a private one, paste a token that can read its issues: Kira keeps it only while the import runs, then forgets it. Pull requests, labels and milestones stay behind."
									: "Paste an API key from the tracker you're leaving. Kira keeps it only while the import runs, then forgets it.",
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
									.value(model.key)
									.on("input", ({ value }) => ImportTrackerMessage.TypedKey({ key: value })),
								Button(h, { size: "sm", emphasis: "outline", type: "submit" })
									.attrs({ disabled: busy || !startable(model) ? "" : undefined })
									.children(busy ? "Starting…" : "Start"),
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
			return [
				h.p
					.attrs(sx(styles.hint))
					.children(
						"Who is who? Someone matched to a member brings their work in as theirs; anyone else is kept as a contact, and what they wrote comes in marked as from outside.",
					),
				h.ul.attrs(sx(styles.people)).children(
					open.offered.people.flatMap((each) => {
						const picked = model.picks[each.id] ?? defaultOf(each.email, members)
						return [
							h.span
								.key(`${each.id}:name`)
								.attrs(sx(styles.name))
								.children(each.email === null ? each.name : `${each.name} (${each.email})`),
							Select(h)
								.key(`${each.id}:pick`)
								.attrs({ "aria-label": `${each.name} here` })
								.on("change", ({ value }) =>
									ImportTrackerMessage.PickedPerson({ id: each.id, email: value }),
								)
								.children(
									h.option
										.attrs({ value: CONTACT, selected: picked === CONTACT ? "" : undefined })
										.children("Keep as a contact"),
									...members.map((member) =>
										h.option
											.key(member.email)
											.attrs({
												value: member.email,
												selected: picked === member.email ? "" : undefined,
											})
											.children(member.name),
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
								"These were private there. Each comes in only if you turn it on, and then everyone in Kira, people and bots, can see it and all its messages.",
							),
						...open.offered.private.map((each) =>
							Switch(h, {
								key: `private:${each.id}`,
								size: "sm",
								checked: model.ticked.includes(each.id),
								label:
									each.seenBy === null || each.seenBy.length === 0
										? each.name
										: `${each.name}, seen by ${each.seenBy.join(", ")}`,
								onToggle: (on) => ImportTrackerMessage.ToggledPrivate({ id: each.id, on }),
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
			h.h3.attrs(sx(styles.heading)).children("From another tracker"),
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
										.attrs(sx(styles.name))
										.children(`${when(each.startedAt)} · ${endedText(each)}`),
									// named for what the page shows, which is true before and after it is
									// undone there: this list does not know whether it was
									each.done > 0 &&
										ButtonLink(h, importChangesHref(each.id), {
											size: "sm",
											emphasis: "ghost",
										}).children("What it brought in"),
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
