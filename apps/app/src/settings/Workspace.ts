import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { issueKey } from "../Issue.ts"
import {
	AutomationsPausedOf,
	GetMe,
	PauseAutomations,
	People,
	prefixShown,
	settledAs,
} from "../Kira.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { failed, header, part, row } from "./parts.ts"

/** The workspace's name, until it is chosen at claim. */
const WORKSPACE_NAME = "Kira"

/** Why the workspace's name and prefix are shown, not offered to change. */
export const FIXED = "Set when this workspace was started; it cannot be changed."

/** What the pause switch says: what pausing does, or who paused and what it stopped. */
const pauseWords = (
	pause:
		| { readonly paused: boolean; readonly by: string | null; readonly stopped: number }
		| undefined,
	me: string | undefined,
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
) => {
	if (pause?.paused !== true || pause.by === null) {
		return "Nothing starts, runs going stop, and queued runs wait. No automation is turned off."
	}
	const by = pause.by
	const who = by === me ? "you" : (people.find((person) => person.email === by)?.name ?? by)
	const stopped =
		pause.stopped === 0
			? ""
			: ` It stopped ${pause.stopped} ${pause.stopped === 1 ? "run" : "runs"}.`
	return `Paused by ${who}. Queued runs wait until it is turned off.${stopped}`
}

const WorkspaceMessage = UiSchema.TaggedEnum({
	ToggledPause: { paused: Schema.Boolean },
	Saved: { reason: Schema.NullOr(Schema.String) },
})

/** The workspace everyone here works in: its name, the prefix of its issues, and the automations switch. */
export const Workspace = Html.component({
	name: "SettingsWorkspace",
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: WorkspaceMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		paused: { query: AutomationsPausedOf, args: () => ({}) },
		directory: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		WorkspaceMessage.match(message, {
			ToggledPause: ({ paused }) =>
				$.evolve({ error: null }).run(
					PauseAutomations.make({ paused }).pipe(
						settledAs((reason) => WorkspaceMessage.Saved({ reason })),
					),
				),
			Saved: ({ reason }) => $.evolve({ error: reason }),
		}),
	view: (h, model) => {
		const prefix = prefixShown(h.queries.me)
		// undefined while it loads
		const pause = Option.getOrUndefined(AsyncResult.value(h.queries.paused))
		const paused = pause?.paused
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const people = Option.getOrUndefined(AsyncResult.value(h.queries.directory)) ?? []
		return h.div.attrs(sx(part.section)).children(
			...header(h, "Workspace", "The workspace everyone here works in."),
			h.div.attrs(sx(part.card)).children(
				// neither can be changed: each is plain text, with why said dimly beside it
				row(
					h,
					"Name",
					h.span.attrs(sx(part.hint, part.hintWrap)).children(FIXED),
					h.div
						.attrs(sx(part.named))
						.children(
							Avatar(h, { id: "workspace", name: WORKSPACE_NAME, app: true }, 20),
							h.span.attrs(sx(part.value)).children(WORKSPACE_NAME),
						),
				),
				row(
					h,
					"Issue prefix",
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children(
							`Before each issue's number, as in ${issueKey(prefix, { number: 12 })}. ${FIXED}`,
						),
					h.span.attrs(sx(part.value)).children(prefix),
				),
				row(
					h,
					"Pause automations",
					h.span.attrs(sx(part.hint, part.hintWrap)).children(pauseWords(pause, me, people)),
					Switch(h, {
						key: "pause-automations",
						checked: paused === true,
						disabled: paused === undefined,
						ariaLabel: "Pause automations",
						onToggle: (to) => WorkspaceMessage.ToggledPause({ paused: to }),
					}),
				),
			),
			failed(h, model.error),
		)
	},
})
