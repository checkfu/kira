import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { AppCommand } from "../AppCommand.ts"
import { failureText, SetPreferences } from "../Kira.ts"
import { arrivingInside, lazyPage } from "../LazyPage.ts"
import { ownKeysQuery } from "../OwnKeysHere.ts"
import { isDark, READY } from "../OwnTheme.ts"
import { ChangeScheme, currentScheme, SchemeChoice } from "../ui/uicontext/components/AppTheme.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { appearanceLabels } from "./locale/en/appearance.ts"
import { failed, header, part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(appearanceLabels)

// with a color picker in it, so it is fetched by who has colors of their own
const OwnColors = lazyPage("SettingsOwnColors", () =>
	import("./OwnColors.ts").then((module) => module.OwnColors),
)

/** What the page has on without a person's own colors, and whether that is dark now. */
const ReadScheme = AppCommand.make("settings/ReadScheme", {}, () =>
	Effect.sync(() => {
		const scheme = currentScheme()
		return {
			scheme,
			dark:
				scheme === "dark" ||
				(scheme === "system" &&
					typeof matchMedia === "function" &&
					matchMedia("(prefers-color-scheme: dark)").matches),
		}
	}),
)

/** The app's own light and dark, or colors of the person's own. */
const ThemeChoice = Schema.Literals([...SchemeChoice.literals, "own"])

const AppearanceMessage = UiSchema.TaggedEnum({
	ReadScheme: { scheme: SchemeChoice, dark: Schema.Boolean },
	PickedTheme: { theme: ThemeChoice },
	Saved: { reason: Schema.NullOr(Schema.String) },
})

/** How kira looks: the system's theme, light or dark on this device, or a person's own colors on all of theirs. */
export const Appearance = Html.component({
	name: "SettingsAppearance",
	reads: { locale: localeSource },
	model: Schema.Struct({
		scheme: SchemeChoice,
		dark: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: AppearanceMessage,
	queries: { preferences: ownKeysQuery },
}).make({
	init: ($) =>
		$.set({ scheme: "system", dark: false, error: null }).run(
			ReadScheme.make({}).pipe(Command.map((read) => AppearanceMessage.ReadScheme(read))),
		),
	update: ($, message) => {
		const own = Option.getOrUndefined(stillOpen($.queries.preferences))?.theme
		const wear = (theme: NonNullable<typeof own>) =>
			SetPreferences.make({ theme }).pipe(
				Command.match({
					onSuccess: () => AppearanceMessage.Saved({ reason: null }),
					onFailure: (failure) => AppearanceMessage.Saved({ reason: failureText(failure) }),
				}),
			)
		return AppearanceMessage.match(message, {
			ReadScheme: ({ scheme, dark }) => $.evolve({ scheme, dark }),
			PickedTheme: ({ theme }) => {
				if (theme === "own") {
					// their colors as they left them; the first time, ready-made ones as light or dark as the page
					const { background, text, accent } =
						own ?? READY.find((each) => isDark(each.background) === $.model.dark) ?? READY[0]
					return $.evolve({ error: null }).run(wear({ on: true, background, text, accent }))
				}
				const picked = $.evolve({ scheme: theme, error: null }).run(
					ChangeScheme.make({ scheme: theme }).pipe(Command.asNoop),
				)
				return own?.on === true ? picked.run(wear({ ...own, on: false })) : picked
			},
			Saved: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const own = Option.getOrUndefined(stillOpen(h.queries.preferences))?.theme
		return h.div.attrs(sx(part.section)).children(
			...header(h, say(h, "settings.appearance.title"), say(h, "settings.appearance.lede")),
			h.div.attrs(sx(part.card)).children(
				h.div.attrs(sx(part.row, part.person)).children(
					h.div
						.attrs(sx(part.rowText, part.personText))
						.children(
							h.span.attrs(sx(part.label)).children(say(h, "settings.appearance.theme")),
							h.span
								.attrs(sx(part.hint, part.hintWrap))
								.children(say(h, "settings.appearance.themeHint")),
						),
					SegmentedControl(h, {
						label: say(h, "settings.appearance.theme"),
						size: "sm",
						// what is on is not known until it is read, so nothing could be put off
						disabled: AsyncResult.isInitial(h.queries.preferences),
						value: own?.on === true ? "own" : model.scheme,
						options: [
							{ value: "system", label: say(h, "settings.appearance.system") },
							{ value: "light", label: say(h, "settings.appearance.light") },
							{ value: "dark", label: say(h, "settings.appearance.dark") },
							{ value: "own", label: say(h, "settings.appearance.own") },
						],
						onChange: (value) =>
							Option.match(Schema.decodeUnknownOption(ThemeChoice)(value), {
								// a value it does not offer leaves the theme as it is
								onNone: () => AppearanceMessage.PickedTheme({ theme: model.scheme }),
								onSome: (theme) => AppearanceMessage.PickedTheme({ theme }),
							}),
					}),
				),
			),
			own?.on === true &&
				OwnColors(h, {
					key: "own-colors",
					props: { background: own.background, text: own.text, accent: own.accent },
					fallback: arrivingInside(h),
				}),
			failed(h, model.error),
		)
	},
})
