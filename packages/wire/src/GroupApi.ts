import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { GroupId, GroupListed, GroupView } from "@kira/board/BotGroups"
import { CodeRefused, listOf } from "./CodeApi.ts"

/**
 * What the app asks Kira's server about a person's bot groups, declared once: the server answers
 * from this and the app calls through it (UIX-11). Refused as Code's calls are (`CodeRefused`).
 */

/** The groups of a person's, sent as `{ groups }`. A Kira built before it says none. */
export const GroupsListed = Schema.Struct({ groups: listOf(GroupListed) })

const BotGroupsGroup = HttpApiGroup.make("groups").add(
	/** Their live groups. */
	HttpApiEndpoint.get("list", "/api/bots/groups", {
		success: GroupsListed,
		error: CodeRefused,
	}),
	/** The group, its bots' standing, and its turns. */
	HttpApiEndpoint.get("one", "/api/bots/groups/:id", {
		params: { id: GroupId },
		success: GroupView,
		error: CodeRefused,
	}),
)

/** Everything the app asks Kira's server about bot groups that is declared here so far. */
export class GroupApi extends HttpApi.make("kira-groups").add(BotGroupsGroup) {}
