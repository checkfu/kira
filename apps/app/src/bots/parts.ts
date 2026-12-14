import type { Session } from "@kira/board/Sessions"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { HOST_UNREACHED } from "../CodeStart.ts"
import type { Actor } from "../Issue.ts"
import { nameOf } from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { text } from "../text.stylex.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// What the Bots app's screens share: their look, and how they name a session.

/** What the bots' pages say when the agents' host is set up and did not answer: Code's words, and what it stops here. */
export const HOST_UNREACHABLE_BOTS = `${HOST_UNREACHED}, so your bots' chats and tasks will not start until it can. Reload to try again.`

export const part = stylex.create({
	body: { paddingBlock: 16, paddingInline: 16 },
	lede: { margin: 0, marginBlockEnd: 16, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	list: { display: "flex", flexDirection: "column", margin: 0, padding: 0, listStyle: "none" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderRadius: 8,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	rowText: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	label: { fontSize: text.base, fontWeight: 500, color: color.fg },
	hint: { fontSize: text.base, color: color.muted },
	empty: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: text.base,
		color: color.muted,
	},
	head: { display: "flex", alignItems: "center", gap: 12, marginBlockEnd: 16 },
	group: { marginBlockEnd: 20 },
	home: {
		display: "inline-block",
		marginBlockEnd: 6,
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	line: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 32,
		paddingInlineStart: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		fontSize: text.base,
		color: color.muted,
	},
	lineText: { flexGrow: 1, minWidth: 0 },
	undone: { textDecoration: "line-through" },
	unreviewed: {
		width: 7,
		height: 7,
		borderRadius: 999,
		flexShrink: 0,
		backgroundColor: color.accent,
	},
})

/** A read that has not answered yet, or could not. */
export const loading = <M>(h: Html.H<M>, result: AsyncResult.AsyncResult<unknown, unknown>) =>
	AsyncResult.isFailure(result)
		? NotLoaded(h, { key: "bots-failed", props: { what: "this", page: true } })
		: h.p.attrs(sx(part.empty)).children("Loading…")

/**
 * A list's words while its read has not answered, or could not: null once it has, and only then
 * may the list say it is empty. "Nothing yet" beside a list still being read is not so.
 */
export const notRead = <M>(h: Html.H<M>, result: AsyncResult.AsyncResult<unknown, unknown>) =>
	Option.isSome(AsyncResult.value(result))
		? null
		: h.p
				.attrs(sx(part.hint))
				.children(
					AsyncResult.isFailure(result)
						? "This couldn't be read. Reload to try again."
						: "Reading…",
				)

/** A moment, as the page names it: "Dec 11, 9:00 AM". */
export const sinceText = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

/** "Claude for Ada": the bot's app, and the person it acted for. */
export const sessionName = (
	session: Pick<Session, "client" | "for">,
	actors: ReadonlyArray<Actor>,
) => `${session.client ?? "A bot"} for ${nameOf(actors, session.for)}`

/** How many changes, said: "12 changes, 10 still standing". */
export const countsOf = (session: Session) =>
	`${session.changes} ${session.changes === 1 ? "change" : "changes"}, ${session.standing} still standing`

export const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`
