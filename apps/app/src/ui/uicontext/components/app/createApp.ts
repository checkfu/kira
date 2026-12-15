import { Component, Head, Router, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { BackOr, FollowLink } from "./FollowLink.ts"
import { hashTargets } from "./HashTarget.ts"
import { BrowserHost, BrowserRouter, Html, HtmlHead } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Redacted, Schema } from "effect"
import type { Duration } from "effect"
import { FetchHttpClient } from "effect/http"
import { AgentConfirm, layer as agentConfirmLayer } from "../agent/AgentConfirm.ts"
import { layer as agentPageLayer } from "../agent/AgentPage.ts"
import type { AllowList, TaskTool } from "../agent/AgentPage.ts"
import { SCHEME_KEY, themeAttrs } from "../AppTheme.ts"
import type { AppTheme } from "../AppTheme.ts"
import { authPathsLayer, arrivalOf, Me, SignOut } from "../Session.ts"
import type { Arrival, AuthCopy, AuthPathOverrides, SignedInMember } from "../Session.ts"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, font, family } from "../tokens.stylex.ts"
import { AuthGate } from "./AuthGate.ts"
import { ConnectionNotice, ConnectionStatus, connectionStatus } from "./Connection.ts"
import { LocaleProvider, localeSource } from "../Locale.ts"
import type { LocaleProviderProps } from "../Locale.ts"
import { Toaster } from "../Toast.ts"

// The start of an app: the root component and the browser entry, from the app's routes and what each
// route shows. It holds the current route, applies the theme, says when the browser is offline, and
// (with `agent`) mounts the confirmation dialog for agent steps. With `auth`, sign-in comes first.
// A Toaster sits around everything, so any page can `$.send(ToastProvider, showToast(…))`.
//
//   // src/app.ts
//   export const app = createApp({
//     routes: AppRoute,
//     page: (h, { route }) => AppRoute.match(route, { Home: () => HomePage(h, { key: "home" }), … }),
//     shell: (h, { page }) => AppShell(h, { slots: { sidebar: Sidebar(h), main: page } }),
//     agent: { allow },
//   })
//
//   // src/entry.ts
//   import "./ui/uicontext/app-setup/webmcp.ts"
//   import "./base.css"
//   import { app } from "./app.ts"
//   app.run(Services)
//
// `app.App` is an ordinary root component: mount or hydrate it yourself when the app needs more
// than `run` does.

/** The root's messages for a route type: the route changed, the browser went offline or came back. */
const appMessage = <Route>(route: Schema.Codec<Route, unknown>) =>
	UiSchema.TaggedEnum({
		ChangedRoute: { route },
		ChangedConnection: { status: ConnectionStatus },
	})

/** The root's messages, with the app's route as `ChangedRoute`'s. */
export type AppMessage<Route = { readonly _tag: string }> = ReturnType<
	typeof appMessage<Route>
>["Type"]

/** What a page and the shell are drawn from: the route, and who is signed in. */
export interface AppContext<Route> {
	readonly route: Route
	readonly me: SignedInMember
}

/** What the app shows when sign-in is off (the default): the route alone. */
export interface OpenAppContext<Route> {
	readonly route: Route
}

export interface AuthOptions<Route> {
	/** the session routes: a base ("/auth") or single routes; `/api/auth/*` by default */
	readonly paths?: string | AuthPathOverrides
	/** the sign-in screen's words */
	readonly copy?: AuthCopy
	/** the submit button: the accent (default), or solid neutral */
	readonly tone?: "accent" | "neutral"
	/**
	 * How the person arrived, from the route. By default a `Claim` route's `search.code` is the owner's
	 * claim link and a `Join` route's `params.id` and `search.code` are an invitation.
	 */
	readonly arrival?: (route: Route) => Arrival
}

export interface AgentOptions {
	/** what agents may touch: "Component.Action", "Component.*", or a bare "Component" to read */
	readonly allow: AllowList
	readonly tasks?: ReadonlyArray<TaskTool>
	/** how long a consequential step waits for a person: 2 minutes by default */
	readonly confirmTimeout?: Duration.Input
}

type Context<Route, Auth> = [Auth] extends [false] ? OpenAppContext<Route> : AppContext<Route>

export interface CreateAppOptions<
	// the union is the Router's routes and the Schema of its values; `Router.Routes` is only the first
	Routes extends Router.Routes & Schema.Codec<Routes["Type"], unknown>,
	Auth extends AuthOptions<Routes["Type"]> | boolean,
	P extends View.Input<AppMessage<Routes["Type"]>, unknown>,
	S extends View.Input<AppMessage<Routes["Type"]>, unknown>,
> {
	/** the root component's name, for the message log and agents: "App" by default */
	readonly name?: string
	/** the app's route union, with a `/*` catch-all */
	readonly routes: Routes
	/** what the current route shows; key each page by `routes.printPath(route)` */
	readonly page: (
		h: Html.H<AppMessage<Routes["Type"]>>,
		context: Context<Routes["Type"], Auth>,
	) => P
	/** the frame around every page, such as `AppShell` with the page in its `main` slot */
	readonly shell?: (
		h: Html.H<AppMessage<Routes["Type"]>>,
		context: Context<Routes["Type"], Auth> & { readonly page: P },
	) => S
	/**
	 * sign-in before the app: `true` for the session routes at `/api/auth/*`, or its routes and words.
	 * Off by default, so an app runs before its server has those routes.
	 */
	readonly auth?: Auth
	/** a theme from `createAppTheme`, or StyleX themes and styles for the root */
	readonly theme?: AppTheme | ReadonlyArray<Style>
	/** the page's agent tools and the confirmation dialog for consequential steps */
	readonly agent?: AgentOptions
	/** the document title around each page's, such as one that adds the app's name after it */
	readonly title?: (title: string) => string
	/** the document language: "en" by default, or the locale's */
	readonly lang?: string
	/** one language, formats, direction and labels for every piece: `{ locale: "de-DE", labels: de }` */
	readonly locale?: LocaleProviderProps
	/** the words shown while the browser is offline, or `false` to show nothing */
	readonly offline?: string | false
	/** `false` when the app draws its own Toaster, such as one with an Undo action */
	readonly toaster?: false
}

const styles = stylex.create({
	root: {
		height: "100%",
		backgroundColor: color.app,
		color: color.fg,
		fontFamily: family.sans,
		fontSize: font.base,
	},
	// the Toaster's wrappers take no box, so the shell fills the root as before
	toaster: { display: "contents" },
})

/** The arrival a route stands for, by the conventional `Claim` and `Join` routes. */
export const arrivalFromRoute = (route: {
	readonly _tag: string
	readonly params?: { readonly id?: unknown } | undefined
	readonly search?: { readonly code?: unknown } | undefined
}): Arrival => {
	const { _tag, params, search } = route
	const code = search?.code
	const raw =
		typeof code === "string" || Redacted.isRedacted(code)
			? (code as string | Redacted.Redacted<string>)
			: undefined
	if (_tag === "Claim" && raw !== undefined) {
		return arrivalOf({ claim: raw })
	}
	if (_tag === "Join" && typeof params?.id === "string") {
		return arrivalOf({ join: { id: params.id, code: raw } })
	}
	return { _tag: "SignIn" }
}

/** The light or dark pick `ChangeScheme` saved, applied before the first paint unless the page pinned one (`schemeScript`). */
const applySavedScheme = () => {
	const html = document.documentElement
	if (html.dataset["scheme"] !== undefined) {
		return
	}
	try {
		const saved = localStorage.getItem(SCHEME_KEY)
		if (saved === "light" || saved === "dark") {
			html.dataset["scheme"] = saved
		}
	} catch {
		// storage is off: follow the device
	}
}

// `Array.isArray` doesn't narrow a readonly array out of a union
const isStyleList = (theme: AppTheme | ReadonlyArray<Style>): theme is ReadonlyArray<Style> =>
	Array.isArray(theme)

/** Builds the app's root component and its browser entry. */
export const createApp = <
	// the union is the Router's routes and the Schema of its values; `Router.Routes` is only the first
	Routes extends Router.Routes & Schema.Codec<Routes["Type"], unknown>,
	// the page as it is returned, so every route's page counts toward what the app needs
	P extends View.Input<AppMessage<Routes["Type"]>, unknown> = never,
	S extends View.Input<AppMessage<Routes["Type"]>, unknown> = never,
	Auth extends AuthOptions<Routes["Type"]> | boolean = false,
>(
	options: CreateAppOptions<Routes, Auth, P, S>,
) => {
	type Route = Routes["Type"]
	const routes = options.routes
	const routeSchema: Schema.Codec<Route, unknown> = routes
	const AppMessage = appMessage(routeSchema)
	const auth: AuthOptions<Route> | false = options.auth === true ? {} : (options.auth ?? false)
	const agent = options.agent
	const offline = options.offline ?? "You're offline. Changes will be sent when you reconnect."
	const theme = options.theme
	// no scheme of its own unless the theme pins one: the page's shows, which follows the device or
	// the person's pick on <html data-scheme> (ChangeScheme), with no flash
	const rootAttrs =
		theme === undefined
			? sx(styles.root)
			: isStyleList(theme)
				? sx(styles.root, ...theme)
				: themeAttrs(theme, sx(styles.root))

	const draw = (h: Html.H<AppMessage<Routes["Type"]>>, context: Context<Route, Auth>) => {
		const page = options.page(h, context)
		return options.shell === undefined ? page : options.shell(h, { ...context, page })
	}

	const Root = Html.component({
		name: options.name ?? "App",
		props: Schema.Struct({ route: routeSchema }),
		model: Schema.Struct({ route: routeSchema, connection: ConnectionStatus }),
		message: AppMessage,
		reads: { locale: localeSource },
		queries: { me: { query: Me, args: () => (auth === false ? undefined : {}) } },
	}).make({
		init: ($) => ({ route: $.props.route, connection: "online" }),
		update: {
			// a whole Model: `evolve` can't check a field whose type is the app's own route union
			ChangedRoute: ($, { route }) => ({ ...$.model, route }),
			ChangedConnection: ($, { status }) => $.evolve({ connection: status }),
		},
		subscriptions: ({ model }) => [
			Router.subscription(routes, model.route, (route) => AppMessage.ChangedRoute({ route })),
			connectionStatus((status) => AppMessage.ChangedConnection({ status })),
			// a link to a #hash lands on its element once that renders, not only if it is there already
			hashTargets(),
		],
		head: () => [
			Head.titleTemplate(options.title ?? ((title) => title)),
			HtmlHead.lang(options.lang ?? options.locale?.locale ?? "en"),
		],
		view: (h, model) => {
			const body = () =>
				[
					auth === false
						? draw(h, { route: model.route } as Context<Route, Auth>)
						: AuthGate(h, {
								session: h.queries.me,
								arrival: (auth.arrival ?? arrivalFromRoute)(model.route),
								copy: auth.copy,
								tone: auth.tone,
								// signing out unmounts the app, so the next person starts it fresh
								signedIn: (me) => draw(h, { route: model.route, me } as Context<Route, Auth>),
							}),
					offline !== false && ConnectionNotice(h, model.connection, offline),
					agent !== undefined && AgentConfirm(h, {}),
				] as const
			// inside the root, so toasts take its theme
			const app = (dir?: "ltr" | "rtl") => {
				const root = h.div.attrs({ ...rootAttrs, ...(dir === undefined ? {} : { dir }) })
				return options.toaster === false
					? root.children(...body())
					: root.children(
							Toaster(h, {
								children: [h.div.attrs(sx(styles.toaster)).children(...body())],
								style: styles.toaster,
							}),
						)
			}
			return options.locale === undefined
				? app()
				: LocaleProvider(h, { props: options.locale, view: (locale) => app(locale.direction) })
		},
	})

	// The session lives as long as the app: who is signed in, signing out, and where its routes are.
	const session = Layer.mergeAll(Me.layer, SignOut.layer).pipe(
		Layer.provideMerge(authPathsLayer(auth === false ? {} : (auth.paths ?? {}))),
	)
	const App = Root.pipe(Component.provide(session))

	/**
	 * What the pages and the shell ask for that this entry does not give them: the app provides
	 * these to `layer`, and the compiler says when one is missing.
	 */
	type Needs = Exclude<
		View.Requirements<P> | View.Requirements<S>,
		| Html.Host
		| Component.Shared.Any
		| Layer.Success<ReturnType<typeof BrowserRouter.layer>>
		| Layer.Success<typeof FetchHttpClient.layer>
		| Layer.Success<typeof FollowLink.layer>
		| Layer.Success<typeof BackOr.layer>
		| Layer.Success<typeof session>
	>

	/** The browser entry as a Layer: the router, fetch and (with `agent`) the page's agent tools. */
	const layer = (root: Element): Layer.Layer<never, never, Needs> => {
		// the root's own type cannot carry the pages' needs through the sign-in gate, so they are
		// named above from what `page` and `shell` return
		const mounted = BrowserHost.mount(App, Router.props(routes), root) as Layer.Layer<
			never,
			never,
			any
		>
		const platform = mounted.pipe(
			Layer.provide([FollowLink.layer, BackOr.layer]),
			Layer.provide([BrowserRouter.layer({ routes }), FetchHttpClient.layer]),
		)
		if (agent === undefined) {
			return platform as Layer.Layer<never, never, Needs>
		}
		return platform.pipe(
			Layer.provide(
				agentPageLayer(
					agent.tasks === undefined
						? { allow: agent.allow }
						: { allow: agent.allow, tasks: agent.tasks },
				),
			),
			Layer.provide(
				agentConfirmLayer(
					agent.confirmTimeout === undefined ? {} : { timeout: agent.confirmTimeout },
				),
			),
		) as Layer.Layer<never, never, Needs>
	}

	/**
	 * Mounts the app into `#app` (or `root`) and runs it for the life of the page, with the
	 * services its pages ask for: `Layer.empty` when they ask for none.
	 */
	const run = (services: Layer.Layer<Needs>, root: Element | string = "#app") => {
		const element = typeof root === "string" ? document.querySelector(root) : root
		if (element === null) {
			throw new Error(`createApp: nothing matches ${String(root)} to mount the app into.`)
		}
		applySavedScheme()
		return Layer.launch(layer(element).pipe(Layer.provide(services))).pipe(Effect.runFork)
	}

	return { App, routes, layer, run }
}
