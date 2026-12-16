import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { AuthScreen } from "../Session.ts"
import type { Arrival, AuthCopy, AuthPathOverrides, MeResult, SignedInMember } from "../Session.ts"
import { sx } from "../Sx.ts"
import { color } from "../tokens.stylex.ts"

// The auth gate: sign-in until someone is signed in, then the app. A view function, so it fits any
// root: the root declares the `Me` query (`queries: { me: { query: Me, args: () => ({}) } }`) and
// passes its result here.
//
//   AuthGate(h, {
//     session: h.queries.me,
//     arrival: arrivalOf({ claim: route.search.code }),
//     signedIn: (me) => Shell(h, { key: me.id, props: { route, me } }),
//   })

export interface AuthGateOptions<C> {
	/** the `Me` query's result */
	readonly session: AsyncResult.AsyncResult<MeResult, unknown>
	/** how the person arrived: plain sign-in, a claim link or an invitation */
	readonly arrival: Arrival
	/** the signed-in app; key its root by `me.id` so a new person starts fresh */
	readonly signedIn: (me: SignedInMember) => C
	readonly copy?: AuthCopy | undefined
	readonly tone?: "accent" | "neutral" | undefined
	/** the sign-in screen's own session routes, over the provided `AuthPaths` */
	readonly paths?: AuthPathOverrides | undefined
}

const styles = stylex.create({ waiting: { height: "100%", backgroundColor: color.app } })

/** Shows the sign-in screen, or what `signedIn` draws for the signed-in member. */
export const AuthGate = <M, C extends View.Input<M, unknown>>(
	h: Html.H<M>,
	options: AuthGateOptions<C>,
) =>
	Option.match(AsyncResult.value(options.session), {
		// the first answer is on its way: an empty frame in the app's color, never a flash of sign-in
		onNone: () => h.div.attrs({ "aria-busy": "true", ...sx(styles.waiting) }),
		onSome: (session) =>
			session.member === null
				? AuthScreen(h, {
						key: options.arrival._tag,
						props: {
							arrival: options.arrival,
							claimed: session.claimed,
							...(options.copy === undefined ? {} : { copy: options.copy }),
							...(options.tone === undefined ? {} : { tone: options.tone }),
							...(options.paths === undefined ? {} : { paths: options.paths }),
						},
					})
				: options.signedIn(session.member),
	})
