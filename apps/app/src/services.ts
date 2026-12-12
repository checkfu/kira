import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { MachinesOnline, RefreshCode } from "./Code.ts"
import { KiraLayer } from "./Kira.ts"
import { GetDoor } from "./settings/Door.ts"

/** Every service the app's screens ask for, as the browser provides them. */
export const Services = Layer.mergeAll(
	KiraLayer,
	GetDoor.layer,
	RefreshCode.layer,
	MachinesOnline.layer,
).pipe(Layer.provideMerge(FetchHttpClient.layer))
