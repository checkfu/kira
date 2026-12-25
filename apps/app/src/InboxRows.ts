import { askedTogether } from "@kira/board/ApprovalGroups"
import type { Waiting } from "@kira/board/ApprovalGroups"
import { WHY_IT_ASKS } from "@kira/board/ApprovalWords"
import { isNoticeReason, isSubjectType } from "@kira/board/Notices"
import type { InboxNotice } from "@kira/board/Notices"
import type { RowCard } from "@kira/board/DataTables"
import { approvalHref, atMessage, automationHref, codeSessionHref, noticeHref } from "./routes.ts"
import type { InboxOpen } from "./routes.ts"
import { saidIn } from "./Mentions.ts"
import { STATUSES, statusLabel } from "./Issue.ts"
import type { Actor } from "./Issue.ts"
import { PROJECT_STATUSES, projectStatusLabel } from "./Project.ts"
import { botNameOf, nameOf } from "./Kira.ts"
import { channelTitle } from "./Chat.ts"
import type { Channel } from "@kira/board/Channels"

/** What naming a direct conversation reads off a channel. */
type ChannelNames = Pick<Channel, "id" | "direct" | "members"> & { readonly title: string }
import { askerOf, saidOf } from "./ApprovalCards.ts"
import type { InboxItem } from "./ui/uicontext/components/Inbox.core.ts"
import type { Actor as InboxActor } from "./ui/uicontext/components/domain/Actor.ts"
// What one inbox row is, of any kind, and the one array of them the list shows: held approvals,
// conversations of bots that wait, and notices. The order is the board's: oldest first, by when
// each row's latest cause came. InboxNotices.ts reads the board and calls `inboxItems`; the list
// draws what it returns as it is.

/**
 * Where a status change took an issue or a project, by the status's own name: the board says the status it was
 * given as the change's words. Undefined for any other notice, and from a board before it.
 */
const movedTo = (notice: Pick<InboxNotice, "subjectType" | "reason" | "latest" | "excerpt">) => {
	if ((notice.latest ?? notice.reason) !== "status") {
		return undefined
	}
	const issue = STATUSES.find((each) => each === notice.excerpt)
	const project = PROJECT_STATUSES.find((each) => each === notice.excerpt)
	return notice.subjectType === "issue" && issue !== undefined
		? statusLabel[issue]
		: notice.subjectType === "project" && project !== undefined
			? projectStatusLabel[project]
			: undefined
}

/** What happened, in the words a row says it: "Ada mentioned you". */
export const whatHappened = (notice: InboxNotice, who: string) => {
	const via = notice.via === null ? "" : ` via ${notice.via}`
	const to = movedTo(notice)
	const said = {
		mention: `${who}${via} mentioned you`,
		// said in a direct conversation: to the people in it, so to you
		direct: `${who}${via} wrote to you`,
		assigned: `${who}${via} assigned it to you`,
		added: `${who}${via} added you to it`,
		taken_off: `${who}${via} took you off it`,
		regressed: "It came back after it was resolved",
		automation_off: "It turned itself off",
		automation_offered: "You are asked to take it over",
		automation_taken: "Someone took it over from you",
		triggers_dropped: "It let triggers go",
		run_failed: "One of its runs failed",
		run_over_budget: "One of its runs went over its budget",
		run_waiting_long: "One of its runs still waits for your yes",
		run_done: "One of its runs is done",
		bot_said: `${who} answered on its own`,
		// a session says what happened in kira's own words, not a person's: a browser notice may too
		session: notice.excerpt ?? "It changed how it stands",
		lead: `${who}${via} finished the last open issue`,
		update: `${who}${via} posted an update`,
		status: to === undefined ? `${who}${via} changed its status` : `${who}${via} moved it to ${to}`,
		suggested: `${who}${via} suggested changes`,
		unassigned:
			notice.subjectType === "issue"
				? `${who}${via} removed its assignee from the workspace`
				: `${who}${via} removed its lead from the workspace`,
		reply: `${who}${via} replied`,
		not_backed_up: "It hasn't been backed up for a day",
	}
	// a reason added since this page was loaded: said in general words
	// the words go with who did the latest; a server from before says only the strongest reason
	const reason = notice.latest ?? notice.reason
	const latest = isNoticeReason(reason) ? said[reason] : `${who}${via} did something there`
	// a row that folds a mention in with other things says so first: it is the one a person must not miss
	const mentioned = reason !== "mention" && notice.reasons.includes("mention")
	return mentioned ? `You were mentioned · ${latest}` : latest
}

/**
 * Who did what a row says, as the list draws them before it: a person by their face; an
 * automation, a bot or a coding session telling in its own words by its mark.
 */
const actorOf = (notice: InboxNotice, actors: ReadonlyArray<Actor>): InboxActor => {
	const kind =
		notice.subjectType === "automation"
			? "routine"
			: notice.subjectType === "bot"
				? "agent"
				: notice.subjectType === "code_session" || notice.subjectType === "workspace"
					? "system"
					: "person"
	return { id: notice.by, name: nameOf(actors, notice.by), kind }
}

/** A notice as an inbox row: its subject, what happened, and a link to it. */
export const rowOf = (
	notice: InboxNotice,
	prefix: string,
	actors: ReadonlyArray<Actor>,
	rows: ReadonlyArray<RowCard>,
): InboxItem => {
	const issue = notice.subjectType === "issue" && notice.number !== null
	// a table's row is named by its row, its table beside it as an issue's key is; until its card
	// is read, by its table
	const row =
		notice.subjectType === "row" ? rows.find((card) => card.id === notice.subject) : undefined
	const via = notice.via === null ? null : botNameOf(actors, notice.via)
	// an automation, a bot doing what it does on its own, or a coding session tells in its own words
	const told =
		(notice.subjectType === "automation" ||
			notice.subjectType === "bot" ||
			notice.subjectType === "workspace" ||
			notice.subjectType === "code_session") &&
		notice.excerpt !== null
	return {
		id: String(notice.id),
		title: row === undefined ? notice.title : row.name === "" ? "Untitled row" : row.name,
		// an automation says why outright: "It turned itself off: 3 runs in a row failed."
		...(told
			? { summary: notice.excerpt }
			: {
					summary: whatHappened({ ...notice, via }, nameOf(actors, notice.by)),
					// a status's word is said in the summary, by its name
					...(notice.excerpt === null || movedTo(notice) !== undefined
						? {}
						: { detail: saidIn(notice.excerpt, actors) }),
				}),
		...(issue ? { prefix: `${prefix}-${notice.number}` } : {}),
		actor: actorOf(notice, actors),
		...(row === undefined ? {} : { prefix: row.tableTitle }),
		// it opens beside the inbox, at the message behind it; the panel links to its own page. A kind
		// of subject added since this page was loaded opens where the server says.
		href:
			notice.subjectType === "automation"
				? // the run it is about, when it is about one
					(notice.path ?? automationHref(notice.subject))
				: notice.subjectType === "code_session"
					? codeSessionHref(notice.subject)
					: notice.subjectType === "bot" && notice.path !== null
						? notice.path
						: (notice.subjectType === "workspace" || !isSubjectType(notice.subjectType)) &&
							  notice.path !== null
							? notice.path
							: `${noticeHref(String(notice.id))}${atMessage(notice.message)}`,
		at: new Date(notice.at).toISOString(),
		read: notice.state !== "unread",
		// a question stands until it is answered: no Done on it (InboxNotice.asks)
		...(notice.asks ? { fixed: true, needsYou: true } : {}),
	}
}

/** The row a held command has in the list: no notice has such an id, which is a number. */
const APPROVAL_ROW = "approval:"
export const approvalRow = (id: string) => `${APPROVAL_ROW}${id}`

/** The row of what is open beside the list, by the list's own ids. */
export const openRow = (open: InboxOpen): string | null =>
	open._tag === "None" ? null : open._tag === "Approval" ? approvalRow(open.id) : open.id

/**
 * What a bot sent that waits for a yes, as an inbox row: what is asked, who asks, and a link to it
 * in full, where it is answered. Many requests for the same kind of thing are one row. It leaves
 * when it is answered, never by being read or done with. Only what is for its person to decide is
 * a row of theirs (approval.for === me); what a bot asks of another member is theirs alone.
 */
const heldRow = (
	{ id, approvals }: Waiting,
	actors: ReadonlyArray<Actor>,
	me: string | null,
): InboxItem => {
	const [approval] = approvals
	const client = approval.client ?? nameOf(actors, approval.bot)
	const many = approvals.length
	// what it touches or costs, before it is opened: the first thing its card says
	const [fact] =
		many === 1 ? saidOf(approval).facts.filter(({ label }) => label !== WHY_IT_ASKS) : []
	return {
		id: approvalRow(id),
		title: many === 1 ? saidOf(approval).title : askedTogether(approvals),
		summary: `Asked by ${askerOf(approval, actors, me)}${many === 1 ? "" : `, in ${many} requests`}${fact === undefined ? "" : ` · ${fact.label}: ${fact.value}`}`,
		actor: { id: approval.bot, name: client, kind: "agent" },
		href: approvalHref(id),
		at: new Date(approval.askedAt).toISOString(),
		read: false,
		fixed: true,
		needsYou: true,
	}
}

/** What an inbox whose sources are read holds: one array, oldest first. */
export const inboxItems = (sources: {
	/** the person's notices, as the board listed them */
	notices: ReadonlyArray<InboxNotice>
	/** the held commands that still wait for a yes */
	waiting: ReadonlyArray<Waiting>
	/** the conversations of bots that wait on their person, as rows */
	asks: ReadonlyArray<InboxItem>
	/** who is signed in: whose approvals are theirs to decide */
	me: string | null
	/** the members and bots, by name */
	actors: ReadonlyArray<Actor>
	/** the workspace's address prefix, for an issue's key */
	prefix: string
	/** the table's rows the notices are about, by their names */
	rows: ReadonlyArray<RowCard>
	/** the channels, for naming a direct conversation */
	channels: ReadonlyArray<ChannelNames>
}): ReadonlyArray<InboxItem> => {
	const { notices, waiting, asks, me, actors, prefix, rows, channels } = sources
	const titled = (notice: InboxNotice): InboxNotice =>
		notice.subjectType === "channel"
			? {
					...notice,
					title: channelTitle({ id: notice.subject, title: notice.title }, channels, me, actors),
				}
			: notice
	const held = waiting.filter(({ approvals }) => approvals.some((each) => each.for === me))
	return [
		...held.map((each) => heldRow(each, actors, me)),
		...asks,
		...notices.map((notice) => rowOf(titled(notice), prefix, actors, rows)),
	].toSorted((one, other) => one.at.localeCompare(other.at))
}
