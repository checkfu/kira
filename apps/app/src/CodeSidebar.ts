import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { isOver } from "@kira/board/CodeSessions"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { codeSessionsOf } from "./Code.ts"
import { DISPLAY, groupOf, pullsBySession, rowOf, standingOf } from "./CodeRows.ts"
import type { StatusGroup } from "./CodeRows.ts"
import {
	CodeReviews,
	EditCode,
	failureText,
	GetMe,
	liveProjectsOf,
	People,
	Machines,
	Projects,
	TeamCodeSessions,
} from "./Kira.ts"
import {
	AppRoute,
	codeHref,
	codeMachinesHref,
	codeReviewsHref,
	deploysHref,
	errorsHref,
} from "./routes.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import {
	Shelf,
	shelfShown,
	sidebarHeading,
	sidebarIcon,
	sidebarLink,
	sidebarShelf,
	toggledShelf,
} from "./Sidebar.ts"
import { ArchiveConfirm, closesWhenArchived } from "./MachineTerminals.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	WorkspaceDisplay,
	WorkspaceDisplayMenu,
	WorkspaceList,
} from "./ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceGroup } from "./ui/uicontext/components/WorkspaceList.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

// Code's sidebar: a New session link, then your sessions: the ones in no project first, then by project.
// Each row says how its session stands, by its own mark and words (CodeRows.ts).

const OTHERS = ":others"
/** The group of everyone else's sessions. */
const TEAM = ":team"
/** The group of your sessions that are over. */
const ENDED = ":ended"
/** The group of the sessions you keep at the top. */
const PINNED = ":pinned"
/** The group of your sessions that ended and you haven't looked over yet. */
const UNSEEN = ":unseen"

/** The names of the groups under "Status", in the order a person deals with them. */
const STATUS_NAMES: ReadonlyArray<readonly [StatusGroup, string]> = [
	["needs", "Needs you"],
	["working", "Working"],
	["review", "Ready for review"],
	["asleep", "Asleep"],
	["team", "Team"],
	["done", "Done"],
]

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.sm, minHeight: 0, overflow: "auto" },
	error: { margin: 0, paddingInline: space.sm, fontSize: font.meta, color: color.danger },
	// the same quiet line every sidebar says when it has nothing to list
})

const CodeSidebarMessage = UiSchema.TaggedEnum({
	ToggledGroup: { group: Schema.String, collapsed: Schema.Boolean },
	RequestedOpen: { href: Schema.String },
	RequestedNew: { group: Schema.String },
	RequestedArchive: { id: Schema.String },
	RequestedPin: { id: Schema.String, pinned: Schema.Boolean },
	ConfirmedArchive: {},
	CanceledArchive: {},
	Archived: { reason: Schema.NullOr(Schema.String) },
	Navigated: {},
	ChangedDisplay: { display: WorkspaceDisplay },
	/** Operator's name pressed: its pages shown, or folded away */
	ToggledOperator: {},
})

export const CodeSidebar = Html.component({
	name: "CodeSidebar",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		current: Schema.NullOr(Schema.String),
		home: Schema.Boolean,
		machines: Schema.Boolean,
		/** on Reviews */
		reviews: Schema.optional(Schema.Boolean),
		/** on the errors, or one of them */
		errors: Schema.optional(Schema.Boolean),
		/** on the deploys */
		deploys: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({
		collapsed: Schema.Array(Schema.String),
		error: Schema.NullOr(Schema.String),
		/** the session whose archiving would close terminals, while its person is asked */
		archiving: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** whose sessions show, and whether working ones fold: the Display menu's */
		display: WorkspaceDisplay,
		/**
		 * Operator as its person last set it: null until they press it. A sidebar kept in the
		 * browser's history by an earlier build has none: as if never pressed
		 */
		operator: Schema.NullOr(Shelf).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	message: CodeSidebarMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		// the names of the machines sessions run on, for their rows
		machines: { query: Machines, args: () => ({}) },
		// the open pull requests, for the rows of the sessions whose branches they are from
		reviews: { query: CodeReviews, args: () => ({}) },
	},
}).make({
	init: () => ({
		collapsed: [],
		error: null,
		archiving: null,
		display: { ...DISPLAY, whose: "everyone" },
		operator: null,
	}),
	update: ($, message) => {
		const go = (route: typeof AppRoute.Type) =>
			Router.push(AppRoute, route).pipe(Command.as(CodeSidebarMessage.Navigated()))
		const archive = (id: string) =>
			$.evolve({ error: null, archiving: null }).run(
				EditCode.make({ id, field: "archived", was: false, to: true }).pipe(
					Command.match({
						onSuccess: () => CodeSidebarMessage.Archived({ reason: null }),
						onFailure: (failure) => CodeSidebarMessage.Archived({ reason: failureText(failure) }),
					}),
				),
			)
		return CodeSidebarMessage.match(message, {
			ToggledOperator: () =>
				$.evolve({
					operator: toggledShelf(
						shelfShown($.model.operator, $.props.errors === true || $.props.deploys === true),
					),
				}),
			ToggledGroup: ({ group, collapsed: asked }) => {
				// the Ended group is closed until opened: listed, it is open
				const collapsed = group === ENDED ? !asked : asked
				return $.evolve({
					collapsed: (all) =>
						collapsed ? [...all.filter((g) => g !== group), group] : all.filter((g) => g !== group),
				})
			},
			RequestedOpen: ({ href }) => {
				const id = /^\/code\/([^/]+)$/u.exec(href)?.[1]
				return id === undefined ? $.model : $.run(go(AppRoute.CodeSession({ params: { id } })))
			},
			RequestedNew: ({ group }) =>
				$.run(
					go(
						group === OTHERS
							? AppRoute.Code()
							: AppRoute.CodeInProject({ params: { project: group } }),
					),
				),
			RequestedArchive: ({ id }) => {
				const asked = codeSessionsOf($.queries.sessions).find((each) => each.id === id)
				return asked !== undefined && closesWhenArchived(asked)
					? $.evolve({ error: null, archiving: id })
					: archive(id)
			},
			RequestedPin: ({ id, pinned }) =>
				$.evolve({ error: null }).run(
					EditCode.make({ id, field: "pinned", was: !pinned, to: pinned }).pipe(
						Command.match({
							onSuccess: () => CodeSidebarMessage.Archived({ reason: null }),
							onFailure: (failure) => CodeSidebarMessage.Archived({ reason: failureText(failure) }),
						}),
					),
				),
			ConfirmedArchive: () => ($.model.archiving === null ? $.model : archive($.model.archiving)),
			CanceledArchive: () => $.evolve({ archiving: null }),
			Archived: ({ reason }) => $.evolve({ error: reason }),
			Navigated: () => $.model,
			ChangedDisplay: ({ display }) => $.evolve({ display: () => display }),
		})
	},
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
		const everyones = codeSessionsOf(h.queries.sessions).filter((s) => !s.archived)
		const machines = Option.getOrElse(AsyncResult.value(h.queries.machines), () => [])
		// yours that are live, by project; then everyone else's live ones, to watch; then those that are
		// over: yours, or everyone's when the Display menu asks for everyone's
		const everyone = model.display.whose !== "mine"
		const mine = (s: CodeSessionListed) => s.owner === me?.email
		const sessions = everyones.filter((s) => mine(s) && !isOver(s.life))
		const over = everyones.filter(
			(s) => isOver(s.life) && (mine(s) || (everyone && me !== undefined)),
		)
		const others = everyone
			? everyones.filter((s) => me !== undefined && !mine(s) && !isOver(s.life))
			: []
		const whose = (s: CodeSessionListed) =>
			mine(s) ? undefined : (people.find((each) => each.email === s.owner)?.name ?? s.owner)
		const projects = liveProjectsOf(h.queries.projects)
		const now = nowOf(h)
		const pulls = pullsBySession(
			Option.getOrElse(
				Option.map(AsyncResult.value(h.queries.reviews), (answer) => answer.open),
				() => [],
			),
		)
		/** A session as its row; `theirs` names whose it is when it is not the reader's. */
		const row = (s: CodeSessionListed, theirs?: string) =>
			rowOf(s, now, theirs, machines, pulls.get(s.id))
		const groups: Array<WorkspaceGroup> = projects
			.map((project) => ({
				id: project.id,
				name: project.title,
				workspaces: sessions.filter((s) => s.project === project.id).map((s) => row(s)),
				collapsed: model.collapsed.includes(project.id),
			}))
			.filter((group) => group.workspaces.length > 0)
		const loose = sessions
			.filter((s) => s.project === null || !projects.some((p) => p.id === s.project))
			.map((s) => row(s))
		if (loose.length > 0) {
			groups.unshift({
				id: OTHERS,
				name: "No project",
				workspaces: loose,
				collapsed: model.collapsed.includes(OTHERS),
				// the link above starts one in no project: a second row here would say it twice
				readOnly: true,
			})
		}
		if (others.length > 0) {
			groups.push({
				id: TEAM,
				name: "Team",
				// whose it is, where a row of your own says what runs it
				workspaces: others.map((s) => row(s, whose(s))),
				collapsed: model.collapsed.includes(TEAM),
				readOnly: true,
			})
		}
		// yours that ended and wait for a look are their own open group: under a closed Ended they
		// read as rows of a group that is shut
		const unseen = over.filter((s) => mine(s) && !s.reviewed)
		const seen = over.filter((s) => !(mine(s) && !s.reviewed))
		if (unseen.length > 0) {
			groups.push({
				id: UNSEEN,
				name: "To review",
				workspaces: unseen.map((s) => row(s)),
				collapsed: model.collapsed.includes(UNSEEN),
				readOnly: true,
			})
		}
		if (seen.length > 0) {
			groups.push({
				id: ENDED,
				name: "Ended",
				// someone else's says whose it is, as in Team
				workspaces: seen.map((s) => row(s, whose(s))),
				// closed until opened: what is over stays out of the way
				collapsed: !model.collapsed.includes(ENDED),
				readOnly: true,
			})
		}
		// grouped by status: what needs the reader first, whoever's it is read by one function, as the
		// home page's list reads it
		const placed = (s: CodeSessionListed): StatusGroup => {
			const theirs = !mine(s)
			const standing = standingOf(s, theirs, pulls.get(s.id), now)
			if (isOver(s.life)) {
				// yours that ended and wait for a look are ready for review, until you have looked
				return groupOf(standing, theirs) === "review" || (!theirs && !s.reviewed)
					? "review"
					: "done"
			}
			return groupOf(standing, theirs)
		}
		const everything = [...sessions, ...others, ...over]
		const byStatus: ReadonlyArray<WorkspaceGroup> = STATUS_NAMES.flatMap(([group, name]) => {
			const these = everything.filter((s) => placed(s) === group)
			if (these.length === 0) {
				return []
			}
			// done is closed until opened, as Ended is under projects: what is over stays out of the way
			const id = group === "done" ? ENDED : `:status:${group}`
			return [
				{
					id,
					name,
					workspaces: these.map((s) => row(s, whose(s))),
					collapsed:
						group === "done" ? !model.collapsed.includes(id) : model.collapsed.includes(id),
					readOnly: true,
				},
			]
		})
		// the ones you keep at the top, in both ways of grouping, out of the group each was in
		const pinnedIds = new Set(everyones.filter((s) => mine(s) && s.pinned).map((s) => s.id))
		const arranged = (listed: ReadonlyArray<WorkspaceGroup>): ReadonlyArray<WorkspaceGroup> => {
			if (pinnedIds.size === 0) {
				return listed
			}
			const pinned = listed.flatMap((g) => g.workspaces.filter((w) => pinnedIds.has(w.id)))
			const rest = listed.flatMap((g) => {
				const workspaces = g.workspaces.filter((w) => !pinnedIds.has(w.id))
				return workspaces.length > 0 ? [{ ...g, workspaces }] : []
			})
			return [
				{
					id: PINNED,
					name: "Pinned",
					workspaces: pinned,
					collapsed: model.collapsed.includes(PINNED),
					readOnly: true,
				},
				...rest,
			]
		}
		return h.div.attrs(sx(styles.root)).children(
			sidebarHeading(h, "Code"),
			sidebarLink(h, {
				href: codeHref(),
				current: h.props.home,
				icon: "plus",
				label: "New session",
			}),
			sidebarLink(h, {
				href: codeReviewsHref(),
				current: h.props.reviews === true,
				icon: "branch",
				label: "Reviews",
			}),
			sidebarLink(h, {
				href: codeMachinesHref(),
				current: h.props.machines,
				icon: "terminal",
				label: "Machines",
			}),
			// how the sessions below are shown: an item among the rows, as no sidebar's heading has a button
			WorkspaceDisplayMenu(h, {
				key: "display",
				display: model.display,
				// what this list honors: by project or by status, and its rows have no change size or owner
				sections: ["whose", "grouping", "foldWorking"],
				grouping: { groupings: ["repository", "status"], repositoryWord: "Project" },
				look: "worded",
				onChange: (display) => CodeSidebarMessage.ChangedDisplay({ display }),
			}),
			model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
			WorkspaceList(h, {
				key: "sessions",
				props: {
					label: "Sessions",
					groups: arranged(model.display.grouping === "status" ? byStatus : groups),
					can: ["pin", "archive"],
					display: model.display,
					agentId: "code-sessions",
					...(h.props.current === null ? {} : { current: h.props.current }),
				},
				onEmit: only({
					RequestedOpen: ({ href }) => CodeSidebarMessage.RequestedOpen({ href }),
					RequestedNew: ({ group }) => CodeSidebarMessage.RequestedNew({ group }),
					RequestedArchive: ({ workspace }) =>
						CodeSidebarMessage.RequestedArchive({ id: workspace }),
					RequestedPin: ({ workspace, pinned }) =>
						CodeSidebarMessage.RequestedPin({ id: workspace, pinned }),
					RequestedToggleGroup: ({ group, collapsed }) =>
						CodeSidebarMessage.ToggledGroup({ group, collapsed }),
				}),
			}),
			ArchiveConfirm(h, {
				session: everyones.find((each) => each.id === model.archiving),
				machines,
				onCancel: CodeSidebarMessage.CanceledArchive(),
				onConfirm: CodeSidebarMessage.ConfirmedArchive(),
			}),
			// what the workspace's operator reads, not every member: folded until wanted
			sidebarShelf(h, {
				name: "Operator",
				shelf: shelfShown(model.operator, h.props.errors === true || h.props.deploys === true),
				onToggle: CodeSidebarMessage.ToggledOperator(),
				rows: [
					{
						id: "errors",
						title: "Errors",
						href: errorsHref(),
						current: h.props.errors === true,
						mark: sidebarIcon(h, "alert"),
					},
					{
						id: "deploys",
						title: "Deploys",
						href: deploysHref(),
						current: h.props.deploys === true,
						mark: sidebarIcon(h, "upload"),
					},
				],
			}),
		)
	},
})
