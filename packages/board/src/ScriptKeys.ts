import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import type { Bot, Bots } from "./Bots.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Keys a person makes for their own scripts, which can't open a page to sign in. Each is a connected
// app like any other: its person pauses it, keeps it to reading, trusts it or disconnects it among
// their connected apps, and the door reads that at every call. It starts untrusted, as a script often
// passes on words its person never read. The key is shown once, as it is made: its digest alone is kept,
// and no backup holds that.

/** How many keys that still open the door one person may have. */
export const SCRIPT_KEYS_MOST = 50

export const makeScriptKeys = (sql: Sql, bots: Pick<Bots, "connect">) => ({
	/** Keeps a key its person asked for, by its digest, as the connected app `id` they call `name`. */
	make: (id: string, name: string, digest: string, actor: Actor): Bot =>
		sql.atomically(() => {
			const bot = bots.connect(id, name, actor, { trusted: false })
			const held =
				rows(
					sql,
					Schema.Struct({ n: Schema.Int }),
					"SELECT COUNT(*) AS n FROM script_keys k JOIN bots b ON b.id = k.bot WHERE b.owner = ? AND b.connected = 1",
					emailOf(actor.by),
				)[0]?.n ?? 0
			if (held >= SCRIPT_KEYS_MOST) {
				throw refusal(
					"TooMany",
					`You have ${SCRIPT_KEYS_MOST} keys. Disconnect one you no longer use, then make another.`,
				)
			}
			sql.run("INSERT INTO script_keys (bot, digest) VALUES (?, ?)", id, digest)
			return { ...bot, script: true }
		}),

	/** The app a key is, and the person it acts for, while it is connected. */
	byKey: (digest: string): { readonly bot: string; readonly person: string } | undefined =>
		rows(
			sql,
			Schema.Struct({ bot: BotId, person: Email }),
			`SELECT k.bot, b.owner AS person FROM script_keys k JOIN bots b ON b.id = k.bot
			WHERE k.digest = ? AND b.connected = 1`,
			digest,
		)[0],
})
