import { digestOf } from "@kira/board/TextDigest"
import type { PullComment } from "@kira/board/PullComments"
import { Option, Record, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { SendPullComments } from "./CodeRun.ts"
import { PullCommentsOf } from "./kira/CodeNotes.ts"
import { nowOf, nowSource } from "./Now.ts"
import { OutsideMark } from "./Outside.ts"
import { quietList } from "./QuietRow.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { relativeTime } from "./ui/uicontext/components/domain/Time.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// What people and bots wrote on a session's pull request at the code host: each with who wrote it and
// where, and whether its agent was sent it. Its owner ticks some and sends them; nothing goes by
// itself. Every word is from outside, and shown as plain text.

const VERDICT_WORDS = {
	approved: "approved",
	changes_requested: "asked for changes",
	commented: "reviewed",
} as const satisfies Record<NonNullable<PullComment["verdict"]>, string>

/** Where it stands on its way to the agent, in words; nothing while it only waits. */
const STATE_WORDS = {
	Waiting: null,
	Sending: "Sent, with no word that it arrived. Sending it again is safe.",
	Sent: "Sent to the agent",
} as const satisfies Record<PullComment["state"]["_tag"], string | null>

const styles = stylex.create({
	item: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		paddingBlock: space.sm,
		minWidth: 0,
	},
	head: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
		rowGap: space.xs,
		fontSize: font.sm,
		color: color.muted,
		minWidth: 0,
	},
	who: {
		color: color.fg,
		fontWeight: 500,
		overflowWrap: "anywhere",
		textDecoration: { default: "none", ":hover": "underline" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	where: { overflowWrap: "anywhere", minWidth: 0 },
	body: {
		margin: 0,
		fontSize: font.base,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		maxHeight: 240,
		overflowY: "auto",
	},
	pick: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	folded: {
		fontSize: font.sm,
		color: color.muted,
		cursor: "pointer",
		minBlockSize: density.control,
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	top: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		minHeight: 28,
	},
})

/** Who wrote it, what they said of the pull request, where, and when. `placed`: with the line it is on. */
export const PullCommentHead = <M>(
	h: Html.H<M>,
	comment: PullComment,
	{
		placed,
		now,
		source,
	}: {
		readonly placed: boolean
		readonly now: number | null
		readonly source?: string | undefined
	},
) =>
	h.div.attrs(sx(styles.head)).children(
		h[comment.url === null ? "span" : "a"]
			.attrs({
				...(comment.url === null
					? {}
					: { href: comment.url, target: "_blank", rel: "noopener noreferrer" }),
				...sx(styles.who),
			})
			.children(comment.author),
		source !== undefined && h.span.attrs(sx(styles.where)).children(source),
		comment.verdict !== null && h.span.children(VERDICT_WORDS[comment.verdict]),
		comment.path !== null &&
			placed &&
			h.span
				.attrs(sx(styles.where))
				.children(`${comment.path}${comment.line === null ? "" : `, line ${comment.line}`}`),
		h.span.children(
			relativeTime(
				new Date(comment.at).toISOString(),
				now === null ? undefined : new Date(now).toISOString(),
			),
		),
		OutsideMark(h),
	)

/** Its words, as plain text; nothing for a review with none. */
export const PullCommentBody = <M>(h: Html.H<M>, { body }: PullComment) =>
	body !== "" && h.p.attrs(sx(styles.body)).children(body)

const Message = UiSchema.TaggedEnum({
	Ticked: { id: Schema.String, base: Schema.String, on: Schema.Boolean },
	ClickedSend: { reviewed: Schema.Record(Schema.String, Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const PullComments = Html.component({
	name: "PullComments",
	reads: { now: nowSource },
	props: Schema.Struct({
		session: Schema.String,
		/** its owner reads it, and its agent is there to be told */
		sends: Schema.Boolean,
		/** only those on this line of the changed file */
		on: Schema.NullOr(Schema.Struct({ path: Schema.String, line: Schema.Int })),
	}),
	model: Schema.Struct({
		ticked: Schema.Record(Schema.String, Schema.String),
		asked: Asked,
	}),
	message: Message,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		read: { query: PullCommentsOf, args: ({ props }) => ({ session: props.session }) },
	},
}).make({
	init: () => ({ ticked: {}, asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
			Ticked: ({ id, base, on }) =>
				$.evolve({
					ticked: on ? Record.set($.model.ticked, id, base) : Record.remove($.model.ticked, id),
				}),
			ClickedSend: ({ reviewed }) => {
				return isBusy($.model.asked) || Record.isEmptyRecord(reviewed)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SendPullComments.make({ id: $.props.session, reviewed }).pipe(
								Command.match({
									onSuccess: () => Message.Settled({ reason: null }),
									onFailure: (reason: string) => Message.Settled({ reason }),
								}),
							),
						)
			},
			Settled: ({ reason }) =>
				$.evolve({ asked: ended(reason), ...(reason === null ? { ticked: {} } : {}) }),
		}),
	view: (h, model) => {
		const { sends, on } = h.props
		const comments = (Option.getOrUndefined(stillOpen(h.queries.read))?.comments ?? []).filter(
			(comment) => on === null || (comment.path === on.path && comment.line === on.line),
		)
		if (comments.length === 0) {
			return h.span.attrs({ hidden: "" })
		}
		const now = nowOf(h)
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const reviewed = Record.filter(model.ticked, (base, id) =>
			comments.some(
				(comment) =>
					comment.id === id && comment.state._tag !== "Sent" && digestOf(comment.body) === base,
			),
		)
		const count = Object.keys(reviewed).length
		const item = (comment: (typeof comments)[number]) => {
			const source = comment.repo === undefined ? undefined : `${comment.repo}#${comment.number}`
			const words = STATE_WORDS[comment.state._tag]
			return h.li
				.key(comment.id)
				.attrs({ "data-outside": "", ...sx(styles.item) })
				.children(
					h.div.attrs(sx(styles.pick)).children(
						sends &&
							comment.state._tag !== "Sent" &&
							Checkbox(h, {
								key: `tick:${comment.id}`,
								checked: Object.hasOwn(reviewed, comment.id),
								disabled: busy,
								ariaLabel: `Pick ${comment.author}'s comment${source === undefined ? "" : " on " + source}`,
								onToggle: (picked) =>
									Message.Ticked({ id: comment.id, base: digestOf(comment.body), on: picked }),
							}),
						PullCommentHead(h, comment, { placed: on === null, now, source }),
					),
					PullCommentBody(h, comment),
					words !== null && h.p.attrs(sx(styles.note)).children(words),
				)
		}
		const list = (some: typeof comments) => h.ul.attrs(sx(quietList.list)).children(some.map(item))
		const people = comments.filter(({ writer }) => writer !== "bot")
		const bots = comments.filter(({ writer }) => writer === "bot")
		const heading = on === null ? "Pull request comments" : "From the pull request"
		return h.section
			.attrs({ "aria-label": heading, ...sx(quietList.root) })
			.children(
				h.div
					.attrs(sx(styles.top))
					.children(
						h.h3.attrs(sx(quietList.heading)).children(heading),
						sends &&
							count > 0 &&
							Button(h, { size: "sm" })
								.disabled(busy)
								.on("click", Message.ClickedSend({ reviewed }))
								.children(`Send ${count} to the agent`),
					),
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				people.length > 0 && list(people),
				bots.length > 0 &&
					h.details.children(
						h.summary
							.attrs(sx(styles.folded))
							.children(`${bots.length} from ${bots.length === 1 ? "a bot" : "bots"}`),
						list(bots),
					),
			)
	},
})
