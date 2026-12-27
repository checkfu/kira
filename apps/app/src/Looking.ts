import { hasRole, LOOKS_ONLY } from "@kira/board/People"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { GetMe, People, peopleOf, RefreshAll } from "./Kira.ts"
import * as stylex from "@stylexjs/stylex"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// Whether the reader may only look: a viewer. One provider in the shell reads their role; a screen
// reads it with `reads: { looking: lookingSource }` and `lookingOf(h)`, and leaves out what makes or
// changes something, or says why it takes nothing. The board refuses a viewer whatever a screen
// shows, in the same words.

const styles = stylex.create({
	line: {
		paddingBlock: 8,
		paddingInline: 16,
		borderBottomWidth: 1,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
})

/** They hear nothing: the role is read, never sent. */
const Nothing = UiSchema.TaggedEnum({ None: {} })

const Access = Schema.Literals(["member", "viewer", "unavailable"])
const LookingKey = Component.sharedKey({ name: "Looking", schema: Access })

/** The `reads` entry for whether the reader may only look: `reads: { looking: lookingSource }`. */
export const lookingSource = { provider: LookingKey, optional: true } as const

/** What `lookingOf` asks: a page or a part of one with `reads: { looking: lookingSource }`. */
export interface Looks {
	readonly reads: { readonly looking?: typeof Access.Type | undefined }
}

/** Whether the reader may only look; no outside a provider. */
export const lookingOf = (from: Looks): boolean =>
	from.reads.looking !== undefined && from.reads.looking !== "member"

/** Why a composer takes nothing from a viewer, in its one line: the shell's says the rest. Null for anyone else. */
export const lookingWords = (looking: boolean): string | null =>
	looking ? "Only members can write here." : null

/** What a page that only makes something says to a viewer who opened its address, in place of its form. */
export const membersOnly = <M>(
	h: Html.H<M>,
	/** what it makes, as "make an automation" */
	what: string,
	back: { readonly href: string; readonly label: string },
) =>
	EmptyState(h, {
		placement: "page",
		title: `Only members can ${what}`,
		actions: ButtonLink(h, back.href, { size: "sm" }).children(back.label),
	})

const LookingOwner = Html.component({
	name: "Looking",
	props: Schema.Struct({ looking: Access }),
	model: Schema.Struct({}),
	message: Nothing,
	shares: { key: LookingKey, value: ({ props }) => props.looking, schema: Access },
}).make({ init: () => ({}), update: ($) => $.model, parts: () => null })

/** A failed first read grants no editing controls. A refresh keeps the last known role. */
export const accessOf = (
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
	people: Parameters<typeof peopleOf>[0],
): typeof Access.Type | null => {
	if (AsyncResult.isInitial(me) || AsyncResult.isInitial(people)) {
		return null
	}
	const email = Option.getOrUndefined(stillOpen(me))?.email
	const role = peopleOf(people).find(
		(person) => person.email === email && person.state === "active",
	)?.role
	return role === undefined ? "unavailable" : hasRole(role, "member") ? "member" : "viewer"
}

const LookingRole = Html.component({
	name: "LookingRole",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Nothing,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	parts: (h) => accessOf(h.queries.me, h.queries.people),
})

/** Reads the reader's role, and shares with everything inside it whether they may only look. */
export const LookingProvider = <M, R>(
	h: Html.H<M>,
	options: { readonly key: string; readonly view: () => View.Content<M, R> },
) =>
	LookingRole(h, {
		key: options.key,
		props: {},
		view: (looking) =>
			looking === null
				? h.div.attrs({ role: "status" }).children("Loading workspace…")
				: LookingOwner(h, { key: "looking", props: { looking }, view: () => options.view() }),
	})

const LineMessage = UiSchema.TaggedEnum({ Retry: {} })

export const LookingLine = Html.component({
	name: "LookingLine",
	model: Schema.Struct({}),
	message: LineMessage,
	reads: { looking: lookingSource },
}).make({
	init: () => ({}),
	update: ($) => $.run(RefreshAll.make({}).pipe(Command.asNoop)),
	view: (h) =>
		h.div.children(
			h.reads.looking === "unavailable"
				? InlineNotice(h, {
						tone: "danger",
						text: "Couldn't check your role. Editing is unavailable.",
						action: Button(h, { size: "sm" })
							.on("click", LineMessage.Retry())
							.children("Try again"),
						style: styles.line,
					})
				: lookingOf(h) && InlineNotice(h, { tone: "info", text: LOOKS_ONLY, style: styles.line }),
		),
})
