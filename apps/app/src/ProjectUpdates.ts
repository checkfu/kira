import { nowOf, nowSource } from "./Now.ts"
import { keptAs } from "./Drafts.ts"
import { ago } from "./Dates.ts"
import type { Update } from "@kira/board/Updates"
import { Health } from "@kira/board/Updates"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { healthField, healthOption } from "./fields.ts"
import {
	actorsOf,
	Bots,
	BotNames,
	ArchiveUpdate,
	EditProject,
	GetMe,
	People,
	PostUpdate,
	ProjectGet,
	IssueCounts,
	totalOf,
	UpdatesOf,
	actorName,
	settledAs,
} from "./Kira.ts"
import { ProjectTabs } from "./ProjectTabs.ts"
import { AppRoute } from "./routes.ts"
import type { Actor } from "./Issue.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { RecordLayout } from "./RecordPage.ts"
import { ArchivedBanner } from "./ArchivedBanner.ts"
import { ProjectActions } from "./ProjectActions.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"

const styles = stylex.create({
	composer: { display: "flex", flexDirection: "column", gap: 8 },
	// the health this update gives the project, named, before what it says
	healthRow: { display: "flex", alignItems: "center", gap: 10, fontSize: font.base },
	healthLabel: { color: color.muted },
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
	// on a phone the line wraps: a long name or the Archive button goes under, never past the card
	head: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: font.base },
	health: { display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 },
	muted: { color: color.muted },
	end: { marginInlineStart: "auto" },
	said: {
		margin: 0,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		fontSize: font.base,
		lineHeight: 1.5,
	},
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
export const updateLine = <M>(
	h: Html.H<M>,
	update: Update,
	actors: ReadonlyArray<Actor>,
	now: number | null,
) =>
	h.span
		.attrs(sx(styles.head))
		.children(
			HealthBadge(h, update.health),
			h.span
				.attrs(sx(styles.muted))
				.children(`· ${byOf(update, actors)} · ${ago(update.createdAt, now)}`),
		)

/** Who an update is from: "Ada", or "Ada via Claude" when a bot wrote it for them. */
const byOf = (update: Update, actors: ReadonlyArray<Actor>) =>
	actorName(actors, {
		by: update.by,
		for: update.author,
		kind: update.by === update.author ? "person" : "agent",
	})

export const ProjectUpdatesMessage = UiSchema.TaggedEnum({
	PickedHealth: { health: Health },
	Sent: { text: Schema.String, request: Schema.String },
	Posted: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedArchive: { id: Schema.String },
	Archived: { reason: Schema.NullOr(Schema.String) },
	/** Restore, in the archived project's banner */
	ClickedRestore: {},
})

/** A project's updates, newest first, under a composer for the next one. */
export const ProjectUpdates = Html.component({
	name: "ProjectUpdates",
	props: Schema.Struct({
		id: Schema.String,
		/** come to write one ("Post an update"): its field has the keyboard */
		write: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({
		health: Health,
		outcome: Schema.NullOr(Outcome),
		error: Schema.NullOr(Schema.String),
	}),
	message: ProjectUpdatesMessage,
	reads: { locale: localeSource, now: nowSource },
	queries: {
		updates: { query: UpdatesOf, args: ({ props }) => ({ project: props.id }) },
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.id }) },
		counts: { query: IssueCounts, args: ({ props }) => ({ filter: { project: props.id } }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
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
									project: $.props.id,
									health: $.model.health,
									description: words.trim(),
								},
							}).pipe(settledAs((reason) => ProjectUpdatesMessage.Posted({ request, reason }))),
						),
			Posted: ({ request, reason }) =>
				$.evolve({ outcome: reason === null ? accepted(request) : refused(request, reason) }),
			ClickedArchive: ({ id }) =>
				$.evolve({ error: null }).run(
					ArchiveUpdate.make({ id, project: $.props.id, archived: true }).pipe(
						settledAs((reason) => ProjectUpdatesMessage.Archived({ reason })),
					),
				),
			Archived: ({ reason }) => $.evolve({ error: reason }),
			// the project back, as from its Overview: the same write, and what stops it is said here
			ClickedRestore: () =>
				$.evolve({ error: null }).run(
					EditProject.make({ id: $.props.id, field: "archived", was: true, to: false }).pipe(
						settledAs((reason) => ProjectUpdatesMessage.Archived({ reason })),
					),
				),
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
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const archived = detail?.project.archived ?? false
		// who may take one down: its writer, or the person it was written for
		const mayArchive = (update: Update) =>
			me !== undefined && (update.by === me.email || update.author === me.email)
		// the bar's actions and the column are the project's other pages' own: a tab changes only
		// what is in the column
		return Page(
			h,
			{
				contained: true,
				...(detail === undefined
					? {}
					: {
							beside: ProjectActions(h, {
								key: `beside:${detail.project.id}`,
								props: {
									id: detail.project.id,
									title: detail.project.title,
									archived: detail.project.archived,
									part: "start",
								},
							}),
							actions: ProjectActions(h, {
								key: `actions:${detail.project.id}`,
								props: {
									id: detail.project.id,
									title: detail.project.title,
									archived: detail.project.archived,
									part: "end",
								},
							}),
						}),
				trail: [
					{ label: "Projects", href: AppRoute.print(AppRoute.Projects()) },
					{ label: detail?.project.title ?? "Project" },
				],
			},
			ProjectTabs(h, h.props.id, "updates", totalOf(h.queries.counts) ?? 0),
			RecordLayout(h, {
				id: h.props.id,
				kind: "project",
				banner:
					archived &&
					ArchivedBanner(h, {
						what: "project",
						restore: { pressed: ProjectUpdatesMessage.ClickedRestore() },
					}),
				main: [
					!archived &&
						h.section.attrs({ "aria-label": "New update", ...sx(styles.composer) }).children(
							// a choice for this update, named as one: not the page's tabs
							h.div.attrs(sx(styles.healthRow)).children(
								h.span
									.attrs({ "aria-hidden": "true", ...sx(styles.healthLabel) })
									.children("Health"),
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
							),
							Composer(h, {
								key: `update:${h.props.id}`,
								props: {
									label: "Write an update",
									agentId: `updates:${h.props.id}`,
									...keptAs(h.queries.me, `update:${h.props.id}`),
									placeholder: "How is it going? What's next?",
									outcome: model.outcome,
									hints: false,
									autoFocus: h.props.write === true,
								},
								onEmit: (event) =>
									event._tag === "Sent"
										? ProjectUpdatesMessage.Sent({
												text: event.text,
												// the composer names every send
												request: event.request ?? "",
											})
										: undefined,
							}),
						),
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
					AsyncResult.isFailure(h.queries.updates)
						? NotLoaded(h, { key: "not-loaded", props: { what: "the updates" } })
						: AsyncResult.isInitial(h.queries.updates)
							? SkeletonList(h, { label: "Loading the updates", count: 3 })
							: updates.length === 0
								? EmptyState(h, {
										title: "No updates yet",
										hint: "Post one to say how the project is going and what is next.",
										density: "compact",
									})
								: h.ol.attrs({ "aria-label": "Updates", ...sx(styles.list) }).children(
										...updates.map((update) =>
											h.li
												.key(update.id)
												.attrs(sx(styles.update))
												.children(
													h.div.attrs(sx(styles.head)).children(
														updateLine(h, update, actors, nowOf(h)),
														!archived &&
															mayArchive(update) &&
															h.span.attrs(sx(styles.end)).children(
																Button(h, { size: "sm", emphasis: "ghost" })
																	.on(
																		"click",
																		ProjectUpdatesMessage.ClickedArchive({ id: update.id }),
																	)
																	.children("Archive"),
															),
													),
													h.p.attrs(sx(styles.said)).children(update.description),
												),
										),
									),
				],
			}),
		)
	},
})
