import { ChatRest } from "@kira/board/ChatRest"
import { Effect, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CodeRefused, listOf } from "./CodeApi.ts"

/**
 * What the app asks kira's server about a member's link of their team's chat app, declared once
 * (UIX-11). A link is to a bot or to a project, in two route files, so each has its own contract
 * (one Api answers all of its groups' calls from one file). Refused as Code's calls are
 * (`CodeRefused`). The app's token and signing secret are never in an answer.
 */

/** A member's link, if they have one. */
export const ChatLink = Schema.Struct({
	type: Schema.String,
	/** the member's own ID in the chat app, the only one it hears */
	sender: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	path: Schema.String,
	at: Schema.Int,
})

/** Where a member's link stands, said for the card; a kira built before a field says it empty. */
export const LinkState = Schema.Struct({
	link: Schema.NullOr(ChatLink).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** when messages last came in by the app, newest first as the service gives them */
	conversations: listOf(Schema.Struct({ at: Schema.String })),
	/** what is left to do in the app's own settings, until a message has come in by it */
	steps: listOf(Schema.String),
	groups: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** why nothing written by it is to reach the bot just now; not there when it is to */
	rests: Schema.optionalKey(ChatRest),
	/** the agent service is yet to be told that it rests, or goes on again; not there once it was */
	untold: Schema.optionalKey(Schema.Boolean),
})
export type LinkState = typeof LinkState.Type

/** The chat apps the agent service can bind: by its catalogue's id, and its name. */
export const ChatApps = Schema.Struct({
	apps: listOf(Schema.Struct({ id: Schema.String, name: Schema.String })),
})

/** What a bot's id looks like: one that does not is not this path. */
const ChatAppBot = Schema.String.check(Schema.isPattern(/^agent_[0-9a-z]{8,64}$/u))
/** What a project's id looks like: one that does not is not this path. */
const ChatAppProject = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,200}$/u))

const ChatAppsGroup = HttpApiGroup.make("chatApps").add(
	/** The chat apps the agent service can bind. */
	HttpApiEndpoint.get("list", "/api/chat-apps", {
		success: ChatApps,
		error: CodeRefused,
	}),
	/** A member's link of the chat app to a bot, if they have one. */
	HttpApiEndpoint.get("bot", "/api/bots/:bot/chat-app", {
		params: { bot: ChatAppBot },
		success: LinkState,
		error: CodeRefused,
	}),
)

/** What the app asks about a chat app linked to a bot. */
export class ChatAppApi extends HttpApi.make("kira-chat-apps").add(ChatAppsGroup) {}

const ProjectChatAppGroup = HttpApiGroup.make("projectChatApp").add(
	/** A member's link of the chat app to a project, if they have one. */
	HttpApiEndpoint.get("project", "/api/projects/:id/chat-app", {
		params: { id: ChatAppProject },
		success: LinkState,
		error: CodeRefused,
	}),
)

/** What the app asks about a chat app linked to a project. */
export class ProjectChatAppApi extends HttpApi.make("kira-project-chat-apps").add(
	ProjectChatAppGroup,
) {}
