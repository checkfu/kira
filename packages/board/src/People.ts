import { Effect, Schema } from "effect"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Bind, Sql } from "./Sql.ts"
import { Email, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** A person's name as the workspace shows it. */
const PersonName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(100),
)

/**
 * Where a person is: a member, invited and yet to sign in, or removed. A
 * removed person keeps their name in history and can be invited again.
 */
const PersonState = Schema.Literals(["active", "invited", "removed"])
type PersonState = typeof PersonState.Type

/** What a person may do here, each more than the one before it. */
export const Role = Schema.Literals(["viewer", "member", "admin", "owner"])
export type Role = typeof Role.Type
/** What a viewer is told of anything that changes the workspace, by the board and by the screens. */
export const LOOKS_ONLY = "You can look at this workspace, not change it. Ask an admin for more."
export const hasRole = (role: Role, needs: Role): boolean =>
	Role.literals.indexOf(role) >= Role.literals.indexOf(needs)

/**
 * Whether this address does work here, as a condition in a query: a member who may do more than
 * look. What starts later, for a person (a task, an automation, a session's run), asks it then.
 */
export const DOES_WORK = (address: string): string =>
	`EXISTS (SELECT 1 FROM people WHERE email = ${address} AND state = 'active' AND role != 'viewer')`

/** How long an invitation waits for its person to sign in. */
export const INVITE_LASTS = 7 * 86_400_000

/**
 * How long what bots kept for somebody, and what their own bots could sign in to, outlives their
 * removal: one removed by mistake and asked back by then finds it.
 */
export const LEFT_RESTS = 30 * 86_400_000

export const Person = Schema.Struct({
	email: Email,
	name: PersonName,
	joinedAt: Schema.Int,
	state: PersonState,
	/** Who invited them and when, while they are invited. */
	invitedBy: Schema.NullOr(Email),
	invitedAt: Schema.NullOr(Schema.Int),
	/** From before it was answered, a member; `owner` says the rest. */
	role: Role.pipe(Schema.withDecodingDefaultKey(Effect.succeed("member" as const))),
	/** Whether their role is owner, for a page from before roles. */
	owner: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Of somebody removed whose bots' sign-ins are still kept: when those are deleted. */
	signInsUntil: Schema.optionalKey(Schema.Int),
})
export type Person = typeof Person.Type

const PersonRow = Person.mapFields(({ owner: _, signInsUntil: __, ...fields }) => ({
	...fields,
	role: Role,
}))

/**
 * Where a person is at a moment, each state its own variant, read off their row here and nowhere
 * else.
 *
 * - Member, and since when.
 * - Invited: by whom, and until when they may still sign in.
 * - Removed: taken out, their invitation withdrawn, or their invitation run out. An invitation
 *   past its time reads Removed from that moment, whether or not the row has been swept yet.
 */
export type PersonLife =
	| { readonly _tag: "Member"; readonly since: number }
	| { readonly _tag: "Invited"; readonly by: string | null; readonly until: number }
	| { readonly _tag: "Removed" }

const personLifeOf = (
	person: Pick<Person, "state" | "joinedAt" | "invitedBy" | "invitedAt">,
	at: number,
): PersonLife => {
	if (person.state === "active") {
		return { _tag: "Member", since: person.joinedAt }
	}
	if (person.state === "invited" && person.invitedAt !== null) {
		const until = person.invitedAt + INVITE_LASTS
		return until > at ? { _tag: "Invited", by: person.invitedBy, until } : { _tag: "Removed" }
	}
	return { _tag: "Removed" }
}

/** One spelling per address: Access may send any case. */
export const emailOf = (email: string): string => email.trim().toLowerCase()

/**
 * What only a person may do, never a bot, whoever it acts for: the one
 * list of the board's person-only operations. Each grows with its part.
 */
export const PERSON_ONLY = [
	"Join",
	"Rename",
	"ConnectBot",
	"DisconnectBot",
	"UndoLast",
	"ImportIssue",
	"Import",
	"TakeBackup",
	"PurgeProject",
	"PurgeSession",
	"PurgeDoc",
	"DocDiscard",
	"TableDiscard",
	"PurgeIssue",
	"PurgeContact",
	"PurgeChannel",
	"Star",
	"View",
	"Emoji",
	"Notice",
	"Follow",
	"UndoSession",
	"UndoGroup",
	"GoBack",
	"ReviewSession",
	"AnswerApproval",
	"ChangeBot",
	"ManagePeople",
	"RemovePerson",
	"Notifications",
	"Preferences",
	"Machine",
	"Channel",
	"AcceptHunk",
	"Dashboard",
	"TurnOnAutomation",
	"MakeAutomationHook",
	"AutomationSecret",
	"PauseAutomations",
	"SetBuiltInRule",
	"RetryRun",
	"StopRun",
	"RunDry",
	"MakeBot",
	"ChatWithBot",
	"Connection",
	"Standing",
	"DesignAgentEditsSeen",
	"Label",
	"LibraryItem",
	"Skill",
	"SharedNote",
] as const
export type PersonOnly = (typeof PERSON_ONLY)[number]

/** Refuses a bot the operation: it is on the person-only list, by its name. */
export const personOnly = (operation: PersonOnly, actor: Actor): void => {
	if (PERSON_ONLY.includes(operation) && actor.kind !== "person") {
		throw refusal("PeopleOnly")
	}
}

/** Says that a thing is for this role, and which of these people to ask. */
export const askWords = (
	needs: "admin" | "owner",
	people: ReadonlyArray<{ readonly name: string; readonly role: Role }>,
): string =>
	`Only ${needs === "owner" ? "an owner" : "an admin"} can do that. Ask ${people
		.filter((each) => hasRole(each.role, needs))
		.slice(0, 3)
		.map(({ name }) => name)
		.join(" or ")}.`

/** Refuses someone whose role is less than this, and says who can: the one check of a role at a record. */
export const roleOnly = (sql: Sql, needs: Role, actor: Actor): void => {
	if (actor.kind === "system") {
		return
	}
	const role = rows(
		sql,
		Schema.Struct({ role: Role }),
		"SELECT role FROM people WHERE email = ? AND state = 'active'",
		emailOf(personFor(actor)),
	)[0]?.role
	if (role !== undefined && hasRole(role, needs)) {
		return
	}
	const everyone = rows(
		sql,
		Schema.Struct({ name: Schema.String, role: Role }),
		"SELECT name, role FROM people WHERE state = 'active' ORDER BY name, email",
	)
	throw refusal(
		"NotYours",
		needs === "viewer" ? undefined : needs === "member" ? LOOKS_ONLY : askWords(needs, everyone),
	)
}

/** A workspace always has an owner: with none, the one here longest is. */
export const keepOwner = (sql: Sql): void =>
	sql.run(
		`UPDATE people SET role = 'owner' WHERE NOT EXISTS (
			SELECT 1 FROM people WHERE state = 'active' AND role = 'owner'
		) AND email = (SELECT email FROM people WHERE state = 'active' ORDER BY joined_at, email LIMIT 1)`,
	)

const SELECT =
	"SELECT email, name, joined_at AS joinedAt, state, invited_by AS invitedBy, invited_at AS invitedAt, role FROM people"

const peopleIn = (
	sql: Sql,
	query: string,
	...values: ReadonlyArray<string>
): ReadonlyArray<Person> =>
	rows(sql, PersonRow, query, ...values).map((row) => ({ ...row, owner: row.role === "owner" }))

/** Those removed whose bots still hold a sign-in: a vault on the agents' host, or a connection. */
const signInsLeft = (sql: Sql) =>
	rows(
		sql,
		Schema.Struct({ email: Schema.String, removedAt: Schema.Int }),
		`SELECT email, removed_at AS removedAt FROM people
		WHERE state = 'removed' AND removed_at IS NOT NULL AND EXISTS (
			SELECT 1 FROM bots b WHERE b.owner = people.email AND (
				EXISTS (SELECT 1 FROM hosted_bots h WHERE h.bot = b.id AND h.vault IS NOT NULL)
				OR EXISTS (SELECT 1 FROM connections c WHERE c.owner = b.id AND c.state != 'disconnected')))
		ORDER BY email`,
	).map(({ email, removedAt }) => ({ email, until: removedAt + LEFT_RESTS }))

export const makePeople = (sql: Sql, beat: () => void) => {
	const change = (statement: string, ...values: ReadonlyArray<Bind>) =>
		sql.atomically(() => {
			if (any(sql, `${statement} RETURNING 1`, ...values)) {
				beat()
			}
		})
	const get = (email: string): Person | undefined =>
		peopleIn(sql, `${SELECT} WHERE email = ?`, emailOf(email))[0]
	const active = (email: string): boolean =>
		any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", emailOf(email))
	/** An invitation nobody took up in 7 days is over. */
	const expire = (at: number) =>
		change(
			`UPDATE people SET state = 'removed', removed_at = ?, invited_by = NULL, invited_at = NULL
			WHERE state = 'invited' AND invited_at <= ?`,
			at,
			at - INVITE_LASTS,
		)

	/** Refuses to take away the only owner: there would be nobody to make another. */
	const anotherOwner = (email: string) => {
		if (
			!any(
				sql,
				"SELECT 1 FROM people WHERE state = 'active' AND role = 'owner' AND email != ?",
				emailOf(email),
			)
		) {
			throw refusal("NotAllowedHere", "A workspace needs an owner: make someone else one first.")
		}
	}

	return {
		/**
		 * Whether this address may join now, by the rule `join` keeps: a
		 * member, an invitation not yet run out, or the first to sign in to a
		 * workspace nobody has joined. Reads only.
		 */
		/** Nobody has joined: the next to join claims the workspace. Reads only. */
		/** Refuses a caller whose role is less than this, read now: for what is asked outside the gate. */
		needs: (role: Role, actor: Actor): void => roleOnly(sql, role, actor),

		/** Whether this address is a member now. Reads only. */
		member: (email: string): boolean => active(email),

		/** Whether this address does work here now: a member, and no viewer. Reads only. */
		works: (email: string): boolean => any(sql, `SELECT 1 WHERE ${DOES_WORK("?")}`, emailOf(email)),

		claiming: (): boolean => !any(sql, "SELECT 1 FROM people WHERE state = 'active'"),

		/**
		 * Whether this address may join: someone invited, or not yet known and either the workspace
		 * is unclaimed or the deployment vouches for them (`vouched`); never someone removed.
		 */
		mayJoin: (email: string, at: number, vouched = false): boolean => {
			const before = get(emailOf(email))
			if (before === undefined) {
				return vouched || !any(sql, "SELECT 1 FROM people WHERE state = 'active'")
			}
			return personLifeOf(before, at)._tag !== "Removed"
		},

		/**
		 * Joins the workspace. A person joins only as themselves, on a screen;
		 * joining again changes nothing and answers with who they already are. Someone nobody
		 * invited joins only to start an unclaimed workspace, or when the deployment vouches for
		 * them (`vouched`: the screen's caller found it so before asking).
		 */
		join: (email: string, name: string, actor: Actor, vouched = false): Person => {
			personOnly("Join", actor)
			const address = emailOf(email)
			if (emailOf(actor.by) !== address) {
				throw refusal("NotYours", "You can only join as yourself.")
			}
			if (!Schema.is(Email)(address) || !Schema.is(PersonName)(name)) {
				throw refusal("BadInput")
			}
			const before = get(address)
			const life = before === undefined ? undefined : personLifeOf(before, actor.at)
			if (before !== undefined && life?._tag === "Member") {
				return before
			}
			if (life?._tag === "Invited") {
				// accepting the invitation: they are a member from now
				change(
					"UPDATE people SET state = 'active', name = ?, joined_at = ?, invited_by = NULL, invited_at = NULL WHERE email = ?",
					name,
					actor.at,
					address,
				)
			} else if (
				before === undefined &&
				(vouched || !any(sql, "SELECT 1 FROM people WHERE state = 'active'"))
			) {
				// nobody is here yet, so the first to sign in starts the workspace and owns it; or the
				// deployment vouches for them, which is how the people of its account join without an invitation
				change(
					"INSERT INTO people (email, name, joined_at, role) VALUES (?, ?, ?, ?)",
					address,
					name,
					actor.at,
					any(sql, "SELECT 1 FROM people WHERE state = 'active'") ? "member" : "owner",
				)
			} else {
				throw refusal("NotInvited")
			}
			const joined = get(address)
			if (joined === undefined) {
				throw refusal("NotFound")
			}
			return joined
		},

		/**
		 * A member names themselves anew, under the same rule a name keeps at Join. Only a member,
		 * only as themselves, and never through a bot; the invited and the removed are refused.
		 */
		rename: (email: string, name: string, actor: Actor): Person => {
			personOnly("Rename", actor)
			const address = emailOf(email)
			if (emailOf(actor.by) !== address) {
				throw refusal("NotYours", "You can only change your own name.")
			}
			const member = get(address)
			if (member?.state !== "active") {
				throw refusal("NotAMember", "Only a member of this workspace can change their name.")
			}
			if (!Schema.is(PersonName)(name)) {
				throw refusal(
					"BadInput",
					"A name needs a letter or more, up to 100, with no space at either end.",
				)
			}
			if (member.name === name) {
				return member
			}
			sql.atomically(() => {
				sql.run("UPDATE people SET name = ? WHERE email = ?", name, address)
				// a bot that lives in kira is told who it acts for, by name: the host hears the new one
				sql.run(
					`UPDATE hosted_bots SET behind = 1, updated_at = MAX(updated_at, ?)
					WHERE bot IN (SELECT id FROM bots WHERE owner = ?)`,
					actor.at,
					address,
				)
				beat()
			})
			return { ...member, name }
		},

		/**
		 * Invites an address: its person becomes a member when they first sign
		 * in, within 7 days, with the role named. Inviting someone removed brings them back the same
		 * way. Only an admin, and only a person; an owner is invited by an owner.
		 */
		invite: (email: string, actor: Actor, role: Role = "member"): Person => {
			personOnly("ManagePeople", actor)
			const address = emailOf(email)
			if (!Schema.is(Email)(address)) {
				throw refusal("BadInput", "That isn't an email address.")
			}
			if (!active(actor.by)) {
				throw refusal("NotAMember")
			}
			roleOnly(sql, role === "owner" ? "owner" : "admin", actor)
			if (active(address)) {
				throw refusal("NameTaken", "They are already a member.")
			}
			change(
				`INSERT INTO people (email, name, joined_at, state, invited_by, invited_at, role) VALUES (?, ?, ?, 'invited', ?, ?, ?)
				ON CONFLICT (email) DO UPDATE SET state = 'invited', invited_by = excluded.invited_by,
					invited_at = excluded.invited_at, removed_at = NULL, role = excluded.role
					WHERE state != 'invited' OR invited_by IS NOT excluded.invited_by OR invited_at IS NOT excluded.invited_at
						OR role IS NOT excluded.role`,
				address,
				address,
				actor.at,
				emailOf(actor.by),
				actor.at,
				role,
			)
			const invited = get(address)
			if (invited === undefined) {
				throw refusal("NotFound")
			}
			return invited
		},

		/** Takes an invitation back before its person has signed in. */
		withdraw: (email: string, actor: Actor): void => {
			personOnly("ManagePeople", actor)
			if (!active(actor.by)) {
				throw refusal("NotAMember")
			}
			const invited = get(email)
			if (invited === undefined || personLifeOf(invited, actor.at)._tag !== "Invited") {
				throw refusal("NotFound", "There is no open invitation for that address.")
			}
			change(
				"UPDATE people SET state = 'removed', removed_at = ?, invited_by = NULL, invited_at = NULL WHERE email = ?",
				actor.at,
				emailOf(email),
			)
		},

		/**
		 * Marks a member removed: they can no longer sign in to this workspace.
		 * Refused for the last member, and for the last owner. What follows from it (their work, their bots) is the
		 * board's `removePerson`.
		 */
		remove: (email: string, actor: Actor): void => {
			personOnly("RemovePerson", actor)
			if (!active(actor.by)) {
				throw refusal("NotAMember")
			}
			if (!active(email)) {
				throw refusal("NotFound", "They aren't a member.")
			}
			// anyone may leave; taking another out is an admin's, and an owner out an owner's
			const owner = get(email)?.role === "owner"
			if (emailOf(actor.by) !== emailOf(email)) {
				roleOnly(sql, owner ? "owner" : "admin", actor)
			}
			if (!any(sql, "SELECT 1 FROM people WHERE state = 'active' AND email != ?", emailOf(email))) {
				throw refusal("LastPerson")
			}
			if (owner) {
				anotherOwner(email)
			}
			change(
				"UPDATE people SET state = 'removed', removed_at = ?, role = 'member' WHERE email = ?",
				actor.at,
				emailOf(email),
			)
		},

		/**
		 * Gives a member another role: an admin's to do, but making or lowering an owner is an
		 * owner's. What a lower role ends is the board's `setRole`.
		 */
		setRole: (email: string, role: Role, actor: Actor): Person => {
			personOnly("ManagePeople", actor)
			const address = emailOf(email)
			const before = get(address)
			if (before?.state !== "active") {
				throw refusal("NotFound", "They aren't a member.")
			}
			roleOnly(sql, role === "owner" || before.role === "owner" ? "owner" : "admin", actor)
			if (before.role === role) {
				return before
			}
			if (before.role === "owner") {
				anotherOwner(address)
			}
			change("UPDATE people SET role = ? WHERE email = ?", role, address)
			return { ...before, role, owner: role === "owner" }
		},

		get,
		/** Where a person is at a moment: see `PersonLife`. Undefined for an address never seen. */
		life: (email: string, at: number): PersonLife | undefined => {
			const found = get(email)
			return found === undefined ? undefined : personLifeOf(found, at)
		},
		/** Whether this address is a member now: not invited, not removed. */
		has: active,
		/** The members, by name. */
		list: (): ReadonlyArray<Person> =>
			peopleIn(sql, `${SELECT} WHERE state = 'active' ORDER BY name, email`),
		/**
		 * Everyone the workspace knows: members, the invited, and the removed,
		 * whose names history still shows.
		 */
		everyone: (at: number): ReadonlyArray<Person> => {
			expire(at)
			const until = new Map(signInsLeft(sql).map((left) => [left.email, left.until]))
			return peopleIn(sql, `${SELECT} ORDER BY name, email`).map((person) => {
				const signInsUntil = until.get(person.email)
				return signInsUntil === undefined ? person : { ...person, signInsUntil }
			})
		},
		/** Those removed whose bots' sign-ins have been kept long enough: the board's `signInsLeft` ends them. */
		signInsDue: (at: number): ReadonlyArray<string> =>
			signInsLeft(sql).flatMap(({ email, until }) => (until <= at ? [email] : [])),
	}
}
export type People = ReturnType<typeof makePeople>
