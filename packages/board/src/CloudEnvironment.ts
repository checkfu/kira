import * as Schema from "effect/Schema"

// A project's cloud environment, as the project keeps it: what its sessions' machines have installed
// and how they may reach out. One value, read and written through this schema; the server turns it
// into the agent service's environment (see Checkfu.ts). The limits are the service's own, so what
// the form accepts the service takes.

/** The most packages of each kind, and the longest setup script, in characters. */
export const CLOUD_PACKAGES_MOST = 64
export const CLOUD_SETUP_MOST = 16_384
/** The most hosts a limited network lists. */
export const CLOUD_HOSTS_MOST = 64

/**
 * A package as its manager names it: no spaces and not an option (a name that begins with a dash
 * would be read by the installer as one). An archive file is not a name from the registry.
 */
const PackageName = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(214),
	Schema.isPattern(/^[A-Za-z0-9@][A-Za-z0-9@._+:/=~^<>-]*$/u),
	Schema.makeFilter(
		(name: string) =>
			!/\.(?:tgz|tar|tar\.gz|tar\.bz2|zip|whl|egg)(?:@|\[|==|$)/iu.test(name) ||
			`${name} names an archive file: name a package from the registry`,
	),
)
/** Whether a text is a package's name from its registry: what the form checks a line against. */
export const isPackageName = Schema.is(PackageName)
const Packages = Schema.Array(PackageName).check(Schema.isMaxLength(CLOUD_PACKAGES_MOST))

/** A host a limited network lets through: its exact name, with no wildcard, scheme, path or spaces. */
const Host = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(253),
	Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/u),
)
/** Whether a text is a host's exact name: what the form checks a line against. */
export const isHostName = Schema.is(Host)

/**
 * How its machines reach out:
 * - `Default`: as the agent service's own default policy has it (nothing is asked of it).
 * - `Listed`: only the hosts listed, and the package registries. Narrower than the default.
 */
export const CloudNetwork = Schema.Union([
	Schema.TaggedStruct("Default", {}),
	Schema.TaggedStruct("Listed", {
		hosts: Schema.Array(Host).check(Schema.isMaxLength(CLOUD_HOSTS_MOST)),
	}),
])
export type CloudNetwork = typeof CloudNetwork.Type

/** The machine sizes the service has, with what each is. */
export const CLOUD_SIZES = {
	"standard-1": "1/2 vCPU, 4 GiB of memory",
	"standard-2": "1 vCPU, 6 GiB of memory",
	"standard-3": "2 vCPU, 8 GiB of memory",
	"standard-4": "4 vCPU, 12 GiB of memory",
} as const
export const CloudSize = Schema.Literals(["standard-1", "standard-2", "standard-3", "standard-4"])
export type CloudSize = typeof CloudSize.Type

/** The project's cloud environment. */
export const CloudEnvironment = Schema.Struct({
	apt: Packages,
	npm: Packages,
	pip: Packages,
	/** a bash script run as root each time the machine starts or wakes, after the packages */
	setup: Schema.String.check(Schema.isMaxLength(CLOUD_SETUP_MOST)),
	size: CloudSize,
	/** minutes the machine stays up after its last command before it sleeps: 1 to 60 */
	idleMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 60 })),
	network: CloudNetwork,
	/** whether its sessions' agents may have a browser */
	browser: Schema.Boolean,
})
export type CloudEnvironment = typeof CloudEnvironment.Type

/** What a project has before anyone sets it: nothing installed, the smallest machine, the service's own policy. */
export const NO_CLOUD: CloudEnvironment = {
	apt: [],
	npm: [],
	pip: [],
	setup: "",
	size: "standard-1",
	idleMinutes: 10,
	network: { _tag: "Default" },
	browser: false,
}

/**
 * What a project keeps: the environment as its form set it, and the host's environment made for
 * exactly that. They go in one value so an undo puts back both, never a setting with another's
 * environment.
 */
export const CloudStored = Schema.Struct({
	cloud: CloudEnvironment,
	/** the agent service's environment made from `cloud`: its id */
	env: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
})
export type CloudStored = typeof CloudStored.Type

/** `CloudStored` as the project's one field holds it: JSON text. */
export const CloudText = Schema.fromJsonString(CloudStored)

/**
 * A project's `cloud` field as it reads: none; what it holds; or a value that can not be read (a
 * form of an older or newer make, or damage), which is said so and never taken for none.
 */
export type CloudRead =
	| { readonly _tag: "None" }
	| { readonly _tag: "Set"; readonly stored: CloudStored }
	| { readonly _tag: "Unreadable" }

const readCloud = Schema.decodeUnknownOption(CloudText)
/** Whether a text is a readable `CloudStored`: what a project's `cloud` field may be set to. */
export const isCloudText = (text: string): boolean => readCloud(text)._tag === "Some"
export const cloudOf = (text: string | null | undefined): CloudRead => {
	if (text === null || text === undefined) {
		return { _tag: "None" }
	}
	const read = readCloud(text)
	return read._tag === "Some" ? { _tag: "Set", stored: read.value } : { _tag: "Unreadable" }
}

/** Whether its machines are as they are when nobody chose: their size, and when they sleep. */
export const hasUsualMachine = (cloud: CloudEnvironment): boolean =>
	cloud.size === NO_CLOUD.size && cloud.idleMinutes === NO_CLOUD.idleMinutes

/** The environment with the machine it has where the service takes no choice of one. */
export const withUsualMachine = (cloud: CloudEnvironment): CloudEnvironment => ({
	...cloud,
	size: NO_CLOUD.size,
	idleMinutes: NO_CLOUD.idleMinutes,
})

/**
 * What the service is sent for the environment, as `config`: only what is set. `machine`: whether its
 * release takes a machine's size and sleep; one that doesn't refuses the whole environment for them.
 */
export const configOf = (cloud: CloudEnvironment, machine = true) => ({
	type: "cloud" as const,
	...(cloud.network._tag === "Listed"
		? {
				networking: {
					type: "limited" as const,
					allow_mcp_servers: false,
					allow_package_managers: true,
					allowed_hosts: cloud.network.hosts,
				},
			}
		: {}),
	...(cloud.apt.length + cloud.npm.length + cloud.pip.length === 0
		? {}
		: {
				packages: {
					...(cloud.apt.length === 0 ? {} : { apt: cloud.apt }),
					...(cloud.npm.length === 0 ? {} : { npm: cloud.npm }),
					...(cloud.pip.length === 0 ? {} : { pip: cloud.pip }),
				},
			}),
	...(cloud.setup.trim() === "" ? {} : { setup: { script: cloud.setup } }),
	...(cloud.browser ? { browser: { type: "cloud" as const } } : {}),
	...(machine
		? { machine: { instance_type: cloud.size, idle_timeout_seconds: cloud.idleMinutes * 60 } }
		: {}),
})
