import { isAtRest, isLive } from "@kira/board/CodeSessions"
import type { CodeLife } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ArchivedBanner } from "./ArchivedBanner.ts"
import { lookingSource } from "./Looking.ts"
import { CodeGet, EditCode, failureText, GetMe } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// What the page of an archived session says first, with Restore for its owner: the session is
// back at once, and a session on a machine has its machine bring back its folder when it next looks.

const styles = stylex.create({
	bar: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		flexShrink: 0,
		paddingInline: space.xl,
		paddingBlockStart: space.lg,
	},
})

/** What became of the agent of an archived session whose run on the agent service is kept; none otherwise. */
const agentWords = (life: CodeLife): string | undefined =>
	!isLive(life)
		? undefined
		: isAtRest(life)
			? "Its agent is stopped, and its work is kept. Once restored, it goes on when it is told to."
			: "Its agent is being stopped. Its work is kept."

const SessionRestoreMessage = UiSchema.TaggedEnum({
	ClickedRestore: {},
	Restored: { error: Schema.NullOr(Schema.String) },
})

export const SessionRestore = Html.component({
	name: "SessionRestore",
	props: Schema.Struct({ id: Schema.String }),
	reads: { looking: lookingSource },
	model: Schema.Struct({ busy: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	message: SessionRestoreMessage,
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, busy: false }),
	queries: {
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ busy: false, error: null }),
	update: ($, message) =>
		SessionRestoreMessage.match(message, {
			ClickedRestore: () =>
				$.evolve({ busy: true, error: null }).run(
					EditCode.make({ id: $.props.id, field: "archived", was: true, to: false }).pipe(
						Command.match({
							onSuccess: () => SessionRestoreMessage.Restored({ error: null }),
							onFailure: (failure: typeof Failure.Type) =>
								SessionRestoreMessage.Restored({ error: failureText(failure) }),
						}),
					),
				),
			Restored: ({ error }) => $.evolve({ busy: false, error }),
		}),
	view: (h, model) => {
		const session = Option.getOrUndefined(stillOpen(h.queries.detail))?.session
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const note = session === undefined ? undefined : agentWords(session.life)
		return session?.archived === true
			? h.div.attrs(sx(styles.bar)).children(
					ArchivedBanner(h, {
						what: "session",
						...(note === undefined ? {} : { note }),
						...(session.owner === me
							? {
									restore: {
										pressed: SessionRestoreMessage.ClickedRestore(),
										busy: model.busy,
									},
								}
							: {}),
					}),
					model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				)
			: h.span.attrs({ hidden: "" })
	},
})
