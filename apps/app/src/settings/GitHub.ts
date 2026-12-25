import type { GitHubConnection } from "@kira/wire/GitHubAppApi"
import { Organization } from "@kira/wire/GitHubAppApi"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	ForgetGitHub,
	GitHubConnectionOf,
	LeaveForGitHub,
	SignInToGitHub,
	SignOutOfGitHub,
} from "../GitHubConnection.ts"
import { askAnAdmin, GetMe, nameOf, People, peopleOf } from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import type { LabelSource } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { githubLabels } from "./locale/en/github.ts"
import { failed, header, part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(githubLabels)

const isOrganization = Schema.is(Organization)

const Message = UiSchema.TaggedEnum({
	Typed: { organization: Schema.String },
	PressedConnect: {},
	/** the browser is on its way to GitHub */
	Left: {},
	PressedForget: {},
	ClosedForget: {},
	Forget: {},
	Forgotten: {},
	PressedSignIn: {},
	PressedSignOut: {},
	SignedOut: {},
	Failed: { reason: Schema.String },
})

type App = NonNullable<GitHubConnection["app"]>

/** How the app stands, in words. */
const standing = (from: LabelSource, app: App, who: string): string =>
	app.lost
		? say(from, "settings.github.lost")
		: app.repos.length === 0
			? say(from, "settings.github.noRepos")
			: say(from, "settings.github.connected", { name: who })

/** Connects the workspace to GitHub by an app of its own, and shows which repositories it is on. */
export const GitHub = Html.component({
	name: "SettingsGitHub",
	reads: { locale: localeSource },
	model: Schema.Struct({
		organization: Schema.String,
		leaving: Schema.Boolean,
		forgetting: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: Message,
	queries: {
		connection: { query: GitHubConnectionOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
	// come back to by the browser's Back, the page is not on its way to GitHub any more
	restore: (model) => ({ ...model, leaving: false, forgetting: false }),
}).make({
	init: () => ({ organization: "", leaving: false, forgetting: false, error: null }),
	update: ($, message) =>
		Message.match(message, {
			Typed: ({ organization }) => $.evolve({ organization }),
			PressedConnect: () => {
				const typed = $.model.organization.trim()
				if (typed !== "" && !isOrganization(typed)) {
					return $.evolve({ error: say($, "settings.github.badOrganization") })
				}
				return $.evolve({ leaving: true, error: null }).run(
					LeaveForGitHub.make({ organization: typed === "" ? null : typed }).pipe(
						Command.match({
							onSuccess: () => Message.Left(),
							onFailure: (reason) => Message.Failed({ reason }),
						}),
					),
				)
			},
			Left: () => $.model,
			PressedForget: () => $.evolve({ forgetting: true }),
			ClosedForget: () => $.evolve({ forgetting: false }),
			Forget: () =>
				$.evolve({ forgetting: false, error: null }).run(
					ForgetGitHub.make({}).pipe(
						Command.match({
							onSuccess: () => Message.Forgotten(),
							onFailure: (reason) => Message.Failed({ reason }),
						}),
					),
				),
			Forgotten: () => $.model,
			PressedSignIn: () =>
				$.evolve({ leaving: true, error: null }).run(
					SignInToGitHub.make({}).pipe(
						Command.match({
							onSuccess: () => Message.Left(),
							onFailure: (reason) => Message.Failed({ reason }),
						}),
					),
				),
			PressedSignOut: () =>
				$.evolve({ error: null }).run(
					SignOutOfGitHub.make({}).pipe(
						Command.match({
							onSuccess: () => Message.SignedOut(),
							onFailure: (reason) => Message.Failed({ reason }),
						}),
					),
				),
			SignedOut: () => $.model,
			Failed: ({ reason }) => $.evolve({ error: reason, leaving: false }),
		}),
	view: (h, model) => {
		const found = Option.getOrUndefined(stillOpen(h.queries.connection))
		const words = header(h, say(h, "settings.github.title"), say(h, "settings.github.lede"))
		if (found === undefined) {
			return h.div
				.attrs(sx(part.section))
				.children(
					...words,
					AsyncResult.isFailure(h.queries.connection) &&
						NotLoaded(h, { key: "not-loaded", props: { what: say(h, "settings.github.what") } }),
				)
		}
		const { app, cannot, you, byHand } = found
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		const hint = (text: string) => h.span.attrs(sx(part.hint, part.hintWrap)).children(text)
		const connect = h.form
			.attrs(sx(part.sections))
			.on("submit", Message.PressedConnect(), { preventDefault: true })
			.children(
				h.p.attrs(sx(part.lede)).children(say(h, "settings.github.makes")),
				FormField(
					h,
					{
						id: "github-organization",
						label: say(h, "settings.github.organization"),
						description: say(h, "settings.github.organizationHint"),
					},
					(attrs) =>
						Input(h)
							.attrs({ ...attrs, autocomplete: "off", spellcheck: "false" })
							.value(model.organization)
							.on("input", ({ value }) => Message.Typed({ organization: value })),
				),
				h.div.children(
					Button(h, { tone: "primary", type: "submit" })
						.disabled(model.leaving)
						.children(
							say(h, model.leaving ? "settings.github.leaving" : "settings.github.connect"),
						),
				),
			)
		return h.div.attrs(sx(part.section)).children(
			...words,
			app === null
				? cannot !== null
					? h.p.attrs(sx(part.empty)).children(cannot)
					: ask === null
						? connect
						: h.p.attrs(sx(part.empty)).children(`${say(h, "settings.github.notConnected")} ${ask}`)
				: h.div
						.attrs(sx(part.card))
						.children(
							row(
								h,
								app.name,
								hint(standing(h, app, nameOf(peopleOf(h.queries.people), app.madeBy))),
								null,
							),
						),
			app !== null &&
				h.div
					.attrs(sx(part.note))
					.children(
						!app.lost &&
							ButtonLink(h, app.install, { size: "sm", emphasis: "outline" })
								.attrs({ target: "_blank", rel: "noreferrer" })
								.children(say(h, "settings.github.choose")),
						ask === null &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", Message.PressedForget())
								.children(say(h, "settings.github.disconnect")),
					),
			app !== null &&
				!app.lost &&
				h.div.attrs(sx(part.card)).children(
					row(
						h,
						say(h, "settings.github.you"),
						hint(
							you === null
								? say(h, "settings.github.signInHint")
								: say(h, "settings.github.signedIn", { name: you }),
						),
						you === null
							? Button(h, { size: "sm", emphasis: "outline" })
									.disabled(model.leaving)
									.on("click", Message.PressedSignIn())
									.children(
										say(h, model.leaving ? "settings.github.leaving" : "settings.github.signIn"),
									)
							: Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", Message.PressedSignOut())
									.children(say(h, "settings.github.signOut")),
					),
				),
			failed(h, model.error),
			// however many there are, what is done with the connection stays above them
			app !== null &&
				app.repos.length > 0 &&
				h.div
					.attrs(sx(part.card))
					.children(
						app.repos.map((repo) =>
							row(
								h,
								repo.name,
								hint(repo.used ? say(h, "settings.github.used") : say(h, "settings.github.unused")),
								null,
							),
						),
					),
			byHand && h.p.attrs(sx(part.lede)).children(say(h, "settings.github.byHand")),
			ConfirmDialog(h, {
				key: "forget-github",
				open: model.forgetting,
				title: say(h, "settings.github.forget"),
				description: say(h, "settings.github.forgetHint"),
				confirmLabel: say(h, "settings.github.disconnect"),
				onCancel: Message.ClosedForget(),
				onConfirm: Message.Forget(),
			}),
		)
	},
})
