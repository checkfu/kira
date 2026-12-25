import * as Cloudflare from "@alchemy.run/cloudflare"
import { AUTOMATION_MAIL_MOST, mailSecretIn } from "@kira/board/HookSecret"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { NO_SUCH_ADDRESS, TOO_LONG } from "./AutomationMail.ts"
import type { MailAnswer } from "./AutomationMail.ts"
import { mailOf } from "./MailRead.ts"
import { COMPATIBILITY_DATE } from "./CompatibilityDate.ts"
import { WORKER_LOGS } from "./WorkerLogs.ts"
import { KiraServer } from "./Server.ts"

/** A message's bytes, whole: as many as it says it weighs, which is checked before this is asked. */
const bytesOf = async (message: Cloudflare.ForwardableEmailMessage): Promise<Uint8Array> => {
	const bytes = new Uint8Array(message.bodySize)
	let at = 0
	for await (const chunk of message.body) {
		bytes.set(chunk, at)
		at += chunk.byteLength
	}
	return bytes
}

/**
 * kira's mail: a Worker that Email Routing hands each email to, for automations started by one. It is
 * made only when the workspace has a mail address (KIRA_EMAIL_ADDRESS), and it changes nothing of that
 * address's domain: whoever runs the workspace points the one address at it by hand, as the README says,
 * since a domain's routing is shared by all its addresses. It has no public address and answers
 * every request Not Found.
 *
 * An address that is no automation's is sent back before its message is read. One the server could
 * not be asked about fails the call, which a sender's mail program takes as "try again later": the
 * same message then starts one run, by its Message-ID.
 */
export default class KiraMail extends Cloudflare.Worker<KiraMail>()(
	"KiraMail",
	{
		main: import.meta.url,
		workersDev: false,
		compatibility: { date: COMPATIBILITY_DATE },
		observability: WORKER_LOGS,
	},
	Effect.gen(function* () {
		const server = yield* Cloudflare.Workers.bindWorker(KiraServer)
		yield* Cloudflare.email().subscribe((message) =>
			Effect.gen(function* () {
				// an address that is no automation's is sent back before its message is read or weighed:
				// the public door does nothing for a stranger's megabytes, and says the same of every one
				const known =
					mailSecretIn(message.to) === undefined ? false : yield* server.knows(message.to)
				const answer: MailAnswer = !known
					? NO_SUCH_ADDRESS
					: message.bodySize > AUTOMATION_MAIL_MOST
						? TOO_LONG
						: yield* Effect.promise(() => bytesOf(message)).pipe(
								Effect.flatMap((raw) => mailOf(message.to, raw)),
								Effect.matchEffect({
									onFailure: () =>
										Effect.succeed<MailAnswer>({
											_tag: "Returned",
											why: "That email could not be read.",
										}),
									onSuccess: (mail) => server.mailed(mail),
								}),
							)
				if (answer._tag === "Returned") {
					yield* message.setReject(answer.why)
				}
			}),
		)
		return {
			fetch: Effect.succeed(HttpServerResponse.text("Not Found", { status: 404 })),
		}
	}).pipe(Effect.provide(Cloudflare.EmailEventSourceLive)),
) {}
