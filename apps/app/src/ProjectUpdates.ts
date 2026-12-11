import type { Update } from "@kira/board/Updates"
import { Health } from "@kira/board/Updates"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { ago, nameOf } from "./ActivityFeed.ts"
import { healthField, healthOption } from "./fields.ts"
import {
	actorsOf,
	Agents,
	ArchiveUpdate,
	failureText,
	GetMe,
	People,
	PostUpdate,
	ProjectGet,
	TaskCounts,
	totalOf,
	UpdatesOf,
} from "./Kira.ts"
import { ProjectTabs } from "./ProjectTabs.ts"
import { AppRoute } from "./routes.ts"
import type { Actor } from "./Task.ts"
import { text } from "./text.stylex.ts"
import { PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { NotLoaded } from "./NotLoaded.ts"

const styles = stylex.create({
	page: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%" },
	body: {
		display: "flex",
		flexDirection: "column",
		gap: 16,
		width: "100%",
		maxWidth: 720,
		marginInline: "auto",
		padding: 32,
		boxSizing: "border-box",
		overflow: "auto",
	},
	composer: { display: "flex", flexDirection: "column", gap: 8 },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	update: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		padding: 14,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	head: { display: "flex", alignItems: "center", gap: 8, fontSize: text.base },
	health: { display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 },
	muted: { color: color.muted },
	end: { marginInlineStart: "auto" },
	said: { margin: 0, whiteSpace: "pre-wrap", fontSize: text.base, lineHeight: 1.5 },
	empty: { margin: 0, color: color.muted, fontSize: text.base },
	error: { margin: 0, color: color.danger },
})

/** "On track" with its dot: how an update or a project shows its health. */
export const HealthBadge = <M>(h: Html.H<M>, health: string | null) => {
	const option = healthOption(health)
	return option === undefined
		? null
		: h.span
				.attrs(sx(styles.health))
				.children(option.glyph === undefined ? null : GlyphView(h, option.glyph, 10), option.label)
}

/** "On track · Ada · 2d ago": the line a project's latest update reads as. */
export const updateLine = <M>(h: Html.H<M>, update: Update, actors: ReadonlyArray<Actor>) =>
	h.span
		.attrs(sx(styles.head))
		.children(
			HealthBadge(h, update.health),
			h.span
				.attrs(sx(styles.muted))
				.children(`· ${byOf(update, actors)} · ${ago(update.createdAt)}`),
		)

/** Who an update is from: "Ada", or "Ada via Claude" when an agent wrote it for them. */
const byOf = (update: Update, actors: ReadonlyArray<Actor>) =>
	update.by === update.author
		? nameOf(actors, update.author)
		: `${nameOf(actors, update.author)} via ${nameOf(actors, update.by)}`

export const ProjectUpdatesMessage = UiSchema.TaggedEnum({
	PickedHealth: { health: Health },
	Sent: { text: Schema.String, request: Schema.String },
	Posted: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedArchive: { id: Schema.String },
	Archived: { reason: Schema.NullOr(Schema.String) },
})

/** A project's updates, newest first, under a composer for the next one. */
export const ProjectUpdates = Html.component({
	name: "ProjectUpdates",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		health: Health,
		outcome: Schema.NullOr(Outcome),
		error: Schema.NullOr(Schema.String),
	}),
	message: ProjectUpdatesMessage,
	reads: { locale: localeSource },
	queries: {
		updates: { query: UpdatesOf, args: ({ props }) => ({ project: props.id }) },
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.id }) },
		counts: { query: TaskCounts, args: ({ props }) => ({ filter: { project: props.id } }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
	},
}).make({
	init: () => ({ health: "on_track" as const, outcome: null, error: null }),
	update: ($, message) =>
		ProjectUpdatesMessage.match(message, {
			PickedHealth: ({ health }) => $.evolve({ health }),
			Sent: ({ text: words, request }) =>
				words.trim() === ""
					? $.model
					: $.evolve({ outcome: pending(request), error: null }).run(
							PostUpdate.make({
								update: {
									id: `update_${crypto.randomUUID().replaceAll("-", "")}`,
									project: $.props.id,
									health: $.model.health,
									description: words.trim(),
								},
							}).pipe(
								Command.match({
									onSuccess: () => ProjectUpdatesMessage.Posted({ request, reason: null }),
									onFailure: (failure) =>
										ProjectUpdatesMessage.Posted({ request, reason: failureText(failure) }),
								}),
							),
						),
			Posted: ({ request, reason }) =>
				$.evolve({ outcome: reason === null ? accepted(request) : refused(request, reason) }),
			ClickedArchive: ({ id }) =>
				$.evolve({ error: null }).run(
					ArchiveUpdate.make({ id, project: $.props.id, archived: true }).pipe(
						Command.match({
							onSuccess: () => ProjectUpdatesMessage.Archived({ reason: null }),
							onFailure: (failure) =>
								ProjectUpdatesMessage.Archived({ reason: failureText(failure) }),
						}),
					),
				),
			Archived: ({ reason }) => $.evolve({ error: reason }),
		}),
	head: ({ queries }) => [
		Head.title(
			`Updates · ${Option.match(AsyncResult.value(queries.detail), {
				onNone: () => "Project",
				onSome: (detail) => detail.project.title,
			})}`,
		),
	],
	view: (h, model) => {
		const detail = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
		const updates = Option.getOrElse(
			AsyncResult.value(h.queries.updates),
			(): ReadonlyArray<Update> => [],
		)
		const actors = actorsOf(h.queries.people, h.queries.agents)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const archived = detail?.project.archived ?? false
		// who may take one down: its writer, or the person it was written for
		const mayArchive = (update: Update) =>
			me !== undefined && (update.by === me.email || update.author === me.email)
		return h.div.attrs(sx(styles.page)).children(
			PageBar(h, {
				trail: [
					{ label: "Projects", href: AppRoute.print(AppRoute.Projects()) },
					{ label: detail?.project.title ?? "Project" },
				],
			}),
			ProjectTabs(h, h.props.id, "updates", totalOf(h.queries.counts) ?? 0),
			h.div.attrs(sx(styles.body)).children(
				!archived &&
					h.section.attrs({ "aria-label": "New update", ...sx(styles.composer) }).children(
						SegmentedControl(h, {
							key: "health",
							label: "Health",
							value: model.health,
							size: "sm",
							options: (healthField.options ?? []).map((option) => ({
								value: option.value,
								label: option.label,
							})),
							onChange: (value) =>
								ProjectUpdatesMessage.PickedHealth({
									health: Schema.is(Health)(value) ? value : "on_track",
								}),
						}),
						Composer(h, {
							key: `update:${h.props.id}`,
							props: {
								label: "Write an update",
								agentId: `updates:${h.props.id}`,
								placeholder: "How is it going? What's next?",
								outcome: model.outcome,
								hints: false,
							},
							onEmit: (event) =>
								event._tag === "Sent"
									? ProjectUpdatesMessage.Sent({
											text: event.text,
											request: event.request ?? crypto.randomUUID(),
										})
									: undefined,
						}),
					),
				model.error !== null &&
					h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
				AsyncResult.isFailure(h.queries.updates)
					? NotLoaded(h, { key: "not-loaded", props: { what: "the updates" } })
					: updates.length === 0
						? h.p.attrs(sx(styles.empty)).children("No updates yet.")
						: h.ol.attrs({ "aria-label": "Updates", ...sx(styles.list) }).children(
								...updates.map((update) =>
									h.li
										.key(update.id)
										.attrs(sx(styles.update))
										.children(
											h.div.attrs(sx(styles.head)).children(
												updateLine(h, update, actors),
												!archived &&
													mayArchive(update) &&
													h.span.attrs(sx(styles.end)).children(
														Button(h, { size: "sm", emphasis: "ghost" })
															.on("click", ProjectUpdatesMessage.ClickedArchive({ id: update.id }))
															.children("Archive"),
													),
											),
											h.p.attrs(sx(styles.said)).children(update.description),
										),
								),
							),
			),
		)
	},
})
