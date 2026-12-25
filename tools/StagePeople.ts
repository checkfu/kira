import { Config, Effect, Option, Schema } from "effect"

// The people of a local stage, and the setting that says who they are to the worker that answers as
// each of them (tools/As.worker.ts). A deployment has neither. The people: apps/app/scenes/people.ts.

/** Each person's address, by the name they are asked for under. */
const Named = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))
const readNamed = Schema.decodeUnknownOption(Named)

export const STAGE_PEOPLE_KEY = "KIRA_STAGE_PEOPLE"

/** The setting that gives each of these names an address. */
export const peopleSetting = Schema.encodeSync(Named)

/** Who a stack was told its people are: nobody unless it is a local run, whatever was set. */
export const stagePeople = (dev: boolean) =>
	dev ? Config.String(STAGE_PEOPLE_KEY).pipe(Config.withDefault("")) : Effect.succeed("")

/** The names of a machine's own addresses: member.localhost is this machine, wherever it is asked. */
const HERE = ".localhost"

/**
 * The address of the person a request's host names, of those the stage was told of. Only a host
 * under `localhost` names anyone: no deployment is ever asked for by one.
 */
export const personAt = (hostname: string, people: string | undefined): string | undefined => {
	if (!hostname.endsWith(HERE)) {
		return undefined
	}
	const named = Option.getOrUndefined(readNamed(people))
	const who = hostname.slice(0, -HERE.length)
	return named !== undefined && Object.hasOwn(named, who) ? named[who] : undefined
}
