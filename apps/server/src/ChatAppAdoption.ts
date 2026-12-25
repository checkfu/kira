import type { Board } from "@kira/board/Board"
import { digestOf } from "@kira/board/Docs"
import { person } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"

/**
 * A session the agent service made for a chat app's channel, which kira did not start. The channel
 * itself says whose it is: it is taken up for the member whose channel it came by, and only where that
 * channel is in kira's own table, standing. The service says on a session which channel made it; an
 * older one only lists a channel's sessions, in its conversations. Nothing here reads a sender.
 *
 *   taken     a standing channel names it: it is a session of that member, shown "From the chat app"
 *   ended     it is on the agent of a chat app that was bound here, no standing channel names it, and
 *             kira did not make it: its run is ended and nobody holds it
 *   not ours  it is kira's own, a try of a channel from the service's own pages, or on an agent no
 *             chat app was ever bound to
 *   unread    the service could not say: nothing was done, and the next call looks again
 */
export type Adopted = "taken" | "ended" | "known" | "not ours" | "unread"

type Host = Pick<Checkfu, "sessionOwner" | "channelConversations" | "end">

export const makeChatAppAdoption =
	(board: Board, host: Host | undefined) =>
	(run: string, at: number): Effect.Effect<Adopted> =>
		Effect.gen(function* () {
			if (host === undefined || board.code.heldRun(run)) {
				return "known" as const
			}
			const session = yield* Effect.option(host.sessionOwner(run))
			if (session._tag === "None") {
				return "unread" as const
			}
			const { agent, title } = session.value
			const metadata = session.value.metadata ?? {}
			const from = metadata["inbound_channel_id"]
			// what kira made says so: a session that names no channel and says something else is no channel's
			const others =
				from === undefined ? Object.keys(metadata).length > 0 : metadata["channel_test"] === "true"
			if (others || !board.projectChat.bound(agent.id)) {
				return "not ours" as const
			}
			for (const channel of board.projectChat.onAgent(agent.id)) {
				if (from === undefined) {
					const listed = yield* Effect.option(host.channelConversations(channel.id))
					if (listed._tag === "None") {
						return "unread" as const
					}
					if (!listed.value.some((each) => each.session_id === run)) {
						continue
					}
				} else if (from !== channel.id) {
					continue
				}
				const id = `sess_app_${digestOf(run)}`
				const actor = person(channel.person, at)
				board.code.adopted(
					{
						id,
						// the service calls one by its app and conversation: IDs, which tell nobody anything
						title:
							from !== undefined || (title ?? "").trim() === ""
								? "From the chat app"
								: (title ?? "").trim().slice(0, 200),
						project: channel.project,
						run,
						model: null,
					},
					actor,
					`chatapp:${run}`,
				)
				board.projectChat.taken(id, channel.id, at)
				return "taken" as const
			}
			// a channel kira does not know, or one taken away: nobody's session
			yield* Effect.ignore(host.end(run))
			return "ended" as const
		})
