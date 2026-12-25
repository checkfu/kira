import { IssueFilter, IssueGroup, IssueOrder, Status } from "@kira/board/Issues"
import { IssueStop } from "@kira/board/IssuePlace"
import type { PlaceInList } from "@kira/board/IssuePlace"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { AppCommand } from "../AppCommand.ts"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// Going from one issue to the next without going back to the list. A list (or board) that opens an
// issue keeps the issues it showed, in the order it showed them, and what it reads them by; the
// issue's page goes through those at once, and asks the board for the list's whole count and for
// what comes after the last one kept. Kept in the tab's session storage, so a reload keeps the
// place. An issue opened any other way stands in its project's issues, or in all of them.

/** What a list is read by: enough for the board to say where an issue stands in it. */
const WalkList = Schema.Struct({
	filter: IssueFilter,
	order: IssueOrder,
	group: Schema.optional(IssueGroup),
	/** a board's statuses, as its columns stand */
	columns: Schema.optional(Schema.Array(Status)),
})
type WalkList = typeof WalkList.Type

/**
 * The list an issue was opened from, as it was then. `at` is the one issue it stands at: a page of
 * any other issue (a link followed, an address typed) was not opened from it. `more` is whether the
 * list holds issues after those kept.
 */
export const IssueWalk = Schema.Union([
	Schema.TaggedStruct("NoWalk", {}),
	Schema.TaggedStruct("Walk", {
		at: Schema.Int,
		issues: Schema.Array(IssueStop),
		more: Schema.Boolean,
		/** the place in the list of the first one kept: the list's first when left out */
		first: Schema.optional(Schema.Int),
		/** how many the list holds, where that was known */
		of: Schema.optional(Schema.Int),
		/** left out by a walk kept before lists were, and where the board can't read the list */
		list: Schema.optional(WalkList),
	}),
])
export type IssueWalk = typeof IssueWalk.Type
export const noWalk: IssueWalk = { _tag: "NoWalk" }

/** The walk as a page holds it: not read from the tab yet, or read. */
export const PageWalk = Schema.Union([Schema.TaggedStruct("Unread", {}), IssueWalk])
export type PageWalk = typeof PageWalk.Type
export const unreadWalk: PageWalk = { _tag: "Unread" }

/** The walk a list starts as it opens `item`: the issues it showed, by the ids it showed them in. */
export const walkFrom = (
	item: string,
	among: ReadonlyArray<string>,
	issues: ReadonlyArray<IssueStop & { readonly id: string }>,
	read: { readonly more: boolean; readonly of?: number; readonly list?: WalkList },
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
				...read,
			}
}

/** How many issues the statuses a list shows hold, once its counts are read: all of them when it names none. */
export const countIn = (
	counts: AsyncResult.AsyncResult<Readonly<Record<string, number>>, unknown>,
	statuses: ReadonlyArray<string> | undefined,
): { readonly of?: number } =>
	Option.match(stillOpen(counts), {
		onNone: () => ({}),
		onSome: (held) => ({
			of: Object.entries(held).reduce(
				(sum, [status, count]) => (statuses?.includes(status) === false ? sum : sum + count),
				0,
			),
		}),
	})

/**
 * The list an issue's page asks its place in: the one it was opened from, or its project's issues
 * (all of them, in no project) as that list comes. None until the walk is read, and for an issue
 * opened on its own the issue too.
 */
export const listOf = (
	walk: PageWalk,
	number: number | null,
	issue: { readonly project: string | null } | undefined,
): WalkList | undefined =>
	walk._tag === "Unread"
		? undefined
		: walk._tag === "Walk" && walk.at === number
			? walk.list
			: issue === undefined
				? undefined
				: { filter: issue.project === null ? {} : { project: issue.project }, order: "board" }

/** An issue to go to, and the walk that then stands at it. */
interface WalkStep {
	readonly to: IssueStop
	readonly walk: IssueWalk
}

/** Where an issue stands in its list. */
type WalkPlace =
	| { readonly _tag: "OnItsOwn" }
	| {
			readonly _tag: "InAList"
			/** from 1 */
			readonly place: number
			readonly of: number
			/** the list holds more than `of`, and how many is not known */
			readonly more: boolean
			readonly previous: WalkStep | null
			readonly next: WalkStep | null
	  }

/**
 * Where issue `number` stands. The issues kept as its list opened it say its place and its
 * neighbours at once, and go on saying them when an edit moves it in the list or out of it; what
 * the board told (`told`, of `list`) says the whole count, and what is beyond those kept.
 */
export const walkPlace = (
	walk: PageWalk,
	number: number | null,
	list: WalkList | undefined,
	told: PlaceInList | undefined,
): WalkPlace => {
	const kept = walk._tag === "Walk" && walk.at === number ? walk : undefined
	const index = kept?.issues.findIndex((issue) => issue.number === number) ?? -1
	const near = told?.near ?? []
	const here = near.findIndex((issue) => issue.number === number)
	const toldPlace = told?.place ?? null
	const window =
		toldPlace === null || here === -1 || told === undefined || list === undefined
			? undefined
			: { first: toldPlace - here, of: told.of, list }
	/** to one the board told of: the walk goes on through those it told */
	const toTold = (to: IssueStop | undefined): WalkStep | null =>
		to === undefined || window === undefined
			? null
			: {
					to,
					walk: {
						_tag: "Walk",
						at: to.number,
						issues: near,
						more: window.first + near.length - 1 < window.of,
						...window,
					},
				}
	if (kept !== undefined && index !== -1) {
		const first = kept.first ?? 1
		const of = told?.of ?? kept.of
		const toKept = (to: IssueStop | undefined): WalkStep | null =>
			to === undefined
				? null
				: { to, walk: { ...kept, at: to.number, ...(of === undefined ? {} : { of }) } }
		const isNew = (issue: IssueStop) => !kept.issues.some((each) => each.number === issue.number)
		return {
			_tag: "InAList",
			place: first + index,
			// an issue gone from the list since still has its place: never past the count
			of: Math.max(of ?? kept.issues.length, first + index),
			more: of === undefined && kept.more,
			previous:
				toKept(kept.issues[index - 1]) ??
				(first > 1 ? toTold(near.slice(0, Math.max(here, 0)).findLast(isNew)) : null),
			next:
				toKept(kept.issues[index + 1]) ??
				(kept.more ? toTold(near.slice(here + 1).find(isNew)) : null),
		}
	}
	return window === undefined || toldPlace === null
		? { _tag: "OnItsOwn" }
		: {
				_tag: "InAList",
				place: toldPlace,
				of: window.of,
				more: false,
				previous: toTold(near[here - 1]),
				next: toTold(near[here + 1]),
			}
}

const WALK: KeptValue<IssueWalk, IssueWalk> = {
	key: "kira:issue-walk",
	where: "tab",
	as: Schema.fromJsonString(IssueWalk),
	otherwise: noWalk,
}

/** The walk this tab is on, if it is on one. */
export class ReadWalk extends AppCommand.Service<ReadWalk>()("kira/IssueWalk/Read", {
	args: {},
	success: IssueWalk,
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(Kept), (store) => () => store.read(WALK)),
	)
}

/** Keeps the walk this tab is on, in place of the one before. */
export class KeepWalk extends AppCommand.Service<KeepWalk>()("kira/IssueWalk/Keep", {
	args: { walk: IssueWalk },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ walk }) =>
					store.keep(WALK, walk),
		),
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
		fontSize: font.base,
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
	/** the keys that step, as this person has them */
	keys: { readonly next: string; readonly previous: string },
	stepped: (by: 1 | -1) => M,
) => {
	const of = `${at.of}${at.more ? "+" : ""}`
	const step = (by: 1 | -1, label: string, key: string, to: WalkStep | null) =>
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
			step(1, "Next issue", keys.next.toUpperCase(), at.next),
			step(-1, "Previous issue", keys.previous.toUpperCase(), at.previous),
		)
}
