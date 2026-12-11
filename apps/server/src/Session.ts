import { CurrentStamp, externalAtDoor, personOnScreen } from "@kira/kit/Stamp"
import { Email } from "@kira/core/Email"
import { ACTOR_HEADER, AGENT_HEADER, Session } from "@kira/core/Session.middleware"
import { Unauthorized } from "@kira/kit/Refusal"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const decodeEmail = Schema.decodeUnknownOption(Email)

export const actorOf = (headers: Headers.Headers) =>
	Option.flatMap(Headers.get(headers, ACTOR_HEADER), decodeEmail)

export const agentOf = (headers: Headers.Headers) => Headers.get(headers, AGENT_HEADER)

/**
 * Who is calling. The app worker sets both headers and strips any a caller
 * sent: the person from Cloudflare Access, and for the MCP door the agent
 * from its OAuth grant. An external agent's calls are one session per day (UTC).
 */
const stampOf = (headers: Headers.Headers) =>
	Option.match(actorOf(headers), {
		onNone: () => Effect.fail(new Unauthorized()),
		onSome: (email) =>
			Option.match(agentOf(headers), {
				onNone: () => Effect.succeed(personOnScreen(email)),
				onSome: (agent) =>
					Effect.map(DateTime.now, (now) =>
						externalAtDoor(agent, email, DateTime.formatIso(now).slice(0, 10)),
					),
			}),
	})

export const SessionLive = Layer.succeed(Session, (effect, { headers }) =>
	Effect.provideServiceEffect(effect, CurrentStamp, stampOf(headers)),
)
