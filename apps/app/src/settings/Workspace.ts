import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Schema } from "effect"
import type { Pause } from "@kira/board/Automations"
import { READ_BACK } from "../Archiving.ts"
import { issueKey } from "../Issue.ts"
import {
	AutomationsPausedOf,
	failureText,
	GetMe,
	isAdmin,
	PauseAutomations,
	People,
	prefixShown,
	SetPrefix,
	settledAs,
	WorkspacePrefixOf,
} from "../Kira.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { countLabel, labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import type { LabelSource } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { PublicLinks } from "./PublicLinks.ts"
import { HearFromHost } from "./HostHook.ts"
import { generalLabels } from "./locale/en/general.ts"
import { failed, header, part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(generalLabels)

/**
 * Where the prefix field stands.
 *
 * `AsSaved`: it shows the prefix the board holds. `Typing`: it shows what is being typed, not yet
 * sent. `Sending`: those letters are on their way, and the field keeps them until the board has
 * answered and the prefix is read again. `Refused`: the board said no (or the letters are no
 * prefix); they stay in the field and the reason under it.
 */
const Prefixing = Schema.Union([
	Schema.TaggedStruct("AsSaved", {}),
	Schema.TaggedStruct("Typing", { letters: Schema.String }),
	Schema.TaggedStruct("Sending", { letters: Schema.String }),
	Schema.TaggedStruct("Refused", { letters: Schema.String, reason: Schema.String }),
])
type Prefixing = typeof Prefixing.Type
const AS_SAVED = { _tag: "AsSaved" } as const satisfies Prefixing

/** What the field shows: the prefix as saved, or the letters typed over it. */
const lettersOf = (prefixing: Prefixing, saved: string) =>
	prefixing._tag === "AsSaved" ? saved : prefixing.letters

/** Capitals only, as the board takes them: at most five. */
const capitals = (typed: string) =>
	typed
		.toUpperCase()
		.replaceAll(/[^A-Z]/gu, "")
		.slice(0, 5)

/** What the prefix row says: how keys are made, the next one, and that the old ones still work. */
const prefixWords = (
	from: LabelSource,
	prefix: string,
	shown: { readonly next: number; readonly former: ReadonlyArray<string> } | undefined,
	typed: string,
) => {
	const next =
		shown === undefined
			? []
			: [say(from, "settings.general.next", { key: issueKey(typed, { number: shown.next }) })]
	return [
		say(from, "settings.general.before", { key: issueKey(prefix, { number: 12 }) }),
		...next,
		shown === undefined || shown.former.length === 0
			? say(from, "settings.general.renames")
			: say(from, "settings.general.renamesFrom", { prefixes: shown.former.join(", ") }),
	].join(" ")
}

/** What the pause switch says: what pausing does, or who paused and what it stopped. */
const pauseWords = (
	from: LabelSource,
	pause: Pause | undefined,
	me: string | undefined,
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
) => {
	if (pause?._tag !== "Paused" || pause.by === null) {
		return say(from, "settings.general.pauses")
	}
	const by = pause.by
	const name = people.find((person) => person.email === by)?.name ?? by
	return [
		by === me
			? say(from, "settings.general.pausedByYou")
			: say(from, "settings.general.pausedBy", { name }),
		...(pause.stopped === 0
			? []
			: [say(from, "settings.general.stopped", { runs: countLabel(from, pause.stopped, "run") })]),
	].join(" ")
}

const WorkspaceMessage = UiSchema.TaggedEnum({
	ToggledPause: { paused: Schema.Boolean },
	Saved: { reason: Schema.NullOr(Schema.String) },
	TypedPrefix: { letters: Schema.String },
	/** Enter, or leaving the field: `saved` is the prefix the page shows as the board's. */
	DonePrefix: { saved: Schema.String },
	PrefixSettled: { reason: Schema.NullOr(Schema.String) },
})

/** The workspace everyone here works in: the prefix of its issues, and the automations switch. */
export const Workspace = Html.component({
	name: "SettingsWorkspace",
	reads: { locale: localeSource, looking: lookingSource },
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		// a page kept in the browser's history by an earlier build has none
		prefixing: Prefixing.pipe(Schema.withDecodingDefaultKey(Effect.succeed<Prefixing>(AS_SAVED))),
	}),
	message: WorkspaceMessage,
	// Back, forward and a reload start no call again: the field shows the prefix as saved
	restore: (model) => ({ ...model, prefixing: AS_SAVED }),
	queries: {
		me: { query: GetMe, args: () => ({}) },
		prefix: { query: WorkspacePrefixOf, args: () => ({}) },
		paused: { query: AutomationsPausedOf, args: () => ({}) },
		directory: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null, prefixing: AS_SAVED }),
	update: ($, message) =>
		WorkspaceMessage.match(message, {
			ToggledPause: ({ paused }) =>
				$.evolve({ error: null }).run(
					PauseAutomations.make({ paused }).pipe(
						settledAs((reason) => WorkspaceMessage.Saved({ reason })),
					),
				),
			Saved: ({ reason }) => $.evolve({ error: reason }),
			TypedPrefix: ({ letters }) =>
				$.model.prefixing._tag === "Sending"
					? $.model
					: $.evolve({ prefixing: { _tag: "Typing", letters: capitals(letters) } }),
			DonePrefix: ({ saved }) => {
				const prefixing = $.model.prefixing
				if (prefixing._tag !== "Typing") {
					return $.model
				}
				const letters = prefixing.letters
				// nothing to send: an empty field or the same prefix shows the prefix as saved again
				if (letters === "" || letters === saved) {
					return $.evolve({ prefixing: AS_SAVED })
				}
				return $.evolve({ prefixing: { _tag: "Sending", letters } }).run(
					SetPrefix.make({ to: letters, was: saved }).pipe(
						Command.match({
							onSuccess: () => WorkspaceMessage.PrefixSettled({ reason: null }),
							onFailure: (failure) =>
								WorkspaceMessage.PrefixSettled({ reason: failureText(failure) }),
						}),
						Command.afterRefetch(READ_BACK),
					),
				)
			},
			PrefixSettled: ({ reason }) => {
				const prefixing = $.model.prefixing
				if (prefixing._tag !== "Sending") {
					return $.model
				}
				return $.evolve({
					prefixing:
						reason === null ? AS_SAVED : { _tag: "Refused", letters: prefixing.letters, reason },
				})
			},
		}),
	view: (h, model) => {
		const prefix = prefixShown(h.queries.me)
		const prefixing = model.prefixing
		const shown = Option.getOrUndefined(stillOpen(h.queries.prefix))
		// what the next issue will be called, under the letters typed once they are a prefix
		const typed =
			prefixing._tag === "AsSaved" || prefixing.letters === "" ? prefix : prefixing.letters
		// undefined while it loads
		const pause = Option.getOrUndefined(stillOpen(h.queries.paused))
		const paused = pause === undefined ? undefined : pause._tag === "Paused"
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const people = Option.getOrUndefined(stillOpen(h.queries.directory)) ?? []
		const admin = isAdmin(h.queries.me, h.queries.directory)
		return h.div.attrs(sx(part.section)).children(
			...header(h, say(h, "settings.general.title"), say(h, "settings.general.lede")),
			h.div.attrs(sx(part.card)).children(
				// every issue's key changes with it: an admin's to change, and a member's to read
				!admin
					? row(
							h,
							say(h, "settings.general.prefix"),
							h.span
								.attrs(sx(part.hint, part.hintWrap))
								.children(
									say(h, "settings.general.before", { key: issueKey(prefix, { number: 12 }) }),
								),
							h.span.attrs(sx(part.value)).children(prefix),
						)
					: row(
							h,
							say(h, "settings.general.prefix"),
							prefixing._tag === "Refused"
								? h.span
										.attrs({ role: "alert", ...sx(part.hint, part.hintWrap) })
										.children(prefixing.reason)
								: h.span
										.attrs(sx(part.hint, part.hintWrap))
										.children(prefixWords(h, prefix, shown, typed)),
							h.form
								.attrs(sx(part.named))
								.on("submit", WorkspaceMessage.DonePrefix({ saved: prefix }), {
									preventDefault: true,
								})
								.children(
									Input(h, { size: "sm" })
										.attrs({
											"aria-label": say(h, "settings.general.prefix"),
											maxlength: "5",
											autocomplete: "off",
											spellcheck: "false",
										})
										.value(lettersOf(prefixing, prefix))
										.on("input", ({ value }) => WorkspaceMessage.TypedPrefix({ letters: value }))
										.on("blur", WorkspaceMessage.DonePrefix({ saved: prefix })),
								),
						),
				row(
					h,
					say(h, "settings.general.pause"),
					h.span.attrs(sx(part.hint, part.hintWrap)).children(pauseWords(h, pause, me, people)),
					Switch(h, {
						key: "pause-automations",
						checked: paused === true,
						disabled: paused === undefined || lookingOf(h),
						ariaLabel: say(h, "settings.general.pause"),
						onToggle: (to) => WorkspaceMessage.ToggledPause({ paused: to }),
					}),
				),
			),
			failed(h, model.error),
			// how the deployment hears of its agents: an admin's to set, and nothing to anyone else
			admin && h.div.attrs(sx(part.card)).children(HearFromHost(h, { key: "hear-from-host" })),
			PublicLinks(h, { key: "public-links" }),
		)
	},
})
