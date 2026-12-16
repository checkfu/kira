/**
 * The shapes of the door: what its tools take and answer, and the table of
 * commands `act` runs. `Door.ts` answers them over a board.
 *
 * The door is what an agent connected over MCP can ask and do: the same
 * few tools however many commands there are. Bots name things as people do: an issue by its key (KIR-12), a
 * project by its name, a person by "me", an email or a name. The door finds
 * the record, fills in `was` from it when the agent leaves it out, and
 * answers in plain fields.
 *
 * This file is the door's answers, over a board. The MCP tools that carry
 * them are in the server.
 */
export * from "./DoorSchemasReads.ts"
export * from "./DoorSchemasAbout.ts"
export * from "./DoorSchemasActs.ts"
export * from "./DoorSchemasLines.ts"
