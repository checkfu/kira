import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CatalogList } from "@kira/board/Catalog"
import { CodeRefused } from "./CodeApi.ts"

/**
 * What the app asks kira's server about the agent service's catalogue of apps, declared once (UIX-11).
 * Refused as Code's calls are (`CodeRefused`). An app's own page is not here: its id may hold
 * slashes, which a path part of this contract does not.
 */

const CatalogGroup = HttpApiGroup.make("catalog").add(
	/** A page of the list, or that the service has no catalogue. */
	HttpApiEndpoint.get("list", "/api/catalog", {
		query: {
			query: Schema.optional(Schema.String),
			page: Schema.optional(Schema.String),
			/** only the apps of this kind, every one of them; a server from before it lists a page */
			kind: Schema.optional(Schema.String),
		},
		success: CatalogList,
		error: CodeRefused,
	}),
)

/** Everything the app asks kira's server about the catalogue that is declared here so far. */
export class CatalogApi extends HttpApi.make("kira-catalog").add(CatalogGroup) {}
