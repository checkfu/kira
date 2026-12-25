import * as stylex from "@stylexjs/stylex"
import { standingIn } from "@kira/board/CodeSessions"
import type { CodeLife } from "@kira/board/CodeSessions"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { codeSessionsOf } from "./Code.ts"
import { shownAs, standingOf } from "./CodeRows.ts"
import { SendCode } from "./CodeSend.ts"
import { TeamCodeSessions } from "./Kira.ts"
import { nowOf, nowSource } from "./Now.ts"
import { codeSessionHref } from "./routes.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The sessions a session started, above its box: each with how it stands, so one that asks its person
// something is seen from here, and one press that stops them all. Each is a session with its own page.

const styles = stylex.create({
	box: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		paddingBlock: space.sm,
		paddingInline: space.md,
		marginBlockEnd: space.sm,
		borderRadius: corner.control,
		backgroundColor: color.panel,
		fontSize: font.sm,
	},
	head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space.sm },
	quiet: { margin: 0, color: color.muted },
	list: { margin: 0, padding: 0, listStyle: "none", maxBlockSize: 160, overflowY: "auto" },
	one: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		minBlockSize: { default: 28, "@media (pointer: coarse)": 44 },
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	stands: { flexShrink: 0, color: color.muted },
})

/** Whether there is a turn to stop: one that asks its person something is in one too. */
const isAtWork = (life: CodeLife): boolean => {
	const standing = standingIn(life)
	return standing === "working" || standing === "waiting"
}

const HelperSessionsMessage = UiSchema.TaggedEnum({
	ClickedStopAll: {},
	Stopped: { reason: Schema.NullOr(Schema.String) },
})

export const CodeHelperSessions = Html.component({
	name: "CodeHelperSessions",
	reads: { now: nowSource },
	props: Schema.Struct({
		/** the session that started them */
		lead: Schema.String,
		/** its person reads it, and may stop them */
		mine: Schema.Boolean,
	}),
	model: Schema.Struct({ asked: Asked }),
	message: HelperSessionsMessage,
	restore: (model) => ({ asked: askedAtRest(model.asked) }),
	queries: {
		sessions: { query: TeamCodeSessions, args: () => ({}) },
	},
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		HelperSessionsMessage.match(message, {
			ClickedStopAll: () => {
				const stops = codeSessionsOf($.queries.sessions).flatMap((each) =>
					each.startedBy === $.props.lead && !each.archived && isAtWork(each.life)
						? [
								SendCode.make({ id: each.id, text: null }).pipe(
									Command.match({
										onSuccess: () => HelperSessionsMessage.Stopped({ reason: null }),
										onFailure: (reason: string) => HelperSessionsMessage.Stopped({ reason }),
									}),
								),
							]
						: [],
				)
				return isBusy($.model.asked) || stops.length === 0
					? $.model
					: $.evolve({ asked: BUSY }).run(...stops)
			},
			// one that could not be stopped is said, however the others went
			Stopped: ({ reason }) =>
				reason === null && failureOf($.model.asked) !== null
					? $.model
					: $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const started = codeSessionsOf(h.queries.sessions)
			.filter((each) => each.startedBy === h.props.lead && !each.archived)
			.toSorted((one, other) => one.createdAt - other.createdAt)
		if (started.length === 0) {
			return h.div.attrs({ hidden: "" })
		}
		const now = nowOf(h)
		const failure = failureOf(model.asked)
		return h.section
			.attrs({ "aria-label": "Sessions it started", ...sx(styles.box) })
			.children(
				h.div
					.attrs(sx(styles.head))
					.children(
						h.p.attrs(sx(styles.quiet)).children("Sessions it started"),
						h.props.mine &&
							started.some((each) => isAtWork(each.life)) &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.disabled(isBusy(model.asked))
								.on("click", HelperSessionsMessage.ClickedStopAll())
								.children("Stop all"),
					),
				h.ul
					.attrs(sx(styles.list))
					.children(
						started.map((each) =>
							h.li
								.key(each.id)
								.children(
									h.a
										.attrs({ href: codeSessionHref(each.id), ...sx(styles.one) })
										.children(
											h.span.attrs(sx(styles.title)).children(each.title || "Session"),
											h.span
												.attrs(sx(styles.stands))
												.children(
													shownAs(standingOf(each, !h.props.mine, undefined, now)).activity ?? "",
												),
										),
								),
						),
					),
				failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
			)
	},
})
