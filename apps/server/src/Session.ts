import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Email } from "@kira/domain/Email"
import { ACTOR_HEADER, Session, Unauthorized } from "@kira/domain/Session.middleware"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const decodeEmail = Schema.decodeUnknownOption(Email)

export const actorOf = (headers: Headers.Headers) =>
	Option.flatMap(Headers.get(headers, ACTOR_HEADER), decodeEmail)

export const SessionLive = Layer.succeed(Session, (effect, { headers }) =>
	Option.match(actorOf(headers), {
		onNone: () => Effect.fail(new Unauthorized()),
		onSome: (email) => Effect.provideService(effect, CurrentStamp, personOnScreen(email)),
	}),
)
