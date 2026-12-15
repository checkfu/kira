import type { PullComment } from "@kira/board/PullComments"
import { reviewBotsOf } from "@kira/board/Projects"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { SendPullComments } from "./CodeRun.ts"
import { settledAs } from "./kira/Edits.ts"
import { EditProject, PullCommentsOf } from "./Kira.ts"
import { nowOf, nowSource } from "./Now.ts"
import { OutsideMark } from "./Outside.ts"
import { quietList } from "./QuietRow.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { relativeTime } from "./ui/uicontext/components/domain/Time.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What people and bots wrote on a session's pull request, beside its checks: each with who wrote it
// and where, and whether its agent has read it. Its owner sends one, or all of them. Every word is
// from outside, and shown as plain text.

/** What its project says of it: whether Kira sends by itself, and the bots it listens to. */
const Listening = Schema.Struct({
	project: Schema.String,
	bots: Schema.NullOr(Schema.String),
})

const VERDICT_WORDS = {
	approved: "approved",
	changes_requested: "asked for changes",
	commented: "reviewed",
} as const satisfies Record<NonNullable<PullComment["verdict"]>, string>

/** Where it stands on its way to the agent, in words; nothing while it only waits. */
export const pullCommentState = (
	comment: PullComment,
	tells: "agent" | null,
	listens: boolean,
): string | null => {
	switch (comment.state._tag) {
		case "Sent": {
			return "Sent to the agent"
		}
		case "Sending": {
			return "Sent, with no word that it arrived. Sending it again is safe."
		}
		case "Waiting": {
			if (tells === null) {
				return null
			}
			switch (comment.writer) {
				// its agent writes there under its owner's name, so Kira can't tell the two apart
				case "author": {
					return "By the pull request's author: sent only when you press."
				}
				case "other": {
					return "Not a member of the repository: sent only when you press."
				}
				case "bot": {
					return listens ? null : "A bot this project doesn't listen to: sent only when you press."
				}
				case "member": {
					return null
				}
			}
		}
	}
}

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
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	top: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		minHeight: 28,
	},
})

const Message = UiSchema.TaggedEnum({
	ClickedSend: { ids: Schema.Array(Schema.String) },
	ClickedListen: { bot: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const PullComments = Html.component({
	name: "PullComments",
	reads: { now: nowSource },
	props: Schema.Struct({
		session: Schema.String,
		/** its owner reads it, and its agent is there to be told: a machine's session only lists them */
		sends: Schema.Boolean,
		onMachine: Schema.Boolean,
		tells: Schema.NullOr(Schema.Literals(["agent"])),
		listening: Schema.NullOr(Listening),
	}),
	model: Schema.Struct({ asked: Asked }),
	message: Message,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		read: { query: PullCommentsOf, args: ({ props }) => ({ session: props.session }) },
	},
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		Message.match(message, {
			ClickedSend: ({ ids }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SendPullComments.make({ id: $.props.session, comments: ids }).pipe(
								Command.match({
									onSuccess: () => Message.Settled({ reason: null }),
									onFailure: (reason: string) => Message.Settled({ reason }),
								}),
							),
						),
			ClickedListen: ({ bot }) => {
				const listening = $.props.listening
				return isBusy($.model.asked) || listening === null
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditProject.make({
								id: listening.project,
								field: "review_bots",
								was: listening.bots,
								to: [...reviewBotsOf(listening.bots), bot].join(" "),
							}).pipe(settledAs((reason) => Message.Settled({ reason }))),
						)
			},
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.read))
		if (read === undefined || read.comments.length === 0) {
			return h.span.attrs({ hidden: "" })
		}
		const { sends, tells, listening } = h.props
		const now = nowOf(h)
		const nowIso = now === null ? undefined : new Date(now).toISOString()
		const bots = new Set(reviewBotsOf(listening?.bots).map((bot) => bot.toLowerCase()))
		const unsent = read.comments.filter((comment) => comment.state._tag !== "Sent")
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const send = (label: string, ids: ReadonlyArray<string>, name: string) =>
			Button(h, { size: "sm" })
				.attrs({ disabled: busy ? "" : undefined, "aria-label": name })
				.on("click", Message.ClickedSend({ ids }))
				.children(label)
		return h.section
			.attrs({ "aria-label": "Comments on its pull request", ...sx(quietList.root) })
			.children(
				h.div.attrs(sx(styles.top)).children(
					h.h3.attrs(sx(quietList.heading)).children("Comments on its pull request"),
					sends &&
						unsent.length > 1 &&
						send(
							"Send all",
							unsent.map((comment) => comment.id),
							`Send all ${unsent.length} to the agent`,
						),
				),
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
				read.limited &&
					InlineNotice(h, {
						tone: "info",
						text: "Kira sent this session all it may by itself in a day. What comes now waits here for you.",
					}),
				h.props.onMachine &&
					h.p
						.attrs(sx(styles.note))
						.children("This session runs on a machine, so Kira only lists them here."),
				h.ul.attrs(sx(quietList.list)).children(
					read.comments.map((comment) => {
						const listens = bots.has(comment.author.toLowerCase())
						const note = pullCommentState(comment, tells, listens)
						return h.li
							.key(comment.id)
							.attrs({ "data-outside": "", ...sx(styles.item) })
							.children(
								h.div.attrs(sx(styles.head)).children(
									comment.url === null
										? h.span.attrs(sx(styles.who)).children(comment.author)
										: h.a
												.attrs({
													href: comment.url,
													target: "_blank",
													rel: "noopener noreferrer",
													...sx(styles.who),
												})
												.children(comment.author),
									comment.verdict !== null && h.span.children(VERDICT_WORDS[comment.verdict]),
									comment.path !== null &&
										h.span
											.attrs(sx(styles.where))
											.children(
												`${comment.path}${comment.line === null ? "" : `, line ${comment.line}`}`,
											),
									h.span.children(relativeTime(new Date(comment.at).toISOString(), nowIso)),
									OutsideMark(h),
								),
								comment.body !== "" && h.p.attrs(sx(styles.body)).children(comment.body),
								note !== null && h.p.attrs(sx(styles.note)).children(note),
								(sends || listening !== null) &&
									h.div.attrs(sx(styles.head)).children(
										sends &&
											comment.state._tag !== "Sent" &&
											send(
												"Send to the agent",
												[comment.id],
												`Send ${comment.author}'s comment to the agent`,
											),
										tells === "agent" &&
											listening !== null &&
											comment.writer === "bot" &&
											!listens &&
											Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({ disabled: busy ? "" : undefined })
												.on("click", Message.ClickedListen({ bot: comment.author }))
												.children("Listen to this bot"),
									),
							)
					}),
				),
			)
	},
})
