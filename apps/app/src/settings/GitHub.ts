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
import { sx } from "../ui/uicontext/components/Sx.ts"
import { failed, header, part, row } from "./parts.ts"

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
const standing = (app: App, who: string): string =>
	app.lost
		? "GitHub no longer has this app, or this deployment can't open its key. Pull requests don't reach kira by it. Disconnect it here, then connect again."
		: app.repos.length === 0
			? "It isn't on any repository yet. Choose them on GitHub."
			: `Connected by ${who}. Pull requests and their checks reach kira as they change.`

/** Connects the workspace to GitHub by an app of its own, and shows which repositories it is on. */
export const GitHub = Html.component({
	name: "SettingsGitHub",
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
					return $.evolve({ error: "That isn't an organization's name on GitHub." })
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
		const found = Option.getOrUndefined(AsyncResult.value(h.queries.connection))
		const words = header(
			h,
			"GitHub",
			"Pull requests and their checks show on the issues and sessions they belong to.",
		)
		if (found === undefined) {
			return h.div
				.attrs(sx(part.section))
				.children(
					...words,
					AsyncResult.isFailure(h.queries.connection) &&
						NotLoaded(h, { key: "not-loaded", props: { what: "the GitHub connection" } }),
				)
		}
		const { app, cannot, you, byHand } = found
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		const hint = (text: string) => h.span.attrs(sx(part.hint, part.hintWrap)).children(text)
		const connect = h.form
			.attrs(sx(part.sections))
			.on("submit", Message.PressedConnect(), { preventDefault: true })
			.children(
				h.p
					.attrs(sx(part.lede))
					.children(
						"kira makes an app of this workspace's own on GitHub, and nobody else's service is in between. GitHub shows you what it may do before it is made, then asks which repositories it is for.",
					),
				FormField(
					h,
					{
						id: "github-organization",
						label: "Organization",
						description: "Whose repositories it is for. Leave it empty for your own account.",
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
						.children(model.leaving ? "Going to GitHub…" : "Connect GitHub"),
				),
			)
		return h.div.attrs(sx(part.section)).children(
			...words,
			app === null
				? cannot !== null
					? h.p.attrs(sx(part.empty)).children(cannot)
					: ask === null
						? connect
						: h.p.attrs(sx(part.empty)).children(`Not connected. ${ask}`)
				: h.div
						.attrs(sx(part.card))
						.children(
							row(
								h,
								app.name,
								hint(standing(app, nameOf(peopleOf(h.queries.people), app.madeBy))),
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
								.children("Choose repositories"),
						ask === null &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", Message.PressedForget())
								.children("Disconnect"),
					),
			app !== null &&
				!app.lost &&
				h.div.attrs(sx(part.card)).children(
					row(
						h,
						"You on GitHub",
						hint(
							you === null
								? "Sign in as yourself, so what you write on a pull request from kira is posted under your name and never the app's."
								: `Signed in as ${you}. What you write on a pull request from kira is posted under this name.`,
						),
						you === null
							? Button(h, { size: "sm", emphasis: "outline" })
									.disabled(model.leaving)
									.on("click", Message.PressedSignIn())
									.children(model.leaving ? "Going to GitHub…" : "Sign in")
							: Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", Message.PressedSignOut())
									.children("Sign out"),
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
								hint(
									repo.used
										? "A project is on it."
										: "No project is on it, so its pull requests aren't kept. Give a project this repository.",
								),
								null,
							),
						),
					),
			byHand &&
				h.p
					.attrs(sx(part.lede))
					.children("Webhooks set up by hand with the deployment's own secret are heard as well."),
			ConfirmDialog(h, {
				key: "forget-github",
				open: model.forgetting,
				title: "Disconnect GitHub?",
				description:
					"kira deletes the app's key and everyone's own sign-in, and stops hearing from its repositories. Pull requests it knows stay as they are. The app itself stays on GitHub until its owner deletes it there.",
				confirmLabel: "Disconnect",
				onCancel: Message.ClosedForget(),
				onConfirm: Message.Forget(),
			}),
		)
	},
})
