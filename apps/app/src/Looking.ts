import { hasRole, LOOKS_ONLY } from "@kira/board/People"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { GetMe, People, peopleOf } from "./Kira.ts"
import * as stylex from "@stylexjs/stylex"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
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

const LookingKey = Component.sharedKey({ name: "Looking", schema: Schema.Boolean })

/** The `reads` entry for whether the reader may only look: `reads: { looking: lookingSource }`. */
export const lookingSource = { provider: LookingKey, optional: true } as const

/** What `lookingOf` asks: a page or a part of one with `reads: { looking: lookingSource }`. */
export interface Looks {
	readonly reads: { readonly looking?: boolean | undefined }
}

/** Whether the reader may only look; no outside a provider. */
export const lookingOf = (from: Looks): boolean => from.reads.looking === true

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
	props: Schema.Struct({ looking: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Nothing,
	shares: { key: LookingKey, value: ({ props }) => props.looking, schema: Schema.Boolean },
}).make({ init: () => ({}), update: ($) => $.model, parts: () => null })

/** Whether the person signed in may only look, from the reads that say so; no before both are in. */
export const looksOnly = (
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
	people: Parameters<typeof peopleOf>[0],
): boolean => {
	const email = Option.getOrUndefined(stillOpen(me))?.email
	const role = peopleOf(people).find((person) => person.email === email)?.role
	return role !== undefined && !hasRole(role, "member")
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
	parts: (h) =>
		AsyncResult.isInitial(h.queries.me) || AsyncResult.isInitial(h.queries.people)
			? null
			: looksOnly(h.queries.me, h.queries.people),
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

/** The line a viewer reads above every page; nothing for anyone else. */
export const LookingLine = Html.component({
	name: "LookingLine",
	model: Schema.Struct({}),
	message: Nothing,
	reads: { looking: lookingSource },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			lookingOf(h) && InlineNotice(h, { tone: "info", text: LOOKS_ONLY, style: styles.line }),
		),
})
