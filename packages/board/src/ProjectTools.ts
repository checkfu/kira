import * as Schema from "effect/Schema"
import { yoursAlone } from "./Connections.ts"
import type { Connection } from "./Connections.ts"
import { personOnly, roleOnly } from "./People.ts"
import type { Project } from "./Projects.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import type { Sql } from "./Sql.ts"
import { digestOf } from "./TextDigest.ts"
import { serverKey, toolServersIn } from "./ToolServers.ts"
import { personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Which of the workspace's connections the hosted sessions of a project may use. Any member can put a
// connection in a project's list, and its sign-in is somebody's: so a hosted session is given one only
// once the person who signed in to it, or an admin where it is the workspace's own, said yes to its
// use by that project. The yes is to its address and its tools as they were: either changed, it is
// asked again. (On a person's machine its owner says yes there: the connector's Agreed.ts.)

/** A yes to one connection's use by a project's hosted sessions. */
const ToolsYes = Schema.Struct({
	connection: Schema.String,
	/** what was said yes to: `useDigest` */
	digest: Schema.String,
	by: Schema.String,
	at: Schema.Int,
})
type ToolsYes = typeof ToolsYes.Type

const read = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(ToolsYes)))
const yesesIn = (text: string | null | undefined): ReadonlyArray<ToolsYes> => {
	const found = text === null || text === undefined ? undefined : read(text)
	return found?._tag === "Some" ? found.value : []
}

/** Whether a change to what is kept gave a yes, one given again included, rather than took one back. */
export const saysYes = (was: unknown, now: unknown): boolean => {
	const kept = (value: unknown) => yesesIn(typeof value === "string" ? value : null)
	const before = new Set(kept(was).map((yes) => `${yes.connection} ${yes.digest}`))
	return kept(now).some((yes) => !before.has(`${yes.connection} ${yes.digest}`))
}

/** What a yes covers: the connection's address, and its tools as a person confirmed them. */
export const useDigest = (connection: Pick<Connection, "server" | "tools">): string =>
	digestOf(
		JSON.stringify([
			connection.server,
			connection.tools.map(({ name, description, readOnly }) => [name, description, readOnly]),
		]),
	)

/** How a connection in a project's list stands for its hosted sessions. */
export type HostedUse = "given" | "waiting" | "not_working" | "gone"

export const hostedUse = (
	project: Pick<Project, "tools_allowed">,
	connection: Connection | undefined,
): HostedUse =>
	connection === undefined || connection.kind !== "mcp" || connection.state === "disconnected"
		? "gone"
		: connection.state !== "working"
			? "not_working"
			: yesesIn(project.tools_allowed).some(
						(yes) => yes.connection === connection.id && yes.digest === useDigest(connection),
				  )
				? "given"
				: "waiting"

export const makeProjectTools = (
	sql: Sql,
	records: Records,
	projects: { readonly get: (id: string) => Project | undefined },
	connections: { readonly get: (id: string) => Connection | undefined },
) => {
	const projectOf = (id: string): Project => {
		const project = projects.get(id)
		if (project === undefined) {
			throw refusal("NotFound")
		}
		return project
	}
	return {
		/**
		 * Says yes to a connection's use by a project's hosted sessions, as its person saw it (`digest`),
		 * or takes the yes back (null). Only who signed in to it says it, or an admin; one on a person's
		 * own account is theirs alone.
		 */
		allow: (
			id: string,
			connection: string,
			digest: string | null,
			actor: Actor,
			key: string,
		): Project => {
			personOnly("Connection", actor)
			records.once(key, () => {
				const project = projectOf(id)
				const listed = toolServersIn(project.tool_servers).some(
					(server) => server._tag === "Connection" && server.connection === connection,
				)
				const found = connections.get(connection)
				if (!listed || found === undefined) {
					throw refusal("NotFound", "That connection isn't one of this project's tool servers.")
				}
				yoursAlone(sql, found.ownAccount, actor)
				if (found.ownAccount === null && found.signedInBy !== personFor(actor)) {
					roleOnly(sql, "admin", actor)
				}
				if (digest !== null && digest !== useDigest(found)) {
					throw refusal("Changed", "The connection's tools changed. Look at them again.")
				}
				const kept = yesesIn(project.tools_allowed).filter((yes) => yes.connection !== connection)
				const next =
					digest === null
						? kept
						: [...kept, { connection, digest, by: personFor(actor), at: actor.at }]
				records.set(
					"project",
					id,
					"tools_allowed",
					next.length === 0 ? null : JSON.stringify(next),
					actor,
					key,
				)
				return id
			})
			return projectOf(id)
		},

		/** The connections a hosted session of a project is given now, less those its person left out of it. */
		given: (id: string, without: ReadonlyArray<string>): ReadonlyArray<Connection> => {
			const project = projectOf(id)
			return toolServersIn(project.tool_servers).flatMap((server) => {
				const found =
					server._tag === "Connection" && server.on && !without.includes(serverKey(server))
						? connections.get(server.connection)
						: undefined
				return found !== undefined && hostedUse(project, found) === "given" ? [found] : []
			})
		},
	}
}
