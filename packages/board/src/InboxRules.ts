import { RESUME_MISSED, TOLD_WORDS } from "./CodeTold.ts"

/**
 * What the inbox holds, decided in one place. A notice's cause stays in the
 * inbox only while it stands (its `live`), and only when it is kept here.
 * A cause this table does not name is never kept.
 */

/** What the keep rule reads off a notice's cause, and its notice's subject. */
export interface CauseFacts {
	readonly subjectType: string
	readonly reason: string
	readonly sourceType: string
	readonly why: string | null
	readonly key: string | null
}

/** One extra condition a row's cause must meet: each named part must match. */
interface Clause {
	readonly sourceType?: string
	/** the words the cause was told in, when it was no message of its own */
	readonly why?: ReadonlyArray<string>
	/** how a cause's key must end, when its kind is only in its key */
	readonly keyEnds?: string
}

/** A row of the keep rule: the reasons it keeps, and whether they are questions. */
interface Rule {
	readonly reason: string
	readonly when: ReadonlyArray<Clause>
	/** a question stands until it is answered, so it has no Done */
	readonly asks: boolean
	/** what makes it a question, when only one of its kinds is */
	readonly asksWhen?: ReadonlyArray<Clause>
}

const TOLD = [
	TOLD_WORDS.needs_you,
	TOLD_WORDS.at_limit,
	TOLD_WORDS.no_price,
	RESUME_MISSED,
] as const

/** The keep rule: every cause a notice's subject may show in the inbox. */
const RULES: ReadonlyArray<Rule> = [
	{ reason: "mention", when: [{}], asks: false },
	{ reason: "assigned", when: [{}], asks: false },
	// after Notices stops telling project members, only a new lead says this
	{ reason: "added", when: [{}], asks: false },
	{ reason: "regressed", when: [{}], asks: false },
	{ reason: "suggested", when: [{}], asks: true },
	{ reason: "automation_offered", when: [{}], asks: true },
	{ reason: "automation_off", when: [{}], asks: false },
	{ reason: "triggers_dropped", when: [{}], asks: false },
	{ reason: "not_backed_up", when: [{}], asks: false },
	{
		// what a bot said on its own: a task that stopped, its limit reached, and a chat app it no
		// longer reads (not nearing its limit, and not what a limit left waiting)
		reason: "bot_said",
		when: [
			{ sourceType: "bot_task" },
			{ sourceType: "bot_limit", keyEnds: ":Reached" },
			{ sourceType: "bot_link" },
		],
		asks: false,
	},
	{
		// a session stands a way its person must hear; only waiting on them is a question
		reason: "session",
		when: [{ sourceType: "code_stands", why: TOLD }],
		asks: false,
		asksWhen: [{ sourceType: "code_stands", why: [TOLD_WORDS.needs_you] }],
	},
]

const clauseKeeps = (facts: CauseFacts, clause: Clause): boolean => {
	const why = clause.why === undefined || (facts.why !== null && clause.why.includes(facts.why))
	const key =
		clause.keyEnds === undefined || (facts.key !== null && facts.key.endsWith(clause.keyEnds))
	return why && key && (clause.sourceType === undefined || facts.sourceType === clause.sourceType)
}

const ruleOf = (facts: CauseFacts): Rule | undefined =>
	RULES.find(
		(rule) =>
			rule.reason === facts.reason && rule.when.some((clause) => clauseKeeps(facts, clause)),
	)

/** Whether a cause is one the inbox holds. Chat's causes (on a channel) never are. */
export function inboxKeeps(facts: CauseFacts): boolean {
	return facts.subjectType !== "channel" && ruleOf(facts) !== undefined
}

/** Whether a kept cause is a question: it stands until answered, so it has no Done. */
export function inboxAsks(facts: CauseFacts): boolean {
	if (facts.subjectType === "channel") {
		return false
	}
	const rule = ruleOf(facts)
	if (rule === undefined) {
		return false
	}
	if (rule.asksWhen === undefined) {
		return rule.asks
	}
	return rule.asksWhen.some((clause) => clauseKeeps(facts, clause))
}

/** One SQL comparison for a clause's named parts, all ANDed; a bare clause is simply true. */
const said = (words: string) => `'${words.replaceAll("'", "''")}'`

const clauseSql = (cause: string, clause: Clause): string => {
	const parts = [
		clause.sourceType === undefined
			? undefined
			: `${cause}.source_type = ${said(clause.sourceType)}`,
		clause.why === undefined ? undefined : `${cause}.why IN (${clause.why.map(said).join(", ")})`,
		clause.keyEnds === undefined
			? undefined
			: `substr(${cause}.key, -${clause.keyEnds.length}) = ${said(clause.keyEnds)}`,
	]
	const named = parts.filter((found) => found !== undefined)
	return named.length === 0 ? "1" : named.join(" AND ")
}

/** The keep rule over two table aliases: the notice's, and its cause's. */
export function inboxKeepsSql(notice: string, cause: string): string {
	const rows = RULES.map((rule) => {
		const when = rule.when.map((clause) => clauseSql(cause, clause)).join(" OR ")
		return `(${cause}.reason = '${rule.reason}' AND (${when}))`
	})
	return `(${notice}.subject_type != 'channel' AND (${rows.join(" OR ")}))`
}

/** The questions over the same two aliases: which kept causes are ones to answer. */
export function inboxAsksSql(notice: string, cause: string): string {
	const rows = RULES.flatMap((rule) => {
		if (!rule.asks && rule.asksWhen === undefined) {
			return []
		}
		const kinds = (rule.asksWhen ?? rule.when)
			.map((clause) => clauseSql(cause, clause))
			.join(" OR ")
		return [`(${cause}.reason = '${rule.reason}' AND (${kinds}))`]
	})
	return `(${notice}.subject_type != 'channel' AND (${rows.join(" OR ")}))`
}
