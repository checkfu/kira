import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { AskedSaid, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import type { AskedSaid as AskedSaidType } from "../Asked.ts"
import { call } from "../CodeRun.ts"
import { problemOf } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// Signing in to an app with an account: the person presses, goes to the app's own page, and comes back
// to this page. What they come back to is said in words (connected, refused, or never finished). This
// component holds no token and sees none: the server trades what the app gives back, straight to the
// bot's own vault.

export const SignInStand = Schema.Struct({
	// a standing an older page does not know is read as not finished, never as an error
	standing: Schema.Literals(["none", "waiting", "connected", "refused", "abandoned"]).pipe(
		Schema.catchDecoding(() => Effect.succeedSome("abandoned" as const)),
	),
	words: Schema.String,
})
export type SignInStand = typeof SignInStand.Type

const PATH = (id: string) => `/api/connections/${encodeURIComponent(id)}/sign-in`

/** How a person's newest sign-in at a connection stands. */
export class SignInOf extends Query.Service<SignInOf>()("kira/SignInOf", {
	args: { id: Schema.String },
	success: SignInStand,
	error: Schema.String,
	staleTime: "10 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(PATH(id)), SignInStand),
		),
	)
}

const Begun = Schema.Struct({ url: Schema.String })
const Settled = Schema.Struct({ error: Schema.NullOr(Schema.String) })

/** The app's page is the one place a sign-in is typed: only an https address is gone to. */
const isHttps = (address: string): boolean => {
	try {
		return new URL(address).protocol === "https:"
	} catch {
		return false
	}
}

/** What a press ends with: why it did not go, or none while the browser goes to the app's page. */
type Pressed = { readonly error: string | null }

const went = (url: string): Effect.Effect<Pressed> =>
	isHttps(url)
		? Effect.sync(() => {
				location.assign(url)
				return { error: null }
			})
		: Effect.succeed({ error: "The app gave Kira no page to sign in at." })

/** Begins a sign-in and goes to the app's own page; this page is where they come back to. */
export class BeginSignIn extends AppCommand.Service<BeginSignIn>()("kira/BeginSignIn", {
	args: { id: Schema.String },
	success: Settled,
	invalidates: ({ id }) => [SignInOf.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }: { readonly id: string }) => {
					return http
						.execute(
							HttpClientRequest.post(PATH(id)).pipe(
								HttpClientRequest.bodyJsonUnsafe({ returnTo: location.pathname }),
							),
						)
						.pipe(
							Effect.flatMap((response): Effect.Effect<Pressed, unknown> =>
								response.status < 300
									? Effect.flatMap(response.json, Schema.decodeUnknownEffect(Begun)).pipe(
											Effect.flatMap(({ url }) => went(url)),
										)
									: Effect.map(problemOf(response), (said) => ({
											error: said ?? "That sign-in couldn't be started.",
										})),
							),
							Effect.orElseSucceed((): Pressed => ({
								error: "Couldn't reach the workspace. Try again.",
							})),
						)
				},
		),
	)
}

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: space.sm, marginBlockStart: space.sm },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	note: { margin: 0, fontSize: font.base, color: color.muted, overflowWrap: "anywhere" },
})

/** What the line says before any sign-in: what pressing does. */
export const SIGN_IN_ABOUT =
	"Or sign in with an account: you go to the app's own page, and come back here with it connected. Kira never sees your password."

const SignInMessage = UiSchema.TaggedEnum({
	ClickedSignIn: {},
	Settled: { error: Schema.NullOr(Schema.String) },
	/** the page was put away: the person is at the app's page */
	Left: {},
	/** the page was shown again: the person came back from the app's page, by Back or the browser's cache */
	ShownAgain: {},
})

/** The page is gone to, and has not been put away yet; then it is, and shown again it is back. */
const GOING: AskedSaidType = { _tag: "Said", text: "going" }
const AWAY: AskedSaidType = { _tag: "Said", text: "away" }

/** A connection's account sign-in: how it stands, and a button to start it. */
export const ConnectionSignIn = Html.component({
	name: "ConnectionSignIn",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ asked: AskedSaid }),
	message: SignInMessage,
	restore: false,
	queries: { stand: { query: SignInOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		SignInMessage.match(message, {
			ClickedSignIn: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							BeginSignIn.make({ id: $.props.id }).pipe(
								Command.map(({ error }) => SignInMessage.Settled({ error })),
							),
						),
			// the page is gone to when it starts: back here, it says why it did not
			Settled: ({ error }) => $.evolve({ asked: error === null ? GOING : ended(error) }),
			Left: () => ($.model.asked._tag === "Said" ? $.evolve({ asked: AWAY }) : $.model),
			// back from it with the page as it was left (the browser's cache): it may be tried again
			ShownAgain: () =>
				$.model.asked._tag === "Said" && $.model.asked.text === AWAY.text
					? $.evolve({ asked: IDLE })
					: $.model,
		}),
	subscriptions: ($) => [
		$.model.asked._tag === "Said" &&
			HtmlSubscription.onVisibility((visible: boolean) =>
				visible ? SignInMessage.ShownAgain() : SignInMessage.Left(),
			),
	],
	view: (h, model) => {
		const stand = Option.getOrNull(AsyncResult.value(h.queries.stand))
		// not its person's: nothing is offered
		if (stand === null) {
			return h.div.attrs({ hidden: "" })
		}
		const failed = failureOf(model.asked)
		const busy = isBusy(model.asked) || model.asked._tag === "Said"
		return h.div.attrs(sx(styles.box)).children(
			h.p
				.attrs({ role: "status", ...sx(styles.note) })
				.children(stand.standing === "none" ? SIGN_IN_ABOUT : stand.words),
			h.div.attrs(sx(styles.row)).children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ disabled: busy ? "" : undefined })
					.on("click", SignInMessage.ClickedSignIn())
					.children(
						busy
							? "Going to the app…"
							: stand.standing === "none" || stand.standing === "waiting"
								? "Sign in with an account"
								: "Sign in again",
					),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			),
		)
	},
})
