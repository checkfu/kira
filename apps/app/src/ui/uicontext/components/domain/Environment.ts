import { Schema } from "effect"

// Where a coding session runs: an environment is a repository set up to run an agent (its setup,
// its variables), in the cloud or on one of the person's own devices. A session may start with no
// environment when it only talks. No host.

/** Where the environment's machine is: a sandbox in the cloud, or a device the person registered. */
export const RunLocation = /* @__PURE__ */ Schema.Literals(["cloud", "device"])
export type RunLocation = typeof RunLocation.Type

/** A computer a person registered to run agents on: "Studio Mac mini". */
export const Device = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** reachable now; an offline device keeps its environments but can't start a session */
	online: Schema.Boolean,
})
export type Device = typeof Device.Type

/** A repository set up to run an agent in. */
export const Environment = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** what the person calls it; the repository's name when they didn't name it */
	name: Schema.String,
	/** the repository it checks out: "fieldwork/web" */
	repo: Schema.String,
	location: RunLocation,
	/** the device it runs on, when `location` is "device" */
	device: Schema.optional(Schema.String),
	/** being set up (its setup is still running), or its last setup failed */
	state: Schema.optional(Schema.Literals(["ready", "setting_up", "failed"])),
})
export type Environment = typeof Environment.Type

/** Why a session can't start in this environment now, or null. */
export const environmentBlock = (
	env: Environment,
	devices: ReadonlyArray<Device>,
): "setting_up" | "failed" | "offline" | null =>
	env.state === "setting_up"
		? "setting_up"
		: env.state === "failed"
			? "failed"
			: env.location === "device" && devices.find((d) => d.id === env.device)?.online !== true
				? "offline"
				: null
