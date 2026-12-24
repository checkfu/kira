import type { Preferences } from "@kira/board/Preferences"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { ownKeysQuery } from "./OwnKeysHere.ts"
import { cssOf, isDark, themeIn, themeText } from "./OwnTheme.ts"
import type { Picked } from "./OwnTheme.ts"

// Puts a person's own theme on the page, for everything in it. The theme is kept with their other
// preferences, which take a moment to come, so this browser also keeps the last one it wore:
// index.html paints its background before the app has loaded, and the app starts in it.

/** What index.html reads too: light or dark, then the theme as text. */
const KEY = "kira-own-theme"

const keptTheme = (): Picked | null => {
	try {
		return themeIn(localStorage.getItem(KEY) ?? "")
	} catch {
		return null
	}
}

/** Keeps what the page wears for the next start, "" for the app's own colors. */
const KeepTheme = AppCommand.make(
	"kira/KeepTheme",
	{ args: { theme: Schema.String } },
	({ theme }) =>
		Effect.sync(() => {
			try {
				// what index.html painted has done its work
				delete document.documentElement.dataset["own"]
				if (theme === "") {
					localStorage.removeItem(KEY)
				} else {
					localStorage.setItem(KEY, theme)
				}
			} catch {
				// no page, or a browser that keeps no storage: the next start is in the app's own colors
			}
		}),
)

/** The theme these preferences have on, or null for the app's own colors. */
const wornBy = ({ theme }: Preferences): Picked | null => (theme?.on === true ? theme : null)

const keptText = (worn: Picked | null) =>
	worn === null ? "" : `${isDark(worn.background) ? "dark" : "light"} ${themeText(worn)}`

const Owner = Html.component({
	name: "OwnTheme",
	/** what this browser kept, worn until the person's preferences are read */
	model: Schema.Struct({ kept: Schema.String }),
	message: UiSchema.TaggedEnum({ Read: { theme: Schema.String } }),
	queries: { preferences: ownKeysQuery },
}).make({
	init: () => ({ kept: keptText(keptTheme()) }),
	update: ($, { theme }) =>
		$.evolve({ kept: theme }).run(KeepTheme.make({ theme }).pipe(Command.asNoop)),
	subscriptions: ($) => {
		const read = Option.getOrUndefined(AsyncResult.value($.queries.preferences))
		return [
			read !== undefined &&
				Subscription.make("own-theme", keptText(wornBy(read)), (theme: string) =>
					Stream.make({ _tag: "Read" as const, theme }),
				),
		]
	},
	head: ({ model, queries }) => {
		const read = Option.getOrUndefined(AsyncResult.value(queries.preferences))
		const worn = read === undefined ? themeIn(model.kept) : wornBy(read)
		return worn === null ? [] : [HtmlHead.style(cssOf(worn), { key: "own-theme" })]
	},
	parts: () => null,
})

/** Draws in the person's own theme, when they have one on. It draws nothing of its own. */
export const WithOwnTheme = <M, R = never>(
	h: Html.H<M>,
	options: { readonly key: string; readonly view: () => View.Content<M, R> },
) => Owner(h, { key: options.key, view: () => options.view() })
