import { EVENT_RECORDS, EventOn } from "@kira/board/AutomationEvents"
import type { AutomationRun, StartedWith } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import type { Html } from "effect/ui/html"
import { causeWords } from "./AutomationPage.ts"
import { ago } from "./Dates.ts"
import type { Actor } from "./Issue.ts"
import { actorName } from "./Kira.ts"
import { saidIn } from "./Mentions.ts"
import { AppRoute, automationRunHref } from "./routes.ts"
import { capitalized } from "./ScheduleWords.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What started a run, as a person reads it: the record by its name, linked, then what happened to
// it, who did it and when. SEEN on live: it was the body the steps are filled from, ids and times in
// milliseconds included. That body stays one press away, since the steps' fields are named by it.

const styles = stylex.create({
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		minWidth: 0,
		padding: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
		fontSize: font.base,
	},
	line: { margin: 0, minWidth: 0, overflowWrap: "anywhere" },
	what: { color: color.muted },
	name: {
		color: color.fg,
		fontWeight: 500,
		textDecoration: { default: "none", ":is(a):hover": "underline" },
	},
	note: { margin: 0, color: color.muted, overflowWrap: "anywhere" },
	from: { color: "inherit" },
	fold: {
		width: "fit-content",
		fontSize: font.sm,
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
	// as a tool call's body is drawn: what came in is read as it came, and scrolls when it is long
	body: {
		margin: 0,
		maxBlockSize: 320,
		overflow: "auto",
		padding: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
		fontFamily: font.mono,
		fontSize: font.sm,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	folded: { marginBlockStart: space.sm },
})

const Text = Schema.optional(Schema.NullOr(Schema.String))

/** The parts of a record's body that are said; each kind of record has some of them. */
const RecordBody = Schema.fromJsonString(
	Schema.Struct({
		type: EventOn,
		kind: Text,
		key: Text,
		title: Text,
		name: Text,
		/** a message's words, or those a bot was named in */
		body: Text,
		/** where a message was said */
		channel: Text,
		issue_key: Text,
		/** a row's table and what is in it, by its fields' names */
		table: Text,
		cells: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Json))),
		/** a pull request's repository and its number there */
		repo: Text,
		number: Schema.optional(Schema.NullOr(Schema.Finite)),
		/** a deploy's worker */
		worker: Text,
		link: Text,
		by: Text,
		by_kind: Text,
	}),
)
type RecordBody = typeof RecordBody.Type

export interface StartedSaid {
	/** what kind of thing it is: "Issue", "Row in Orders" */
	readonly what: string
	readonly name: string
	readonly href: string | null
	/** what was said, for a message or where a bot was named */
	readonly quote: string | null
	/** what happened: "An issue was filed", and the run that did it when another run did */
	readonly happened: string
	readonly from: string | null
	/** who did it and when: "by Ada · 2h ago" */
	readonly by: string
}

/** A place of this app, or a pull request where its code host shows it. Anything else is no link. */
const hrefOf = (body: RecordBody): string | null => {
	const link = body.link ?? ""
	if (body.type === "pull_request") {
		return link.startsWith("https://") ? link : null
	}
	return Option.match(AppRoute.parse(link), {
		onNone: () => null,
		onSome: (route) => (route._tag === "NotFound" ? null : link),
	})
}

/** A run's page by its id, which is its automation's and its number: "auto_1.5". */
const runHref = (run: string): string | null => {
	const at = run.lastIndexOf(".")
	const number = Number(run.slice(at + 1))
	return at > 0 && Number.isInteger(number) ? automationRunHref(run.slice(0, at), number) : null
}

const QUOTE_MOST = 200

/** A row goes by the first words in it, as its table shows it first. */
const rowName = (cells: RecordBody["cells"]) =>
	Object.values(cells ?? {}).find((cell) => typeof cell === "string" && cell.trim() !== "")

const whatOf = (body: RecordBody): string => {
	const noun = capitalized(
		body.type === "doc" && (body.kind === "design" || body.kind === "whiteboard")
			? body.kind
			: EVENT_RECORDS[body.type].noun,
	)
	const where =
		body.type === "row"
			? body.table
			: (body.type === "message" || body.type === "bot") && body.channel
				? `#${body.channel}`
				: body.type === "message"
					? body.issue_key
					: null
	return where ? `${noun} in ${where}` : noun
}

/** What started a run, in words; null when its body is not a record's, and is shown as it came. */
export const startedSaid = (
	run: Pick<AutomationRun, "cause" | "createdAt">,
	words: string,
	actors: ReadonlyArray<Actor>,
	now: number | null,
): StartedSaid | null => {
	// what came from outside is not a record of this workspace, whatever it says it is
	if (run.cause.kind === "webhook" || run.cause.kind === "email") {
		return null
	}
	const body = Option.getOrUndefined(Schema.decodeUnknownOption(RecordBody)(words))
	if (body === undefined) {
		return null
	}
	// a bot is named in words by its own name, not its person's
	const named = actors.map(({ email, name, via }) => ({ email, name: via ?? name }))
	const said = saidIn(body.body ?? "", named)
	const cell = rowName(body.cells)
	const title =
		body.type === "message"
			? said
			: ((typeof cell === "string" ? cell : null) ??
				body.title ??
				body.name ??
				body.worker ??
				(body.repo ? `${body.repo} #${body.number ?? ""}` : ""))
	const name = [body.key, title.trim() || "Untitled"].filter(Boolean).join(" ")
	const cut = (text: string) =>
		text.length > QUOTE_MOST ? `${text.slice(0, QUOTE_MOST).trimEnd()}…` : text
	const when = ago(run.createdAt, now)
	return {
		what: whatOf(body),
		name: cut(name),
		href: hrefOf(body),
		quote: body.type === "bot" && said !== "" ? cut(said) : null,
		happened: causeWords(run.cause),
		from: run.cause.kind === "run" ? runHref(run.cause.run) : null,
		by: [
			// another run's body says who started that one, not this
			body.by && run.cause.kind !== "run"
				? `by ${actorName(actors, { by: body.by, kind: body.by_kind ?? null })}`
				: "",
			when,
		]
			.filter((each) => each !== "")
			.join(" · "),
	}
}

/** What started a run: the record in words with its body folded, the body as it came, or neither. */
export const RunStarted = <M>(
	h: Html.H<M>,
	run: Pick<AutomationRun, "cause" | "createdAt">,
	started: StartedWith,
	actors: ReadonlyArray<Actor>,
	now: number | null,
) => {
	if (started.kind !== "input") {
		return h.p
			.attrs(sx(styles.note))
			.children(
				started.kind === "nothing"
					? `${causeWords(run.cause)}, with nothing handed to it.`
					: "What it was started with can't be shown just now.",
			)
	}
	const said = startedSaid(run, started.words, actors, now)
	const body = h.pre
		.attrs({
			role: "region",
			tabindex: "0",
			"aria-label": "What it was started with",
			...sx(styles.body, said !== null && styles.folded),
		})
		.children(started.words)
	if (said === null) {
		return body
	}
	return h.div.attrs(sx(styles.card)).children(
		h.p.attrs(sx(styles.line)).children(
			h.span.attrs(sx(styles.what)).children(`${said.what} · `),
			said.href === null
				? h.span.attrs(sx(styles.name)).children(said.name)
				: h.a
						.attrs({
							href: said.href,
							...(said.href.startsWith("https://") && { target: "_blank", rel: "noreferrer" }),
							...sx(styles.name),
						})
						.children(said.name),
		),
		said.quote !== null && h.p.attrs(sx(styles.line)).children(said.quote),
		h.p
			.attrs(sx(styles.note))
			.children(
				said.from === null
					? said.happened
					: h.a.attrs({ href: said.from, ...sx(styles.from) }).children(said.happened),
				said.by === "" ? "" : ` · ${said.by}`,
			),
		h.details.children(
			h.summary.attrs(sx(styles.fold)).children("Its fields, as the steps use them"),
			body,
		),
	)
}
