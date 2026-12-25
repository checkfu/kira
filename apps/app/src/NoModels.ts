import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppRoute } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	link: { color: color.fg, textDecorationLine: "underline", textUnderlineOffset: 2 },
})

/**
 * What is said where the agent service has no model to run anything on: to an admin, where to add a
 * key; to anyone else, that one is missing and who can add it (`ask`, from `askAnAdmin`).
 */
export const noModels = <M>(h: Html.H<M>, ask: string | null) =>
	ask === null
		? [
				"No models yet. Add a key in ",
				h.a
					.attrs({
						href: AppRoute.SettingsSection.href({ params: { section: "models" } }),
						...sx(styles.link),
					})
					.children("Settings → AI models"),
				".",
			]
		: [`No models yet: a model key has to be added. ${ask}`]
