import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Context, Effect, Layer, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { buttonStyle, ButtonLabel } from "./Button.ts"
import { ActorKind, Member } from "./domain/Actor.ts"
import { field } from "./FormControls.ts"
import { sx } from "./Sx.ts"
import { formatCount } from "./domain/Format.ts"
import { color, corner, font, space, density, weight, stroke } from "./tokens.stylex.ts"
import { labels, localeSource } from "./Locale.ts"
import { sessionLabels } from "./locale/en/session.ts"

const { t } = labels(sessionLabels)

// The session: who is signed in (`Me`), signing in or making an account from the owner's claim link
// or an invitation (`AuthScreen`), and signing out (`SignOut`). Apps use these as they are, with
// their own words in `copy`. The routes default to these, and `AuthPaths` moves them:
//
//   GET  /api/auth/me           { claimed, member }
//   POST /api/auth/sign-in      { email, password }
//   POST /api/auth/sign-up      { email, name, password, claimCode? | invitation? }
//   POST /api/auth/sign-out
//   POST /api/auth/sign-in-link { email }: emails a one-time sign-in link
//   GET  /api/auth/passkey      the WebAuthn request options { challenge, rpId?, allowCredentials? }
//   POST /api/auth/passkey      the signed assertion
//
// A route that answers 429 may send `Retry-After` (seconds); the screen says when to try again.
//   GET  /api/auth/invitation   ?id&code: { valid, email, role }

/** Where each session route lives. */
export const AuthPathsSchema = /* @__PURE__ */ Schema.Struct({
	me: Schema.String,
	signIn: Schema.String,
	signUp: Schema.String,
	signOut: Schema.String,
	invitation: Schema.String,
	signInLink: Schema.String,
	passkey: Schema.String,
})
export type AuthPathsShape = typeof AuthPathsSchema.Type

/** Some of the session routes, to replace the defaults. `base` moves them all under one path. */
export const AuthPathOverrides = /* @__PURE__ */ Schema.Struct({
	/** the path the others sit under, `/api/auth` by default */
	base: Schema.optional(Schema.String),
	/** who is signed in */
	me: Schema.optional(Schema.String),
	/** email and password in, a session out */
	signIn: Schema.optional(Schema.String),
	/** a new account, from a claim or an invitation */
	signUp: Schema.optional(Schema.String),
	signOut: Schema.optional(Schema.String),
	/** checks an invitation's id and code */
	invitation: Schema.optional(Schema.String),
	/** emails a link that signs in */
	signInLink: Schema.optional(Schema.String),
	/** a passkey's challenge and its signed answer */
	passkey: Schema.optional(Schema.String),
})
export type AuthPathOverrides = typeof AuthPathOverrides.Type

/** The session routes under one base path: `authPathsUnder("/auth")` gives `/auth/me`, `/auth/sign-in`… */
export const authPathsUnder = (base: string): AuthPathsShape => {
	const root = base.replace(/\/+$/u, "")
	return {
		me: `${root}/me`,
		signIn: `${root}/sign-in`,
		signUp: `${root}/sign-up`,
		signOut: `${root}/sign-out`,
		invitation: `${root}/invitation`,
		signInLink: `${root}/sign-in-link`,
		passkey: `${root}/passkey`,
	}
}

/** The routes every app starts with. */
export const defaultAuthPaths: AuthPathsShape = authPathsUnder("/api/auth")

/**
 * The full set of routes, from a base path or from overrides on top of `from`. A named route wins
 * over `base`, and a route nobody names keeps the one in `from`.
 */
export const resolveAuthPaths = (
	paths: string | AuthPathOverrides | undefined,
	from: AuthPathsShape = defaultAuthPaths,
): AuthPathsShape => {
	if (paths === undefined) {
		return from
	}
	if (typeof paths === "string") {
		return authPathsUnder(paths)
	}
	const start = paths.base === undefined ? from : authPathsUnder(paths.base)
	return {
		me: paths.me ?? start.me,
		signIn: paths.signIn ?? start.signIn,
		signUp: paths.signUp ?? start.signUp,
		signOut: paths.signOut ?? start.signOut,
		invitation: paths.invitation ?? start.invitation,
		signInLink: paths.signInLink ?? start.signInLink,
		passkey: paths.passkey ?? start.passkey,
	}
}

/**
 * The session routes the queries and commands call: `/api/auth/*` unless a component above provides
 * `authPathsLayer(...)`. The app bootstrap provides it from its `auth.paths` option.
 */
export const AuthPaths: Context.Reference<AuthPathsShape> = Context.Reference<AuthPathsShape>(
	"uicontext/session/AuthPaths",
	{ defaultValue: () => defaultAuthPaths },
)

/** Moves the session routes for every component below: a base path, or single routes. */
export const authPathsLayer = (paths: string | AuthPathOverrides): Layer.Layer<never> =>
	Layer.succeed(AuthPaths, resolveAuthPaths(paths))

/** Refreshed whenever the session changes: sign-in, sign-up, sign-out. */
export const SessionTag = Query.Tag("session")

/**
 * The signed-in Member, as /api/auth/me sends it. The route sends no `kind`: whoever signs in is a
 * person, so it decodes to "person" and the result is an Actor like any other.
 */
export const SignedInMember = /* @__PURE__ */ Schema.Struct({
	...Member.fields,
	kind: ActorKind.pipe(Schema.withDecodingDefaultKey(Effect.succeed("person" as const))),
	email: Schema.String,
})
export type SignedInMember = typeof SignedInMember.Type

export const MeResult = /* @__PURE__ */ Schema.Struct({
	claimed: Schema.Boolean,
	member: Schema.NullOr(SignedInMember),
})
export type MeResult = typeof MeResult.Type

/** Who is signed in (from the session cookie), and whether the deployment has an owner yet. */
export class Me extends Query.Service<Me>()("session/Me", {
	success: MeResult,
	tags: [SessionTag],
	staleTime: "5 minutes",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const paths = yield* AuthPaths
			return () =>
				http.get(paths.me).pipe(
					Effect.flatMap(HttpClientResponse.schemaBodyJson(MeResult)),
					Effect.orElseSucceed(() => ({ claimed: true, member: null })),
				)
		}),
	)
}

/** Ends this browser's session. The session refreshes and the app shows sign-in. */
export class SignOut extends Command.Service<SignOut>()("session/SignOut", {
	invalidates: () => [SessionTag],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const paths = yield* AuthPaths
			return () =>
				http
					.execute(HttpClientRequest.post(paths.signOut))
					.pipe(Effect.ignore, Effect.as(Component.noop))
		}),
	)
}

/** How someone arrived: plain sign-in, the owner's claim link, or an invitation link. */
export const Arrival = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("SignIn", {}),
	Schema.TaggedStruct("Claim", { code: Schema.Redacted(Schema.String) }),
	Schema.TaggedStruct("Join", { id: Schema.String, code: Schema.Redacted(Schema.String) }),
])
export type Arrival = typeof Arrival.Type

type RouteCode = string | Redacted.Redacted<string>

const protectCode = (code: RouteCode) => (typeof code === "string" ? Redacted.make(code) : code)

/** The arrival a route's claim or invitation link stands for. Accepts raw or already protected route codes. */
export const arrivalOf = (link: {
	readonly claim?: RouteCode | undefined
	readonly join?: { readonly id: string; readonly code: RouteCode | undefined } | undefined
}): Arrival =>
	link.claim !== undefined
		? { _tag: "Claim", code: protectCode(link.claim) }
		: link.join !== undefined && link.join.code !== undefined
			? { _tag: "Join", id: link.join.id, code: protectCode(link.join.code) }
			: { _tag: "SignIn" }

export const InvitationPreview = /* @__PURE__ */ Schema.Union([
	Schema.Struct({
		valid: Schema.Literal(true),
		email: Schema.NullOr(Schema.String),
		role: Schema.String,
	}),
	Schema.Struct({ valid: Schema.Literal(false) }),
])
export type InvitationPreview = typeof InvitationPreview.Type

/** What an invitation link offers: the email it was sent to (if any) and the role. */
export class Invitation extends Query.Service<Invitation>()("session/Invitation", {
	/** `path`: the screen's own invitation route, over the provided `AuthPaths` */
	args: {
		id: Schema.String,
		code: Schema.Redacted(Schema.String),
		path: Schema.optional(Schema.String),
	},
	success: InvitationPreview,
	staleTime: "5 minutes",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const paths = yield* AuthPaths
			return ({ id, code, path }) =>
				id === ""
					? Effect.succeed({ valid: false as const })
					: http
							.get(
								`${path ?? paths.invitation}?id=${encodeURIComponent(id)}&code=${encodeURIComponent(Redacted.value(code))}`,
							)
							.pipe(
								Effect.flatMap(HttpClientResponse.schemaBodyJson(InvitationPreview)),
								// can't tell: let them try, and the sign-up says what's wrong
								Effect.orElseSucceed(() => ({ valid: true as const, email: null, role: "" })),
							)
		}),
	)
}

/** How a person may sign in: a password, a one-time link by email, or a passkey on their device. */
export const SignInMethod = /* @__PURE__ */ Schema.Literals(["password", "link", "passkey"])
export type SignInMethod = typeof SignInMethod.Type

export const AuthMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	UpdatedEmail: { email: Schema.String },
	ChangedName: { name: Schema.String },
	ChangedPassword: { password: Schema.Redacted(Schema.String) },
	ToggledShowPassword: {},
	ClickedUseLink: {},
	ClickedUsePassword: {},
	ClickedPasskey: {},
	ClickedChangeEmail: {},
	ClickedSendAgain: {},
	SubmittedForm: {},
	SucceededAuth: {},
	SucceededSendLink: { email: Schema.String },
	FailedAuth: { reason: Schema.String },
})

const ErrorBody = /* @__PURE__ */ Schema.Struct({ error: Schema.String })

/** "Too many attempts. Try again in 5 minutes." from a 429's `Retry-After`, in seconds. */
export const rateLimitReason = (retryAfter: string | undefined) => {
	const seconds = Number(retryAfter)
	if (!Number.isFinite(seconds) || seconds <= 0) {
		return "Too many attempts. Wait a few minutes, then try again."
	}
	const minutes = Math.ceil(seconds / 60)
	return seconds < 60
		? `Too many attempts. Try again in ${formatCount(Math.ceil(seconds), "second")}.`
		: `Too many attempts. Try again in ${formatCount(minutes, "minute")}.`
}

const post = (
	path: string,
	body: unknown,
	ok: typeof AuthMessage.Type = AuthMessage.SucceededAuth(),
) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		const response = yield* http.execute(
			HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
		)
		if (response.status < 300) {
			return ok
		}
		if (response.status === 429) {
			return AuthMessage.FailedAuth({ reason: rateLimitReason(response.headers["retry-after"]) })
		}
		const error = yield* HttpClientResponse.schemaBodyJson(ErrorBody)(response).pipe(
			Effect.map((e) => e.error),
			Effect.orElseSucceed(() => "Something went wrong. Try again."),
		)
		return AuthMessage.FailedAuth({ reason: error })
	}).pipe(
		Effect.orElseSucceed(() =>
			AuthMessage.FailedAuth({ reason: "Can't reach the server. Check your connection." }),
		),
	)

/** Sign in, or make an account with a claim or invitation link. A success refreshes the session. */
export class Authenticate extends Command.Service<Authenticate>()("session/Authenticate", {
	args: {
		arrival: Arrival,
		email: Schema.String,
		name: Schema.String,
		password: Schema.Redacted(Schema.String),
		/** the screen's own routes, over the provided `AuthPaths` */
		paths: Schema.optional(AuthPathOverrides),
	},
	success: AuthMessage,
	invalidates: () => [SessionTag],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const provided = yield* AuthPaths
			return ({ arrival, email, name, password, paths: overrides }) => {
				const paths = resolveAuthPaths(overrides, provided)
				const secret = Redacted.value(password)
				const call =
					arrival._tag === "SignIn"
						? post(paths.signIn, { email, password: secret })
						: arrival._tag === "Claim"
							? post(paths.signUp, {
									email,
									name,
									password: secret,
									claimCode: Redacted.value(arrival.code),
								})
							: post(paths.signUp, {
									email,
									name,
									password: secret,
									invitation: { id: arrival.id, code: Redacted.value(arrival.code) },
								})
				return call.pipe(Effect.provideService(HttpClient.HttpClient, http))
			}
		}),
	)
}

/** Emails a one-time sign-in link. The answer is the same whether or not the email has an account. */
export class SendSignInLink extends Command.Service<SendSignInLink>()("session/SendSignInLink", {
	args: { email: Schema.String, paths: Schema.optional(AuthPathOverrides) },
	success: AuthMessage,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const provided = yield* AuthPaths
			return ({ email, paths }) =>
				post(
					resolveAuthPaths(paths, provided).signInLink,
					{ email },
					AuthMessage.SucceededSendLink({ email }),
				).pipe(Effect.provideService(HttpClient.HttpClient, http))
		}),
	)
}

const isPasskey = (credential: Credential | null): credential is PublicKeyCredential =>
	credential?.type === "public-key"
const isAssertion = (response: AuthenticatorResponse): response is AuthenticatorAssertionResponse =>
	"signature" in response

const PasskeyOptions = /* @__PURE__ */ Schema.Struct({
	challenge: Schema.String,
	rpId: Schema.optional(Schema.String),
	timeout: Schema.optional(Schema.Finite),
	allowCredentials: Schema.optional(
		Schema.Array(Schema.Struct({ id: Schema.String, type: Schema.Literal("public-key") })),
	),
})
const fromBase64Url = (text: string) =>
	Uint8Array.from(
		atob(
			text
				.replaceAll("-", "+")
				.replaceAll("_", "/")
				.padEnd(Math.ceil(text.length / 4) * 4, "="),
		),
		(c) => c.charCodeAt(0),
	)
const toBase64Url = (buffer: ArrayBuffer) =>
	btoa(String.fromCharCode(...new Uint8Array(buffer)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/u, "")

/** Signs in with a passkey: asks the server for a challenge, the device signs it, the server checks it. */
export class SignInWithPasskey extends Command.Service<SignInWithPasskey>()(
	"session/SignInWithPasskey",
	{
		args: { paths: Schema.optional(AuthPathOverrides) },
		success: AuthMessage,
		invalidates: () => [SessionTag],
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const provided = yield* AuthPaths
			return ({ paths }) => {
				const path = resolveAuthPaths(paths, provided).passkey
				return Effect.gen(function* () {
					if (
						typeof navigator === "undefined" ||
						navigator.credentials === undefined ||
						typeof PublicKeyCredential === "undefined"
					) {
						return AuthMessage.FailedAuth({
							reason: "This browser can't use passkeys. Sign in another way.",
						})
					}
					const offered = yield* http.get(path)
					if (offered.status === 429) {
						return AuthMessage.FailedAuth({
							reason: rateLimitReason(offered.headers["retry-after"]),
						})
					}
					if (offered.status >= 300) {
						return AuthMessage.FailedAuth({
							reason: "Passkeys aren’t set up for this account. Sign in with your email.",
						})
					}
					const options = yield* HttpClientResponse.schemaBodyJson(PasskeyOptions)(offered)
					const credential = yield* Effect.tryPromise({
						try: () =>
							navigator.credentials.get({
								publicKey: {
									challenge: fromBase64Url(options.challenge),
									...(options.rpId === undefined ? {} : { rpId: options.rpId }),
									...(options.timeout === undefined ? {} : { timeout: options.timeout }),
									userVerification: "preferred",
									allowCredentials: (options.allowCredentials ?? []).map((c) => ({
										type: c.type,
										id: fromBase64Url(c.id),
									})),
								},
							}),
						catch: () => "cancelled" as const,
					})
					if (!isPasskey(credential)) {
						return AuthMessage.FailedAuth({ reason: "No passkey was chosen." })
					}
					const response = credential.response
					if (!isAssertion(response)) {
						return AuthMessage.FailedAuth({ reason: "No passkey was chosen." })
					}
					return yield* post(path, {
						id: credential.id,
						clientDataJSON: toBase64Url(response.clientDataJSON),
						authenticatorData: toBase64Url(response.authenticatorData),
						signature: toBase64Url(response.signature),
						userHandle: response.userHandle === null ? null : toBase64Url(response.userHandle),
					})
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(
							AuthMessage.FailedAuth({
								reason:
									error === "cancelled"
										? "Passkey sign-in was cancelled or timed out. Try again, or use your email."
										: "Can't reach the server. Check your connection.",
							}),
						),
					),
					Effect.provideService(HttpClient.HttpClient, http),
				)
			}
		}),
	)
}

/** A heading and the line under it. */
const Words = /* @__PURE__ */ Schema.Struct({
	title: Schema.optional(Schema.String),
	lede: Schema.optional(Schema.String),
})

/** The screen's words per arrival; each falls back to the neutral default. */
export const AuthCopy = /* @__PURE__ */ Schema.Struct({
	/** the owner's first visit, from the claim link */
	claim: Schema.optional(Words),
	/** someone arriving from an invitation */
	join: Schema.optional(Words),
	signIn: Schema.optional(
		Schema.Struct({
			title: Schema.optional(Schema.String),
			lede: Schema.optional(Schema.String),
			/** said when nobody has claimed the deployment yet */
			unclaimed: Schema.optional(Schema.String),
		}),
	),
	/** the email field's example address */
	emailPlaceholder: Schema.optional(Schema.String),
})
export type AuthCopy = typeof AuthCopy.Type

export const AuthScreenProps = /* @__PURE__ */ Schema.Struct({
	arrival: Arrival,
	claimed: Schema.Boolean,
	copy: Schema.optional(AuthCopy),
	/** the submit button: the accent (default), or solid neutral for apps that keep color for status */
	tone: Schema.optional(Schema.Literals(["accent", "neutral"])),
	/** this screen's session routes, over the ones a component above provides with `authPathsLayer` */
	paths: Schema.optional(AuthPathOverrides),
	/** how people may sign in, the first shown first; a password only by default */
	methods: Schema.optional(Schema.Array(SignInMethod)),
})
export type AuthScreenProps = typeof AuthScreenProps.Type

/** The words the screen shows for an arrival, from `copy` or the defaults. */
export const authWords = (props: AuthScreenProps) => {
	const copy = props.copy ?? {}
	switch (props.arrival._tag) {
		case "Claim":
			return {
				title: copy.claim?.title ?? "Claim this workspace",
				lede:
					copy.claim?.lede ??
					"You're setting up this workspace. The account you make now is its owner.",
			}
		case "Join":
			return {
				title: copy.join?.title ?? "Join this workspace",
				lede: copy.join?.lede ?? "You've been invited. Make your account to get in.",
			}
		case "SignIn":
			return {
				title: copy.signIn?.title ?? "Log in",
				lede: props.claimed
					? (copy.signIn?.lede ?? "Sign in to continue.")
					: (copy.signIn?.unclaimed ??
						"This workspace has no owner yet. Whoever deployed it has a claim link."),
			}
	}
}

const styles = stylex.create({
	screen: {
		display: "flex",
		height: "100%",
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: color.app,
	},
	form: {
		display: "flex",
		width: 320,
		maxWidth: "calc(100% - 32px)",
		flexDirection: "column",
		gap: space.xl,
	},
	intro: { display: "flex", flexDirection: "column", gap: space.xs },
	title: {
		margin: 0,
		fontSize: font.xl,
		fontWeight: weight.semibold,
		color: color.fg,
		letterSpacing: "-0.01em",
	},
	lede: { margin: 0, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	full: { width: "100%" },
	passwordRow: { position: "relative", display: "flex" },
	passwordInput: { flexGrow: 1, paddingInlineEnd: 64 },
	show: {
		position: "absolute",
		insetInlineEnd: space.xs,
		// a finger gets the field's whole height
		insetBlock: { default: space.xxs, "@media (pointer: coarse)": 0 },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	or: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		fontSize: font.sm,
		color: color.faint,
		"::before": { content: '""', flexGrow: 1, height: 1, backgroundColor: color.line },
		"::after": { content: '""', flexGrow: 1, height: 1, backgroundColor: color.line },
	},
	alt: { display: "flex", flexDirection: "column", gap: space.sm },
	sent: { display: "flex", flexDirection: "column", gap: space.md },
	link: {
		alignSelf: "flex-start",
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		textDecoration: "underline",
		textUnderlineOffset: 2,
		cursor: "pointer",
		minHeight: { default: null, "@media (pointer: coarse)": density.control },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
})

const noInvitation = { id: "", code: Redacted.make("") }

/** The invitation route a screen's own paths name, if they name one (directly or by `base`). */
const invitationPath = (paths: AuthPathOverrides | undefined) =>
	paths?.invitation ??
	(paths?.base === undefined ? undefined : authPathsUnder(paths.base).invitation)

/**
 * Sign-in: sign in, or make an account from the owner's claim link or an invitation. One form with
 * real inputs (autocomplete, constraint validation). The password is a plain string in the Model so
 * the screen hydrates, cleared by `restore` so it never reaches history; it is Redacted in messages
 * and Command args, so the message log never shows it. An
 * invitation link is read first: an expired one says so, and one sent to an email fills it in.
 * Agents get no contract here: they never type credentials.
 */
export const AuthScreenNoDeps = /* @__PURE__ */ Html.component({
	name: "AuthScreen",
	props: AuthScreenProps,
	model: Schema.Struct({
		email: Schema.NullOr(Schema.String),
		name: Schema.String,
		password: Schema.String,
		error: Schema.NullOr(Schema.String),
		showPassword: Schema.Boolean,
		/** signing in by password or by an emailed link */
		mode: Schema.Literals(["password", "link"]),
		/** where the sign-in link went */
		sent: Schema.NullOr(Schema.String),
	}),
	message: AuthMessage,
	reads: { locale: localeSource },
	restore: (model) => ({ ...model, password: "", showPassword: false }),
	queries: {
		invitation: {
			query: Invitation,
			args: ({ props }) => {
				if (props.arrival._tag !== "Join") {
					return noInvitation
				}
				const path = invitationPath(props.paths)
				const { id, code } = props.arrival
				return path === undefined ? { id, code } : { id, code, path }
			},
		},
	},
}).make({
	// email is null until the person types, so an invitation's email can fill it in
	init: ($) => ({
		email: null,
		name: "",
		password: "",
		error: null,
		showPassword: false,
		sent: null,
		mode:
			($.props.methods ?? ["password"]).find((m) => m !== "passkey") === "link"
				? "link"
				: "password",
	}),
	update: {
		UpdatedEmail: ($, { email }) => $.evolve({ email, error: null }),
		ChangedName: ($, { name }) => $.evolve({ name, error: null }),
		ChangedPassword: ($, { password }) =>
			$.evolve({ password: Redacted.value(password), error: null }),
		ToggledShowPassword: ($) => $.evolve({ showPassword: (s) => !s }),
		ClickedUseLink: ($) => $.evolve({ mode: "link", error: null }),
		ClickedUsePassword: ($) => $.evolve({ mode: "password", error: null }),
		ClickedChangeEmail: ($) => $.evolve({ sent: null, error: null }),
		ClickedSendAgain: ($) =>
			$.model.sent === null
				? $.model
				: $.run(
						SendSignInLink.make({
							email: $.model.sent,
							...($.props.paths === undefined ? {} : { paths: $.props.paths }),
						}),
					),
		ClickedPasskey: ($) =>
			$.evolve({ error: null }).run(
				SignInWithPasskey.make($.props.paths === undefined ? {} : { paths: $.props.paths }),
			),
		SucceededSendLink: ($, { email }) => $.evolve({ sent: email, error: null }),
		SubmittedForm: ($) =>
			$.props.arrival._tag === "SignIn" && $.model.mode === "link"
				? $.run(
						SendSignInLink.make({
							email: $.model.email ?? "",
							...($.props.paths === undefined ? {} : { paths: $.props.paths }),
						}),
					)
				: $.run(
						Authenticate.make({
							arrival: $.props.arrival,
							email: $.model.email ?? invitedEmail($.queries.invitation) ?? "",
							name: $.model.name,
							password: Redacted.make($.model.password),
							...($.props.paths === undefined ? {} : { paths: $.props.paths }),
						}),
					),
		SucceededAuth: ($) => $.evolve({ error: null }),
		FailedAuth: ($, { reason }) => $.evolve({ error: reason }),
	},
	view: (h, model) => {
		const props = h.props
		const signingUp = props.arrival._tag !== "SignIn"
		const { title, lede } = authWords(props)
		const preview =
			props.arrival._tag === "Join"
				? Option.getOrNull(AsyncResult.value(h.queries.invitation))
				: null
		const expired = preview !== null && !preview.valid
		const email = model.email ?? invitedEmail(h.queries.invitation) ?? ""
		const busy =
			h.isRunning(Authenticate) || h.isRunning(SendSignInLink) || h.isRunning(SignInWithPasskey)
		const methods = props.methods ?? ["password"]
		const byLink = !signingUp && model.mode === "link"
		const other = !signingUp && methods.includes("password") && methods.includes("link")
		if (!signingUp && model.sent !== null) {
			return h.main.attrs(sx(styles.screen)).children(
				h.div
					.attrs({
						role: "region",
						"aria-label": t(h, "session.checkYourEmail"),
						...sx(styles.form),
					})
					.children(
						h.div
							.attrs(sx(styles.intro))
							.children(
								h.h1.attrs(sx(styles.title)).children(t(h, "session.checkYourEmail")),
								h.p
									.attrs({ role: "status", ...sx(styles.lede) })
									.children(t(h, "session.ifSentHasAn", { sent: model.sent })),
							),
						model.error !== null &&
							h.p.attrs({ role: "alert", ...sx(field.error) }).children(model.error),
						h.div.attrs(sx(styles.sent)).children(
							h.button
								.attrs({
									type: "button",
									...sx(...buttonStyle({ emphasis: "outline", style: styles.full })),
								})
								.disabled(busy)
								.on("click", AuthMessage.ClickedSendAgain())
								.children(
									ButtonLabel(h, busy, t(h, "session.sendTheLinkAgain"), t(h, "session.sending")),
								),
							h.button
								.attrs({ type: "button", ...sx(styles.link) })
								.on("click", AuthMessage.ClickedChangeEmail())
								.children(t(h, "session.useADifferentEmail")),
						),
					),
			)
		}
		return h.main.attrs(sx(styles.screen)).children(
			h.form
				.attrs({ "aria-label": title, ...sx(styles.form) })
				.on("submit", AuthMessage.SubmittedForm())
				.children(
					h.div
						.attrs(sx(styles.intro))
						.children(
							h.h1.attrs(sx(styles.title)).children(title),
							h.p
								.attrs(sx(styles.lede))
								.children(expired ? t(h, "session.thisInvitationLinkHas") : lede),
						),
					signingUp &&
						h.label.attrs(sx(field.label)).children(
							t(h, "session.name"),
							h.input
								.attrs({ name: "name", autocomplete: "name", required: "", ...sx(field.input) })
								.value(model.name)
								.on("input", ({ value }) => AuthMessage.ChangedName({ name: value })),
						),
					h.label.attrs(sx(field.label)).children(
						t(h, "session.email"),
						h.input
							.attrs({
								type: "email",
								name: "email",
								autocomplete: "email",
								placeholder: props.copy?.emailPlaceholder ?? t(h, "session.youCompanyCom"),
								required: "",
								...sx(field.input),
							})
							.value(email)
							.on("input", ({ value }) => AuthMessage.UpdatedEmail({ email: value })),
					),
					!byLink &&
						// the show button sits outside the label, so the field is named "Password" alone
						h.div.attrs(sx(field.label)).children(
							h.label
								.attrs({ for: `auth-password-${props.arrival._tag}` })
								.children(t(h, "session.password")),
							h.span.attrs(sx(styles.passwordRow)).children(
								h.input
									.attrs({
										id: `auth-password-${props.arrival._tag}`,
										type: model.showPassword ? "text" : "password",
										name: "password",
										autocomplete: signingUp ? "new-password" : "current-password",
										required: "",
										minlength: "8",
										...sx(field.input, styles.passwordInput),
									})
									.value(model.password)
									.on("input", ({ value }) =>
										AuthMessage.ChangedPassword({ password: Redacted.make(value) }),
									),
								h.button
									.attrs({
										type: "button",
										"aria-controls": `auth-password-${props.arrival._tag}`,
										...sx(styles.show),
									})
									.on("click", AuthMessage.ToggledShowPassword())
									.children(model.showPassword ? t(h, "session.hide") : t(h, "session.show")),
							),
						),
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(field.error) }).children(model.error),
					h.button
						.attrs({
							type: "submit",
							...sx(
								...buttonStyle({
									tone: props.tone === "neutral" ? "neutral" : "primary",
									emphasis: "solid",
									style: styles.full,
								}),
							),
						})
						.disabled(busy || expired)
						.children(
							busy
								? byLink
									? t(h, "session.sending")
									: t(h, "session.signingIn")
								: signingUp
									? t(h, "session.createAccount")
									: byLink
										? t(h, "session.emailMeASign")
										: t(h, "session.continue"),
						),
					!signingUp &&
						(other || methods.includes("passkey")) &&
						h.div.attrs(sx(styles.alt)).children(
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.or) })
								.children(t(h, "session.or")),
							methods.includes("passkey") &&
								h.button
									.attrs({
										type: "button",
										...sx(...buttonStyle({ emphasis: "outline", style: styles.full })),
									})
									.disabled(busy)
									.on("click", AuthMessage.ClickedPasskey())
									.children(t(h, "session.signInWithA")),
							other &&
								h.button
									.attrs({
										type: "button",
										...sx(...buttonStyle({ emphasis: "outline", style: styles.full })),
									})
									.on(
										"click",
										byLink ? AuthMessage.ClickedUsePassword() : AuthMessage.ClickedUseLink(),
									)
									.children(
										byLink ? t(h, "session.useAPasswordInstead") : t(h, "session.emailMeASign2"),
									),
						),
				),
		)
	},
})

const invitedEmail = (result: AsyncResult.AsyncResult<InvitationPreview, unknown>) => {
	const preview = Option.getOrNull(AsyncResult.value(result))
	return preview !== null && preview.valid ? preview.email : null
}

export const AuthScreen = AuthScreenNoDeps.pipe(
	Component.provide([
		Authenticate.layer,
		Invitation.layer,
		SendSignInLink.layer,
		SignInWithPasskey.layer,
	]),
)
