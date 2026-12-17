import { nextWaited, waitedBetween } from "./ApprovalsWaiting.ts"
import { DATES_EVERY, DATES_FROM, comeBetween, dateKey, nextCome } from "./AutomationDates.ts"
import { Definition, conditionsOf, holdsAll } from "./AutomationDefinition.ts"
import type { Trigger } from "./AutomationDefinition.ts"
import { EVENT_RECORDS, heardOn, isOn } from "./AutomationEvents.ts"
import { couldHold, watchesInside } from "./AutomationHere.ts"
import type { AutomationsOnRecord, RunOn } from "./AutomationHere.ts"
import {
	BODY_SAME_WITHIN,
	HOOK_OVERLAP,
	LATEST_FROM,
	QUEUE,
	QUEUE_EVERY,
} from "./AutomationRunTypes.ts"
import type { Admitted, Delivery, Happened } from "./AutomationRunTypes.ts"
import { MISSED_AFTER, onceCronOf } from "./BotTasks.ts"
import { nextSlot, parseCron } from "./Cron.ts"
import type { Line } from "./Notices.ts"
import { RECORD_VIEWS, compileIds } from "./Questions.ts"
import { any, rows } from "./Sql.ts"
import { afterRules, rulesKept } from "./TriageOrder.ts"
import { Schema } from "effect"
import { AUTOMATIONS, chainTo } from "./AutomationRecord.ts"
import type { AutomationsCore } from "./AutomationsCore.ts"

export const automationsAdmitting = (core: AutomationsCore) => {
	const {
		existing,
		scheduled,
		matchingNow,
		queues,
		dated,
		waitingOn,
		rowOf,
		projectOf,
		startedBy,
		version,
		admit,
		paused,
		listeningTo,
		runsOf,
		heardOf,
		eventBody,
		queueBody,
		matchLine,
		matchHappened,
		admitHappened,
		sql,
		records,
		whose,
	} = core
	/** The live version's schedule trigger, once it is read back: what its once and catch-up say. */
	const scheduleOf = (id: string): Extract<Trigger, { readonly kind: "schedule" }> | undefined => {
		const live = existing(id).live
		const trigger = live === null ? undefined : version(id, live)?.definition.trigger
		return trigger !== undefined && trigger.kind === "schedule" ? trigger : undefined
	}

	return {
		admit,

		/**
		 * How many records the queue of a version matches now that it never matched before: what
		 * turning it on would start, if the person works the backlog. Null for a version with no queue.
		 */
		queueMatching: (id: string, number: number, at: number): number | null => {
			const trigger = version(id, number)?.definition.trigger
			return trigger?.kind === "queue" ? matchingNow(id, trigger, at).length : null
		},

		/**
		 * The automations that are on and are for this record: run by hand on one of its type, or
		 * started by what happens to it or, for a channel or a table, in it. A queue counts while the
		 * record is in it. One in a direct conversation, or gone, has none.
		 */
		onRecord: (on: RunOn, id: string, at: number): AutomationsOnRecord => {
			const record = rowOf(on, id)
			const { type } = EVENT_RECORDS[on]
			if (record === undefined || !isOn(on, record) || !heardOf(type, id)) {
				return { runs: [], watches: [] }
			}
			const project = projectOf(type, id)
			const watching = ({ trigger }: Definition): boolean => {
				if (trigger.kind === "queue") {
					if (RECORD_VIEWS[trigger.view] !== on) {
						return false
					}
					const { query, binds } = compileIds(trigger.view, trigger.filters, at)
					return any(sql, `SELECT 1 FROM (${query}) WHERE id = ?`, ...binds, id)
				}
				if (trigger.kind !== "event" && trigger.kind !== "date") {
					return false
				}
				const conditions = conditionsOf(trigger)
				return (
					(trigger.project === undefined || trigger.project === project) &&
					(watchesInside(on, id, trigger, conditions) ||
						(EVENT_RECORDS[trigger.on].type === type &&
							isOn(trigger.on, record) &&
							couldHold(conditions, record)))
				)
			}
			const live = rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					title: Schema.String,
					definition: Schema.fromJsonString(Definition),
				}),
				`SELECT automations.id, automations.title, automation_versions.definition FROM automations
				JOIN automation_versions ON automation_versions.automation = automations.id
					AND automation_versions.number = automations.live
				WHERE automations.turned_on = 1 AND automations.archived = 0
				ORDER BY automations.title, automations.id`,
			)
			const named = (those: typeof live) => those.map(({ id, title }) => ({ id, title }))
			return {
				runs: named(
					live.filter(
						({ definition: { trigger } }) => trigger.kind === "manual" && trigger.on === on,
					),
				),
				watches: named(live.filter(({ definition }) => watching(definition))),
			}
		},

		/**
		 * Which of these event triggers a change in history is one for, as the automations match them
		 * (the same events, conditions, project and rules about direct conversations), making no run.
		 * `words` is what the record says, as a run is given it; `outside`, whether any of it was
		 * written from outside. A bot's watch listens with this (BotWatches.ts).
		 */
		matching: (
			line: Line,
			listening: ReadonlyArray<ReturnType<typeof listeningTo>[number]>,
		): ReadonlyArray<{
			readonly id: string
			readonly words: string
			readonly outside: boolean
		}> => {
			const [heardAs] = heardOn(line.type)
			if (
				heardAs === undefined ||
				line.actor.by === AUTOMATIONS ||
				(line.type !== "code_session" && !heardOf(line.type, line.record))
			) {
				return []
			}
			const outside =
				line.actor.outside === true ||
				records.outsideAmong(line.type, [line.record]).has(line.record)
			return matchLine(line, listening, heardAs).map(({ id, trigger, seen }) => ({
				id,
				outside,
				words: eventBody(
					{ type: trigger.on, field: line.field, was: line.was, actor: line.actor },
					seen,
				),
			}))
		},

		/** The same for something that happened to a thing and is no line of its history. */
		matchingHappened: (
			it: Happened,
			listening: ReadonlyArray<ReturnType<typeof listeningTo>[number]>,
		): ReadonlyArray<{
			readonly id: string
			readonly words: string
			readonly outside: boolean
		}> => {
			const { matched, record, outside } = matchHappened(it, listening)
			return matched.map(({ id, trigger }) => ({
				id,
				outside,
				words: eventBody(
					{
						type: trigger.on,
						field: it.event,
						actor: it.actor,
						...(it.about === undefined ? {} : { about: it.about }),
						...(it.within === undefined ? {} : { within: it.within }),
					},
					record,
				),
			}))
		},

		/**
		 * A change in Kira, as its line in history: each automation that is on and listens for it
		 * gets a trigger, keyed by the change, so a line told twice starts one run. A project is
		 * matched against the record's project of record; field values against the record as it
		 * now stands. Kira's own admitting is never a trigger.
		 */
		heard: (line: Line): ReadonlyArray<Admitted> => {
			const [heardAs] = heardOn(line.type)
			if (line.actor.by === AUTOMATIONS) {
				return []
			}
			// what is said in a direct conversation is its members' alone: no automation hears it,
			// nor is asked to look again because of it. No event is on a coding session yet, but a
			// queue of them is asked again as they change.
			if (line.type !== "code_session" && !heardOf(line.type, line.record)) {
				return []
			}
			// a queue naming this type is asked again, at most once a minute
			for (const each of queues()) {
				if (each.due === null && each.queue.on.some((type) => type === line.type)) {
					sql.run(
						"UPDATE automations SET queue_due = MAX(?, COALESCE(queue_asked, 0) + ?) WHERE id = ?",
						line.actor.at,
						QUEUE_EVERY,
						each.id,
					)
				}
			}
			if (heardAs === undefined) {
				return []
			}
			const listening = listeningTo(line.type)
			if (listening.length === 0) {
				return []
			}
			const chains = runsOf(line.actor, line.actor.at, "in_flight")
			const matched = matchLine(line, listening, heardAs)
			// a new issue goes through Triage's rules in their order, and stops at the first that says so
			const running =
				line.type === "issue" && line.field === "created"
					? afterRules(matched, rulesKept(sql))
					: matched
			// the run is given the record's words: any written from outside mark it, whoever made this change
			const outside =
				line.actor.outside === true ||
				(running.length > 0 && records.outsideAmong(line.type, [line.record]).has(line.record))
			return running.map(({ id, trigger, seen }) =>
				admit(
					id,
					{
						// one run for each change: an ask that writes several fields of a record at
						// once writes them all at the same moment
						key: `event:${line.type}:${line.record}:${line.actor.at}`,
						// SEEN: a run on a new bug had no title or key to reply to
						input: eventBody(
							{ type: trigger.on, field: line.field, was: line.was, actor: line.actor },
							seen,
						),
						cause: { kind: "event", type: trigger.on, record: line.record, field: line.field },
						outside,
						before: chainTo(id, chains),
					},
					line.actor.at,
				),
			)
		},

		/**
		 * Something that happened to a thing and is no line of its history (see `Happening`): each
		 * automation that is on and waits for it gets a trigger, under the key it is told with, so one
		 * told twice starts one run. What it says beside the record, such as which check failed, is
		 * read by the conditions and given to the run.
		 */
		happened: (it: Happened): ReadonlyArray<Admitted> =>
			admitHappened(
				it,
				listeningTo(it.on).filter(
					({ trigger }) => trigger.when?.kind === "happens" && trigger.when.event === it.event,
				),
				it.actor.at,
			),

		/** When an open ask will next have waited as long as an automation that is on says; null with none. */
		nextWaiting: (now: number): number | null =>
			paused()
				? null
				: waitingOn().reduce<number | null>((soonest, { minutes, looked, full }) => {
						const come = nextWaited(sql, minutes, looked)
						if (come === null) {
							return soonest
						}
						const due = full ? Math.max(come, now + DATES_EVERY) : come
						return soonest === null ? due : Math.min(soonest, due)
					}, null),

		/**
		 * Each ask for a yes that had waited as long as an automation says since it last looked, and is
		 * open still, starts one run of it. One answered before this is no longer open. It stops short
		 * of the waiting cap rather than drop one, and goes on from there the next time.
		 */
		tendWaiting: (now: number): ReadonlyArray<Admitted> =>
			paused() || whose.askWaiting === undefined
				? []
				: waitingOn().flatMap(({ id, trigger, minutes, looked, most }) => {
						const admitted: Array<Admitted> = []
						let upToHere = now
						for (const { approval, moment } of waitedBetween(sql, minutes, looked, now)) {
							if (any(sql, "SELECT 1 FROM automations WHERE id = ? AND waiting >= ?", id, most)) {
								upToHere = moment - 1
								break
							}
							const { turnedOnBy, createdBy } = existing(id)
							const it = whose.askWaiting?.(approval, turnedOnBy ?? createdBy)
							admitted.push(...(it === undefined ? [] : admitHappened(it, [{ id, trigger }], now)))
						}
						sql.run("UPDATE automations SET last_slot = ? WHERE id = ?", upToHere, id)
						return admitted
					}),

		/** When a queue is next to be asked; null with none waiting to be. */
		nextQueue: (): number | null =>
			queues().reduce<number | null>(
				(soonest, each) =>
					each.due === null ? soonest : soonest === null ? each.due : Math.min(soonest, each.due),
				null,
			),

		/**
		 * Each queue whose time has come is asked: each record it matches that it never matched
		 * before starts one run. It stops short of the waiting cap rather than drop a match, and is
		 * asked again in a minute for the rest. While automations are paused, none is asked.
		 */
		tendQueues: (now: number): ReadonlyArray<Admitted> => {
			if (paused()) {
				return []
			}
			return queues().flatMap((each) => {
				if (each.due === null || each.due > now) {
					return []
				}
				const { query, binds } = compileIds(each.queue.view, each.queue.filters, now)
				const matched = rows(sql, Schema.Struct({ id: Schema.String }), query, ...binds)
				sql.run(
					"UPDATE automations SET queue_asked = ?, queue_due = NULL WHERE id = ?",
					now,
					each.id,
				)
				const admitted: Array<Admitted> = []
				for (const { id: record } of matched) {
					const key = `${QUEUE}${record}`
					if (
						any(
							sql,
							"SELECT 1 FROM automation_triggers WHERE automation = ? AND key = ?",
							each.id,
							key,
						)
					) {
						continue
					}
					if (
						any(sql, "SELECT 1 FROM automations WHERE id = ? AND waiting >= ?", each.id, each.most)
					) {
						sql.run("UPDATE automations SET queue_due = ? WHERE id = ?", now + QUEUE_EVERY, each.id)
						break
					}
					admitted.push(
						admit(
							each.id,
							{
								key,
								cause: {
									kind: "event",
									type: RECORD_VIEWS[each.queue.view],
									record,
									field: "queue",
								},
								input: queueBody(each.queue.view, record),
								// its words go to the run: any written from outside mark it so
								outside: records.outsideAmong(RECORD_VIEWS[each.queue.view], [record]).has(record),
							},
							now,
						),
					)
				}
				return admitted
			})
		},

		/**
		 * When a date next comes for any automation that is on; null with none ahead, or while they
		 * are paused. One is looked at once a minute at most, and one whose runs waiting are at their
		 * most is looked at again in a minute, or as soon as one of them starts.
		 */
		nextDate: (now: number): number | null =>
			paused()
				? null
				: dated().reduce<number | null>((soonest, each) => {
						const come = nextCome(sql, each.trigger, Math.max(each.looked, now - DATES_FROM))
						if (come === null) {
							return soonest
						}
						const due = each.full
							? Math.max(come, now + DATES_EVERY)
							: Math.max(come, each.looked + DATES_EVERY)
						return soonest === null ? due : Math.min(soonest, due)
					}, null),

		/**
		 * Each date that came since it was last looked at starts one run for its record, if the record
		 * holds its conditions now. One missed by more than two days is left. It stops short of the
		 * waiting cap rather than drop one, and goes on from there the next time.
		 */
		tendDates: (now: number): ReadonlyArray<Admitted> => {
			if (paused()) {
				return []
			}
			return dated().flatMap(({ id, trigger, looked, most }) => {
				const admitted: Array<Admitted> = []
				// looked all the way to now, unless it stops at the cap
				let upToHere = now
				for (const come of comeBetween(sql, trigger, Math.max(looked, now - DATES_FROM), now)) {
					if (trigger.project !== undefined && trigger.project !== projectOf(trigger.on, come.id)) {
						continue
					}
					const record = rowOf(trigger.on, come.id)
					if (!holdsAll(trigger, record)) {
						continue
					}
					const key = dateKey(trigger, come)
					// several records share a moment: one already admitted is passed over next time
					if (
						any(sql, "SELECT 1 FROM automation_triggers WHERE automation = ? AND key = ?", id, key)
					) {
						continue
					}
					if (any(sql, "SELECT 1 FROM automations WHERE id = ? AND waiting >= ?", id, most)) {
						upToHere = come.moment - 1
						break
					}
					admitted.push(
						admit(
							id,
							{
								key,
								input: eventBody({ type: trigger.on, field: trigger.field }, record),
								cause: { kind: "date", type: trigger.on, record: come.id, field: trigger.field },
								// its words go to the run: any written from outside mark it so
								outside: records.outsideAmong(trigger.on, [come.id]).has(come.id),
							},
							now,
						),
					)
				}
				sql.run("UPDATE automations SET last_slot = ? WHERE id = ?", upToHere, id)
				return admitted
			})
		},

		/** When the next schedule slot of any automation that is on falls; null with none. */
		nextScheduled: (): number | null =>
			scheduled().reduce<number | null>((soonest, each) => {
				const schedule = scheduleOf(each.id)
				// a once automation's slots are its one moment's, whatever line was given beside it
				const cron =
					schedule === undefined || schedule.once === null
						? each.cron
						: parseCron(onceCronOf(schedule.once, each.timezone))
				if (cron === undefined) {
					return soonest
				}
				const due = nextSlot(cron, each.timezone, each.lastSlot)
				return due === undefined ? soonest : soonest === null ? due : Math.min(soonest, due)
			}, null),

		/**
		 * Each schedule whose slot has come gets a trigger for its latest slot by now. A once
		 * automation's slot is its moment, however late it is come round to, and once it is spent
		 * the automation turns itself off. A repeating one's slot missed while nothing was awake is
		 * never caught up: it is marked taken and dropped, unless the version says a missed slot
		 * runs late (`catchUp`), and then it runs once, however late.
		 */
		tendSchedules: (now: number): ReadonlyArray<Admitted> =>
			scheduled().flatMap((each) => {
				const schedule = scheduleOf(each.id)
				if (schedule === undefined) {
					return []
				}
				const cron =
					schedule.once === null
						? each.cron
						: parseCron(onceCronOf(schedule.once, schedule.timezone))
				if (cron === undefined) {
					return []
				}
				// looked for no further back than two days, unless the line has no slot in there at all:
				// a once whose moment is older, or one that rarely comes round, is looked for from the
				// last slot taken
				const soon = nextSlot(cron, each.timezone, Math.max(each.lastSlot, now - LATEST_FROM))
				const first =
					soon !== undefined && soon <= now ? soon : nextSlot(cron, each.timezone, each.lastSlot)
				if (first === undefined || first > now) {
					return []
				}
				let slot = first
				for (
					let next = nextSlot(cron, each.timezone, slot);
					next !== undefined && next <= now;
				) {
					slot = next
					next = nextSlot(cron, each.timezone, slot)
				}
				if (schedule.once === null && schedule.catchUp !== true && now - slot > MISSED_AFTER) {
					sql.atomically(() => {
						// the missed slots are marked taken, so none of them is asked for again
						sql.run("UPDATE automations SET last_slot = ? WHERE id = ?", slot, each.id)
						sql.run(
							"INSERT INTO automation_triggers (automation, key, outcome, why, at) VALUES (?, ?, 'dropped', ?, ?)",
							each.id,
							`slot:${new Date(slot).toISOString()}`,
							"It missed its slot while nothing was awake.",
							now,
						)
					})
					return []
				}
				const admitted = admit(
					each.id,
					{
						key: `slot:${new Date(slot).toISOString()}`,
						cause: { kind: "schedule", slot },
						outside: false,
					},
					now,
				)
				// its one moment spent, a once automation is off, whatever came of the run
				if (schedule.once !== null && admitted.outcome !== "off") {
					sql.run("UPDATE automations SET turned_on = 0 WHERE id = ?", each.id)
				}
				return [admitted]
			}),

		/**
		 * A delivery to its address, already checked: a trigger keyed by the delivery, marked
		 * outside, carrying what was delivered. One the sender named is the same delivery for as
		 * long as triggers are kept; one known only by what it carried, for BODY_SAME_WITHIN, since
		 * the same words much later are a new thing that happened. While it is off, nothing is
		 * recorded.
		 */
		delivered: (id: string, delivery: Delivery, input: string, at: number): Admitted =>
			startedBy(id, "webhook")
				? admit(
						id,
						{
							// the keys kept before deliveries had a type: a trigger from then still matches
							key:
								delivery._tag === "Named"
									? `webhook:key:${delivery.key}`
									: `webhook:body:${delivery.digest}`,
							cause: { kind: "webhook" },
							outside: true,
							input,
							...(delivery._tag === "Carried" ? { sameWithin: BODY_SAME_WITHIN } : {}),
						},
						at,
					)
				: { outcome: "off" },

		/**
		 * The automation an email address is for, by the digest of its secret: on, started by email,
		 * and its address the newest or one just retired. The digest is found, not compared: what a
		 * sender could learn from how long it takes is of a digest, which says nothing of the secret.
		 */
		mailedTo: (digest: string, at: number): string | undefined =>
			rows(
				sql,
				Schema.Struct({ automation: Schema.String }),
				`SELECT automation FROM automation_hooks
				WHERE secret_digest = ? AND (retired_at IS NULL OR retired_at > ?)`,
				digest,
				at - HOOK_OVERLAP,
			)
				.map((row) => row.automation)
				.find((id) => {
					const automation = existing(id)
					return (
						automation.on &&
						automation.live !== null &&
						version(id, automation.live)?.definition.trigger.kind === "email"
					)
				}),

		/**
		 * An email to its address, already found to be its own: a trigger marked outside, carrying
		 * what the email said. One email is one trigger however many times it is sent on: it is known
		 * by its Message-ID, or by what it carried when it has none.
		 */
		mailed: (id: string, delivery: Delivery, input: string, at: number): Admitted =>
			startedBy(id, "email")
				? admit(
						id,
						{
							key:
								delivery._tag === "Named"
									? `email:key:${delivery.key}`
									: `email:body:${delivery.digest}`,
							cause: { kind: "email" },
							outside: true,
							input,
							...(delivery._tag === "Carried" ? { sameWithin: BODY_SAME_WITHIN } : {}),
						},
						at,
					)
				: { outcome: "off" },
	}
}
