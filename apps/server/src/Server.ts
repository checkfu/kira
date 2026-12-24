import * as Cloudflare from "@alchemy.run/cloudflare"
import type * as Output from "alchemy/Output"
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Redacted from "effect/Redacted"
import type { Mail, MailAnswer } from "./AutomationMail.ts"

/**
 * The server as other Workers know it: its name and the methods they may call over a service
 * binding. Its making, which binds the workspace and the machines' objects, is in KiraServer.ts,
 * so a Worker that imports this hosts none of them; only the server does.
 */
export class KiraServer extends Cloudflare.Worker<
	KiraServer,
	{
		/** An email to an automation, from kira's mail worker: what became of it. */
		readonly mailed: (mail: Mail) => Effect.Effect<MailAnswer>
		/** Whether an address is an automation's: asked before a message is read, so a stranger's costs nothing. */
		readonly knows: (to: string) => Effect.Effect<boolean>
	}
>()("KiraServer") {}

/**
 * Whom the deployment vouches for, as the one text the server reads it from (`vouchingSetting`).
 * The stack that deploys the server says it: the server's settings are made from it, so it is not
 * a variable a person sets.
 */
export class VouchingText extends Context.Service<VouchingText, string>()(
	"@kira/server/Server/VouchingText",
) {}

/**
 * The deployment's own key, which seals the secrets its workspace keeps (`SEALING_KEY`). The stack
 * makes it once and keeps it in its state, so no person sets it or sees it.
 */
export class SealingKeyText extends Context.Service<
	SealingKeyText,
	{ readonly key: Output.Output<Redacted.Redacted<string>> }
>()("@kira/server/Server/SealingKeyText") {}

/**
 * The backup a local run's workspace starts from (`STARTING_BACKUP_KEY`): said by the stack for a
 * local run only, and never set for a deployment.
 */
export class StartingBackupText extends Context.Service<StartingBackupText, string>()(
	"@kira/server/Server/StartingBackupText",
) {}
