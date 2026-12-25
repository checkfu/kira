import { Schema } from "effect"
import { LINKED_TO, linksOver } from "./BotChatChannels.ts"
import { DOES_WORK, emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// A member's private conversation in their team's chat app, linked to a project: one channel on the agent
// service for each linked member, bound to the project's code agent with that member's own vault. A session
// the channel starts is that member's, and kira takes it up because the channel is in this table, live. A
// session by a channel not here, or one taken away, is ended and taken up by nobody. Nothing secret is kept:
// the app's token is in the member's own vault, and its signing secret went to the service.

const ProjectChannel = Schema.Struct({
	/** the channel on the agent service */
	id: Schema.String,
	project: Schema.String,
	person: Schema.String,
	type: Schema.String,
	/** the member's own ID in the app: only what they write is heard */
	sender: Schema.String,
	path: Schema.String,
	/** the agent it is bound to: what a session of it is told apart by */
	agent: Schema.String,
	createdAt: Schema.Int,
})
type ProjectChannel = typeof ProjectChannel.Type

const COLUMNS = "id, project, person, type, sender, path, agent, created_at AS createdAt"

/** The most live links one project holds: a person each. */
const PROJECT_CHANNELS_MOST = 100

export const makeProjectChatApp = (sql: Sql) => ({
	/** A member's link of a project, if they have one standing. */
	of: (project: string, person: string): ProjectChannel | undefined =>
		rows(
			sql,
			ProjectChannel,
			`SELECT ${COLUMNS} FROM project_chat_channels WHERE project = ? AND person = ? AND revoked_at IS NULL`,
			project,
			emailOf(person),
		)[0],

	/** Links still standing that are over, as `linksOver` has it: the server revokes each. */
	over: (take: number): ReadonlyArray<string> => linksOver(sql, "project_chat_channels", take),

	/**
	 * Every link standing on an agent, its project not archived, whose person does work here: the
	 * channels whose sessions that agent's are.
	 */
	onAgent: (agent: string): ReadonlyArray<ProjectChannel> =>
		rows(
			sql,
			ProjectChannel,
			`SELECT ${COLUMNS} FROM project_chat_channels WHERE agent = ? AND revoked_at IS NULL AND ${DOES_WORK("project_chat_channels.person")}
			AND ${LINKED_TO.project_chat_channels} ORDER BY created_at, id`,
			agent,
		),

	/** Whether an agent is one a chat app was ever bound to, its link standing or taken away. */
	bound: (agent: string): boolean =>
		rows(
			sql,
			Schema.Struct({ one: Schema.Int }),
			"SELECT 1 AS one FROM project_chat_channels WHERE agent = ? LIMIT 1",
			agent,
		).length > 0,

	/** A channel was bound for a member: one at a time for a project and a person. */
	made: (
		link: Omit<ProjectChannel, "createdAt"> & {
			readonly application: string
			readonly team: string
		},
		at: number,
	): void => {
		const person = emailOf(link.person)
		if (
			rows(
				sql,
				Schema.Struct({ one: Schema.Int }),
				"SELECT 1 AS one FROM project_chat_channels WHERE project = ? AND person = ? AND revoked_at IS NULL",
				link.project,
				person,
			).length > 0
		) {
			throw refusal("NameTaken", "You have a chat app linked to this project: take it away first.")
		}
		const held = rows(
			sql,
			Schema.Struct({ held: Schema.Int }),
			"SELECT COUNT(*) AS held FROM project_chat_channels WHERE project = ? AND revoked_at IS NULL",
			link.project,
		)[0]?.held
		if ((held ?? 0) >= PROJECT_CHANNELS_MOST) {
			throw refusal("BadInput", `A project holds ${PROJECT_CHANNELS_MOST} chat app links at most.`)
		}
		sql.run(
			`INSERT INTO project_chat_channels (id, project, person, type, sender, path, agent, application, team, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			link.id,
			link.project,
			person,
			link.type,
			link.sender,
			link.path,
			link.agent,
			link.application,
			link.team,
			at,
		)
	},

	/** A link was taken away. */
	revoked: (id: string, at: number): void => {
		sql.run(
			"UPDATE project_chat_channels SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
			at,
			id,
		)
	},

	/** A session was taken up as one the channel started: the mark that says "From the chat app". */
	taken: (session: string, channel: string, at: number): void => {
		sql.run(
			"INSERT OR IGNORE INTO chat_app_sessions (session, channel, at) VALUES (?, ?, ?)",
			session,
			channel,
			at,
		)
	},

	/** Which of these sessions a chat app started. */
	fromApp: (sessions: ReadonlyArray<string>): ReadonlySet<string> => {
		if (sessions.length === 0) {
			return new Set()
		}
		return new Set(
			rows(
				sql,
				Schema.Struct({ session: Schema.String }),
				`SELECT session FROM chat_app_sessions WHERE session IN (${sessions.map(() => "?").join(", ")})`,
				...sessions,
			).map((row) => row.session),
		)
	},
})
export type ProjectChatApp = ReturnType<typeof makeProjectChatApp>
