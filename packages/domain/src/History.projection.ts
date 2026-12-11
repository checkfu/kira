import { KiraLists } from "./Kira.apps.ts"

/**
 * History over every record in the model (spec §5 Reading), made by the core
 * from the apps' list: a new app is in History by being in the list.
 */
export const History = KiraLists.History

/** Writes each event's rows through the HistoryStore, then tells the pulse room. */
export const HistoryLive = KiraLists.HistoryLive
