import { Effect, Option, Schema } from "effect"
import type { CodeLife, CodeSession, CodeSessions } from "./CodeSessions.ts"
import type { Projects } from "./Projects.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// A review of a hosted session's changes: a second session on the agents' host, whose agent has no
// tool that runs or writes anything. It reads what the first session changed and gives back its
// findings through one tool of a fixed shape; each becomes a comment on the line it names
// (CodeComments.ts), which a person sends to the working agent or dismisses.

/** REVIEW_LOOKS_MOST: the longest a project's "What to look for in review" may be. */
export const REVIEW_LOOKS_MOST = 4000
export const ReviewLooks = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(REVIEW_LOOKS_MOST),
)

/** FINDINGS_MOST: the most findings one answer of a reviewer may hold: more would not be read. */
export const FINDINGS_MOST = 30

/** The tool a reviewer answers with. */
export const REVIEW_TOOL = "report_review"

/** One thing a reviewer found: a file as the changes name it, a line of its new text, and what is wrong. */
export const Finding = Schema.Struct({
	path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
	line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	comment: Schema.String.check(Schema.isMinLength(1)),
})
export type Finding = typeof Finding.Type

/** The same shape as the host is told of it. */
export const FINDINGS_SCHEMA = {
	type: "object",
	properties: {
		findings: {
			type: "array",
			maxItems: FINDINGS_MOST,
			description: "What you found, the most important first; empty when nothing needs changing",
			items: {
				type: "object",
				properties: {
					path: { type: "string", description: "The file, exactly as the diff names it" },
					line: {
						type: "integer",
						minimum: 1,
						description:
							"The line of the file's new text it is about; of its old text for a removed file",
					},
					comment: {
						type: "string",
						description: "What is wrong and what to do about it, in a sentence or two",
					},
				},
				required: ["path", "line", "comment"],
			},
		},
	},
	required: ["findings"],
} as const

const Reported = Schema.Struct({ findings: Schema.Array(Schema.Unknown) })
const readReported = Schema.decodeUnknownOption(Reported)
const readFinding = Schema.decodeUnknownOption(Finding)

/**
 * What a reviewer's call holds: its findings in that shape, and how many were not in it. None when
 * the call is not a list of findings at all.
 */
export const findingsIn = (
	input: unknown,
): Option.Option<{ readonly findings: ReadonlyArray<Finding>; readonly unread: number }> =>
	Option.map(readReported(input), ({ findings: given }) => {
		const findings = given.flatMap((each) =>
			Option.match(readFinding(each), {
				onNone: () => [],
				onSome: (finding) => {
					const comment = finding.comment.trim()
					return comment === "" ? [] : [{ ...finding, comment }]
				},
			}),
		)
		const kept = findings.slice(0, FINDINGS_MOST)
		return { findings: kept, unread: given.length - kept.length }
	})

/** What a reviewer is asked: the same each time, with what its project says to look for. */
export const reviewPrompt = (title: string, looks: string | null): string =>
	[
		`Review the changes of the coding session "${title}". Look for mistakes: code that does not do what it is meant to, cases it misses, and what it breaks elsewhere. Leave out matters of taste and what is already right.`,
		...(looks === null ? [] : [`What this project looks for in review:\n${looks}`]),
	].join("\n\n")

/**
 * Where the changes a reviewer read came from, so that what it finds is placed in the same text:
 *
 * - `Session`: the session's workspace, as this run of it left it.
 * - `Pull`: its pull request on the code host, between these two commits. For an agent service that
 *   has no call for what a session changed.
 */
export const ReviewSource = Schema.Union([
	Schema.TaggedStruct("Session", { run: Schema.String }),
	Schema.TaggedStruct("Pull", {
		repo: Schema.String,
		number: Schema.Int,
		base: Schema.String,
		head: Schema.String,
	}),
])
export type ReviewSource = typeof ReviewSource.Type

/** Why a changed file was not given to a reviewer. */
export const UnseenWhy = Schema.Literals(["secret", "binary", "too_large", "unread", "no_room"])
export type UnseenWhy = typeof UnseenWhy.Type
/** The same in a few words, for the reviewer and for the page. */
export const UNSEEN_WORDS = {
	secret: "its name says it holds a secret",
	binary: "not text",
	too_large: "too large to show",
	unread: "its change could not be read",
	no_room: "past what one review reads",
} as const satisfies Readonly<Record<UnseenWhy, string>>

/** The changed files a reviewer was not given, by name, and how many more nobody named. */
export const Unseen = Schema.Struct({
	files: Schema.Array(Schema.Struct({ path: Schema.String, why: UnseenWhy })),
	more: Schema.Int,
})
export type Unseen = typeof Unseen.Type
const NOTHING_UNSEEN: Unseen = { files: [], more: 0 }

/** What a reviewer was given: whence, and what was left out. Kept with the review, as JSON. */
export const ReviewGiven = Schema.Struct({ from: ReviewSource, unseen: Unseen })
export type ReviewGiven = typeof ReviewGiven.Type
const GivenText = Schema.fromJsonString(ReviewGiven)
const readGiven = Schema.decodeUnknownOption(GivenText)
const writeGiven = Schema.encodeSync(GivenText)

/**
 * Whether a session's changes can be reviewed now:
 *
 * - `Offered`: there are changes, and Kira can read them.
 * - `NothingYet`: no turn of it that ended changed a file.
 * - `Unreadable`: Kira has no way to read them, and why.
 */
export const ReviewOffer = Schema.Union([
	Schema.TaggedStruct("Offered", {}),
	Schema.TaggedStruct("NothingYet", {}),
	Schema.TaggedStruct("Unreadable", { why: Schema.String }),
])
export type ReviewOffer = typeof ReviewOffer.Type

/**
 * How a review stands, for the page of the changes it is of:
 *
 * - `Working`: it waits for its run, or its agent reads the changes.
 * - `Found`: it answered, with this many findings. None is an answer too.
 * - `NotStarted`: it got no run. Its own page says why, and its person can start it again there.
 * - `Silent`: its agent stopped, or its run ended, and it gave no findings.
 */
export const ReviewStands = Schema.Union([
	Schema.TaggedStruct("Working", {}),
	Schema.TaggedStruct("Found", { count: Schema.Int }),
	Schema.TaggedStruct("NotStarted", {}),
	Schema.TaggedStruct("Silent", {}),
])
export type ReviewStands = typeof ReviewStands.Type

/** A review of a session's changes: the session it is, who asked for it, and how it stands. */
export const CodeReviewed = Schema.Struct({
	id: Id,
	owner: Schema.String,
	at: Schema.Int,
	stands: ReviewStands,
	/** the changed files it did not look at */
	unseen: Unseen.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NOTHING_UNSEEN))),
})
export type CodeReviewed = typeof CodeReviewed.Type

/** REVIEWS_SHOWN: the newest reviews of a session its changes page says. */
export const REVIEWS_SHOWN = 5

export const reviewStands = (life: CodeLife, found: number | null): ReviewStands => {
	if (found !== null) {
		return { _tag: "Found", count: found }
	}
	switch (life._tag) {
		case "NotStarted": {
			return { _tag: "NotStarted" }
		}
		case "Idle":
		case "Ended":
		case "Closed": {
			return { _tag: "Silent" }
		}
		// a reviewer has nothing to ask: one seen waiting is about to be answered
		case "Starting":
		case "Started":
		case "Working":
		case "Waiting":
		case "Terminal": {
			return { _tag: "Working" }
		}
	}
}

/** The longest a session's title may be (CodeTitle), which a review's is cut to. */
const TITLE_MOST = 200
const titleFor = (title: string): string => {
	const whole = `Review: ${title}`
	return whole.length > TITLE_MOST ? `${whole.slice(0, TITLE_MOST - 1).trimEnd()}…` : whole
}

export const makeCodeReviews = (
	sql: Sql,
	code: Pick<CodeSessions, "get" | "host">,
	projects: Pick<Projects, "get">,
) => {
	/** What a review's agent was given; none before it was. */
	const given = (review: string): ReviewGiven | undefined =>
		Option.getOrUndefined(
			readGiven(
				rows(
					sql,
					Schema.Struct({ saw: Schema.NullOr(Schema.String) }),
					"SELECT review_saw AS saw FROM code_sessions WHERE id = ?",
					review,
				)[0]?.saw,
			),
		)
	const of = (session: string): ReadonlyArray<CodeReviewed> =>
		rows(
			sql,
			Schema.Struct({ id: Id }),
			"SELECT id FROM code_sessions WHERE reviews = ? AND archived = 0 ORDER BY created_at DESC, id DESC LIMIT ?",
			session,
			REVIEWS_SHOWN,
		).flatMap(({ id }) => {
			const review = code.get(id)
			return review === undefined
				? []
				: [
						{
							id,
							owner: review.owner,
							at: review.createdAt,
							stands: reviewStands(review.life, review.reviewFound),
							unseen: given(id)?.unseen ?? NOTHING_UNSEEN,
						},
					]
		})
	return {
		/** A session's newest reviews, the newest first. */
		of,

		given,

		/** Its reviewer is given these changes: where they came from, and what was left out. */
		give: (review: string, what: ReviewGiven): void =>
			sql.run(
				"UPDATE code_sessions SET review_saw = ? WHERE id = ? AND reviews IS NOT NULL",
				writeGiven(what),
				review,
			),

		/**
		 * Asks for a review of a hosted session's changes: a session of the caller's own on the host.
		 * Whoever reads the changes may ask, one review at a time. A session on a person's machine is
		 * not reviewed so: its files are its person's alone to read.
		 */
		ask: (session: string, review: string, actor: Actor, key: string): CodeSession => {
			const reviewed = code.get(session)
			if (reviewed === undefined) {
				throw refusal("NotFound")
			}
			if (reviewed.archived) {
				throw refusal("Archived")
			}
			if (reviewed.machine !== null) {
				throw refusal(
					"BadInput",
					"A session on a person's machine can't be reviewed here: its files stay there.",
				)
			}
			if (reviewed.reviews !== null) {
				throw refusal("BadInput", "This session is itself a review.")
			}
			const going = of(session).find((each) => each.stands._tag === "Working")
			if (going !== undefined && going.id !== review) {
				throw refusal("Changed", "A review of these changes is already going.")
			}
			const looks =
				reviewed.project === null ? null : (projects.get(reviewed.project)?.review_looks ?? null)
			return code.host(
				{
					id: review,
					title: titleFor(reviewed.title),
					project: reviewed.project,
					prompt: reviewPrompt(reviewed.title, looks),
				},
				actor,
				key,
				null,
				session,
			)
		},
	}
}
export type CodeReviews = ReturnType<typeof makeCodeReviews>
