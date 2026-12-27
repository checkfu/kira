import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Schema } from "effect"
import { READ_BACK } from "../Archiving.ts"
import { failureText, GetMe, People, peopleOf, RenameMe } from "../Kira.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { profileLabels } from "./locale/en/profile.ts"
import { header, part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(profileLabels)

// Sending keeps the current draft separate from the name awaiting confirmation.
const Naming = Schema.Union([
	Schema.TaggedStruct("AsSaved", {}),
	Schema.TaggedStruct("Typing", { words: Schema.String }),
	Schema.TaggedStruct("Sending", {
		sent: Schema.String,
		words: Schema.String,
		submitted: Schema.Boolean,
	}),
	Schema.TaggedStruct("Refused", { words: Schema.String, reason: Schema.String }),
])
type Naming = typeof Naming.Type
const AS_SAVED = { _tag: "AsSaved" } as const satisfies Naming

/** What the field shows: the name as saved, or the words typed over it. */
const shownOf = (naming: Naming, saved: string) =>
	naming._tag === "AsSaved" ? saved : naming.words

const ProfileMessage = UiSchema.TaggedEnum({
	TypedName: { words: Schema.String },
	/** Enter, or leaving the field: `saved` is the name the page shows as the board's. */
	DoneTyping: { saved: Schema.String, enter: Schema.Boolean },
	Renamed: { reason: Schema.NullOr(Schema.String) },
})

/** Who the reader is here: their name, which they may change, and the address they sign in with. */
export const Profile = Html.component({
	name: "SettingsProfile",
	reads: { locale: localeSource },
	model: Schema.Struct({
		// a page kept in the browser's history by an earlier build has none
		naming: Naming.pipe(Schema.withDecodingDefaultKey(Effect.succeed<Naming>(AS_SAVED))),
	}),
	message: ProfileMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		directory: { query: People, args: () => ({}) },
	},
	// Back, forward and a reload start no call again: the field shows the name as saved
	restore: () => ({ naming: AS_SAVED }),
}).make({
	init: () => ({ naming: AS_SAVED }),
	update: ($, message) => {
		const naming = $.model.naming
		const send = (name: string) =>
			$.evolve({ naming: { _tag: "Sending", sent: name, words: name, submitted: false } }).run(
				RenameMe.make({ name }).pipe(
					Command.match({
						onSuccess: () => ProfileMessage.Renamed({ reason: null }),
						onFailure: (failure) => ProfileMessage.Renamed({ reason: failureText(failure) }),
					}),
					Command.afterRefetch(READ_BACK),
				),
			)
		return ProfileMessage.match(message, {
			TypedName: ({ words }) =>
				$.evolve({
					naming:
						naming._tag === "Sending"
							? { ...naming, words, submitted: false }
							: { _tag: "Typing", words },
				}),
			DoneTyping: ({ saved, enter }) => {
				if (naming._tag === "AsSaved" || (naming._tag === "Refused" && !enter)) {
					return $.model
				}
				const name = naming.words.trim()
				if (naming._tag === "Sending") {
					return $.evolve({ naming: { ...naming, words: name || naming.sent, submitted: true } })
				}
				return name === "" || name === saved ? $.evolve({ naming: AS_SAVED }) : send(name)
			},
			Renamed: ({ reason }) => {
				if (naming._tag !== "Sending") {
					return $.model
				}
				const { words, sent, submitted } = naming
				if (words !== sent) {
					return submitted ? send(words) : $.evolve({ naming: { _tag: "Typing", words } })
				}
				return $.evolve({
					naming: reason === null ? AS_SAVED : { _tag: "Refused", words, reason },
				})
			},
		})
	},
	view: (h, model) => {
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const name =
			me === undefined
				? ""
				: (peopleOf(h.queries.directory).find((p) => p.email === me.email)?.name ?? me.name)
		const naming = model.naming
		return h.div.attrs(sx(part.section)).children(
			...header(h, say(h, "settings.profile.title"), say(h, "settings.profile.lede")),
			h.div.attrs(sx(part.card)).children(
				row(
					h,
					say(h, "settings.profile.name"),
					naming._tag === "Refused"
						? h.span
								.attrs({ role: "alert", ...sx(part.hint, part.hintWrap) })
								.children(naming.reason)
						: null,
					me === undefined
						? null
						: h.form
								.attrs(sx(part.named))
								.on("submit", ProfileMessage.DoneTyping({ saved: name, enter: true }), {
									preventDefault: true,
								})
								.children(
									Avatar(h, { id: me.email, name }, 20),
									Input(h, { size: "sm" })
										.attrs({
											"aria-label": say(h, "settings.profile.name"),
											autocomplete: "name",
											maxlength: "100",
										})
										.value(shownOf(naming, name))
										.on("input", ({ value }) => ProfileMessage.TypedName({ words: value }))
										.on("blur", ProfileMessage.DoneTyping({ saved: name, enter: false })),
								),
				),
				row(
					h,
					say(h, "settings.profile.email"),
					null,
					h.span.attrs(sx(part.value)).children(me?.email ?? ""),
				),
			),
		)
	},
})
