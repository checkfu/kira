import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { Command } from "effect/ui"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { text } from "../text.stylex.ts"

// Going from one issue to the next without going back to the list. A list (or board) that opens an
// issue keeps the issues it showed, in the order it showed them; the issue's page reads them and
// offers the one before and the one after. Kept in the tab's session storage, so a reload keeps the
// place and another tab has none.

/** An issue of the list, as far as its address needs it. */
export const WalkStop = Schema.Struct({ number: Schema.Int, title: Schema.String })
export type WalkStop = typeof WalkStop.Type

/**
 * The list an issue was opened from, as it was then. `at` is the one issue it stands at: a page of
 * any other issue (a link followed, an address typed) was not opened from it, and shows no place.
 * `more` is whether the list had issues it had not read yet.
 */
export const IssueWalk = Schema.Union([
	Schema.TaggedStruct("NoWalk", {}),
	Schema.TaggedStruct("Walk", {
		at: Schema.Int,
		issues: Schema.Array(WalkStop),
		more: Schema.Boolean,
	}),
])
export type IssueWalk = typeof IssueWalk.Type
export const noWalk: IssueWalk = { _tag: "NoWalk" }

/** The walk a list starts as it opens `item`: the issues it showed, by the ids it showed them in. */
export const walkFrom = (
	item: string,
	among: ReadonlyArray<string>,
	issues: ReadonlyArray<WalkStop & { readonly id: string }>,
	more: boolean,
): IssueWalk => {
	const byId = new Map(issues.map((issue) => [issue.id, issue]))
	const opened = byId.get(item)
	return opened === undefined
		? noWalk
		: {
				_tag: "Walk",
				at: opened.number,
				issues: among.flatMap((id) => {
					const issue = byId.get(id)
					return issue === undefined ? [] : [{ number: issue.number, title: issue.title }]
				}),
				more,
			}
}

/** Where an issue stands in the list it was opened from. */
export type WalkPlace =
	| { readonly _tag: "OnItsOwn" }
	| {
			readonly _tag: "InAList"
			/** from 1 */
			readonly place: number
			readonly of: number
			readonly more: boolean
			readonly previous: WalkStop | null
			readonly next: WalkStop | null
	  }

export const walkPlace = (walk: IssueWalk, number: number | null): WalkPlace => {
	const index =
		walk._tag === "Walk" && walk.at === number
			? walk.issues.findIndex((issue) => issue.number === number)
			: -1
	return walk._tag === "NoWalk" || index === -1
		? { _tag: "OnItsOwn" }
		: {
				_tag: "InAList",
				place: index + 1,
				of: walk.issues.length,
				more: walk.more,
				previous: walk.issues[index - 1] ?? null,
				next: walk.issues[index + 1] ?? null,
			}
}

const STORED_AT = "kira:issue-walk"
const decodeWalk = Schema.decodeUnknownOption(Schema.fromJsonString(IssueWalk))
const encodeWalk = Schema.encodeSync(Schema.fromJsonString(IssueWalk))

/** The walk this tab is on; none where the browser refuses storage. */
export class ReadWalk extends Command.Service<ReadWalk>()("kira/IssueWalk/Read", {
	args: {},
	success: IssueWalk,
}) {
	static readonly layer = this.toLayer(() =>
		Effect.sync(() => {
			try {
				return Option.getOrElse(decodeWalk(sessionStorage.getItem(STORED_AT)), () => noWalk)
			} catch {
				return noWalk
			}
		}),
	)
}

/** Keeps the walk this tab is on, in place of the one before. */
export class KeepWalk extends Command.Service<KeepWalk>()("kira/IssueWalk/Keep", {
	args: { walk: IssueWalk },
}) {
	static readonly layer = this.toLayer(({ walk }) =>
		Effect.sync(() => {
			try {
				sessionStorage.setItem(STORED_AT, encodeWalk(walk))
			} catch {
				// nothing to keep it in: the issue opens on its own
			}
		}),
	)
}

const styles = stylex.create({
	// set off from the page's actions before it
	steps: {
		display: "flex",
		alignItems: "center",
		gap: 2,
		flexShrink: 0,
		marginInlineStart: 6,
	},
	place: {
		marginInlineEnd: 6,
		fontSize: text.base,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
		color: color.fg,
	},
	of: { color: color.muted },
})

/** An issue's place in its list ("3 / 35"), and the way to the next and the one before. */
export const WalkSteps = <M>(
	h: Html.H<M>,
	at: WalkPlace & { readonly _tag: "InAList" },
	stepped: (by: 1 | -1) => M,
) => {
	const of = `${at.of}${at.more ? "+" : ""}`
	const step = (by: 1 | -1, label: string, key: string, to: WalkStop | null) =>
		Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
			.attrs({
				"aria-label": label,
				"aria-keyshortcuts": key,
				title: `${label} (${key})`,
				disabled: to === null ? "" : undefined,
			})
			.on("click", stepped(by))
			.children(FrameIcon(h, by === 1 ? "arrowDown" : "arrowUp", 15))
	return h.div
		.attrs({ role: "group", "aria-label": "Place in the list", ...sx(styles.steps) })
		.children(
			h.span
				.attrs(sx(styles.place))
				.children(`${at.place}`, h.span.attrs(sx(styles.of)).children(` / ${of}`)),
			step(1, "Next issue", "J", at.next),
			step(-1, "Previous issue", "K", at.previous),
		)
}
