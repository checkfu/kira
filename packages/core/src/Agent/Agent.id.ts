import { identifier } from "@kira/kit/Identifier"
import * as Schema from "effect/Schema"

export const AgentId = Schema.String.pipe(Schema.brand("AgentId")).annotate(identifier)
export type AgentId = typeof AgentId.Type
