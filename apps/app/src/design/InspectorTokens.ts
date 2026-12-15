import { kindsFor } from "@kira/board/TokenKinds"
import type { Tokened } from "@kira/board/TokenKinds"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { only } from "../ui/uicontext/components/Emit.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import type { Style } from "../ui/uicontext/components/Sx.ts"
import { styles } from "./InspectorStyles.ts"
import { tokenIn } from "./Layers.ts"
import { TokenField } from "./TokenField.ts"
import { tokensFor } from "./TokensFor.ts"

const row = stylex.create({
	over: { position: "relative", minWidth: 0 },
	beside: { display: "flex", alignItems: "center", gap: 4, minWidth: 0 },
})

/** Fields that are choices: their own arrow is where the button would be. */
const BESIDE: ReadonlySet<string> = new Set(["font-weight", "font-family"])

/** Puts a field's tokens beside it, or the token it is in its place; a field no token fits stays. */
export type Tokening<M> = <R = never>(
	field: {
		readonly name: string
		readonly caption: string
		readonly props: ReadonlyArray<string>
		/** how the field takes its room beside others */
		readonly style?: Style
	},
	plain: View.Content<M, R>,
) => View.Content<M, R>

export const tokening =
	<M>(
		h: Html.H<M>,
		options: {
			/** the selected layer, so that a field is made anew for another */
			readonly layer: string
			readonly tokens: ReadonlyArray<Tokened>
			readonly locked: boolean
			/** what the properties are written as now, one value for them all; "" when they differ */
			readonly valueOf: (props: ReadonlyArray<string>) => string
			readonly styled: (props: ReadonlyArray<string>, value: string) => M
		},
	): Tokening<M> =>
	({ name, caption, props, style }, plain) => {
		const [prop = ""] = props
		const beside = BESIDE.has(prop)
		const tokens = tokensFor(kindsFor(prop), options.tokens)
		const named = tokenIn(options.valueOf(props))
		const token = tokens.find((each) => each.name === named)
		return tokens.length === 0 || (options.locked && token === undefined)
			? plain
			: h.div.attrs(sx(beside ? row.beside : row.over, stylex.defaultMarker(), style)).children(
					token === undefined && h.div.key("plain").attrs(sx(styles.grow)).children(plain),
					TokenField(h, {
						key: `${options.layer}:${prop}:tokens`,
						props: {
							name,
							caption,
							token: token?.name ?? null,
							tokens,
							beside,
							locked: options.locked,
						},
						onEmit: only({
							Used: ({ token: used }) => options.styled(props, `var(--${used})`),
							Freed: () => options.styled(props, token?.value ?? ""),
						}),
					}),
				)
	}
