import { Clock, Effect, Option, Schema } from "effect"
import type { Cause } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { reload } from "./kira/Client.ts"
import { columnOf, LoadingShape, PageLoading } from "./PageLoading.ts"
import { PageStopped, ReloadPage } from "./PageStays.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"

// A page whose code is fetched when it is first opened. A deploy takes the files of the version
// before away, so a page open since then asks for one that is gone: the app is loaded again at
// the address the person asked for, which brings the new version and its files.

/** A page's code did not come. Any other failure is a fault in the page itself. */
class NotFetched extends Schema.TaggedError<NotFetched, { readonly brand: unique symbol }>()(
	"NotFetched",
	{
		page: Schema.String,
		cause: Schema.Unknown,
	},
) {}

/** A page in a file of its own. Nothing else may import its module, or it is back in the first load. */
export const lazyPage = <C extends Component.Mountable.Any>(name: string, load: () => Promise<C>) =>
	Component.lazy(name, () =>
		load().catch((error: unknown) => {
			throw new NotFetched({ page: name, cause: error })
		}),
	)

/** Loads made by themselves that were no help, as this tab keeps them: when each was. */
const Times = Schema.fromJsonString(Schema.Array(Schema.Finite))
const decodeTimes = Schema.decodeUnknownOption(Times)
const encodeTimes = Schema.encodeSync(Times)
const STORED_AT = "kira:loaded-again"

/** The browser refuses this tab its storage. */
const unkept = () => "unkept" as const

/** How far back loads count, and how many there are in that time before a person is asked. */
const WITHIN = 60_000
const AT_MOST = 3

/**
 * Loads the app again, when that can help: "Stays" when the server can't be reached (the browser
 * would put its own error page in the app's place), or when it was loaded again a few times just now.
 */
export class LoadAfresh extends AppCommand.Service<LoadAfresh>()("kira/LoadAfresh", {
	args: {},
	success: Schema.Literals(["Reloading", "Stays"]),
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			HttpClient.HttpClient,
			(http) => () =>
				Effect.gen(function* () {
					const now = yield* Clock.currentTimeMillis
					const before = yield* Effect.try({
						catch: unkept,
						try: () =>
							Option.getOrElse(
								decodeTimes(sessionStorage.getItem(STORED_AT)),
								(): ReadonlyArray<number> => [],
							).filter((at) => now - at < WITHIN),
					})
					if (before.length >= AT_MOST) {
						return "Stays" as const
					}
					// a deploy reaches every place in a few seconds: each further try waits a little longer
					yield* Effect.sleep(before.length * 2000)
					yield* http.head("/").pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))
					// a browser that keeps nothing would load again for ever, so this comes first
					yield* Effect.try({
						try: () => sessionStorage.setItem(STORED_AT, encodeTimes([...before, now])),
						catch: unkept,
					})
					yield* reload
					return "Reloading" as const
				}).pipe(Effect.orElseSucceed(() => "Stays" as const)),
		),
	)
}

const NotFetchedMessage = UiSchema.TaggedEnum({
	Answered: { outcome: Schema.Literals(["Reloading", "Stays"]) },
	ClickedReload: {},
	Reloaded: {},
})

/** Being loaded again, or left to the person. */
const Standing = Schema.Union([
	Schema.TaggedStruct("Loading", {}),
	Schema.TaggedStruct("Stuck", {}),
])

/** What stands where a page's code did not come: it loads again by itself, or says so. */
const PageNotFetched = Html.component({
	name: "PageNotFetched",
	model: Schema.Struct({ standing: Standing }),
	message: NotFetchedMessage,
	/** what did not come: a page the person went to, or a part of the one they are on */
	props: Schema.Struct({ part: Schema.Literals(["page", "inside"]), shape: LoadingShape }),
}).make({
	init: ($) =>
		// a page someone is in the middle of is theirs to load again
		$.props.part === "inside"
			? { standing: { _tag: "Stuck" } }
			: $.set({ standing: { _tag: "Loading" } }).run(
					LoadAfresh.make({}).pipe(
						Command.map((outcome) => NotFetchedMessage.Answered({ outcome })),
					),
				),
	update: ($, message) =>
		NotFetchedMessage.match(message, {
			Answered: ({ outcome }) =>
				outcome === "Stays" ? $.evolve({ standing: { _tag: "Stuck" } }) : $.model,
			ClickedReload: () =>
				$.set($.model).run(ReloadPage.make({}).pipe(Command.as(NotFetchedMessage.Reloaded()))),
			Reloaded: () => $.model,
		}),
	view: (h, { standing }) =>
		standing._tag === "Loading"
			? awaited(h, h.props.shape)
			: h.div.attrs({ role: "alert" }).children(
					EmptyState(h, {
						title:
							h.props.part === "page"
								? "This page could not be loaded"
								: "This could not be loaded",
						hint: "Check your connection, then reload. What was saved before is kept.",
						placement: "page",
						actions: Button(h, { size: "sm" })
							.on("click", NotFetchedMessage.ClickedReload())
							.children("Reload"),
					}),
				),
})

const isNotFetched = Schema.is(NotFetched)

const notFetched = (cause: Cause.Cause<unknown>) =>
	cause.reasons.some((reason) => reason._tag === "Die" && isNotFetched(reason.defect))

/** The page's place while its code comes: its bar with nothing in it, then its shape. */
const awaited = <M>(h: Html.H<M>, shape: LoadingShape) => {
	const body = PageLoading(h, "this page", shape)
	const column = columnOf(shape)
	return Page(h, { trail: [] }, column === "none" ? body : PageColumn(h, { width: column }, body))
}

/**
 * What stands in a lazy page's place: until its code is here, in the shape of the page, when it did
 * not come, or after a fault. Every page names its shape.
 */
export const arriving =
	<M>(h: Html.H<M>, shape: LoadingShape) =>
	(result: Component.Lazy.Result) =>
		AsyncResult.isInitial(result)
			? awaited(h, shape)
			: notFetched(result.cause)
				? PageNotFetched(h, { key: "page-not-fetched", props: { part: "page", shape } })
				: PageStopped(h, { key: "page-stopped" })

/** The same for a part of a page, such as a sheet over it: one that did not come leaves Reload to the person. */
export const arrivingInside =
	<M>(h: Html.H<M>) =>
	(result: Component.Lazy.Result) =>
		AsyncResult.isInitial(result)
			? PageLoading(h, "this", LoadingShape.Generic())
			: notFetched(result.cause)
				? PageNotFetched(h, {
						key: "part-not-fetched",
						props: { part: "inside", shape: LoadingShape.Generic() },
					})
				: PageStopped(h, { key: "part-stopped" })
