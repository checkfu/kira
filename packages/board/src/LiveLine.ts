/**
 * What a page and the workspace's room agree on for the page's live line, the WebSocket at
 * /api/live: the room drops what goes past these, and the page keeps within them.
 */

/** The longest message a page may send; a longer one is dropped unread. */
export const SAID_LIMIT = 300
/** How many points a socket may send in a second; the rest are dropped. */
export const POINTS_A_SECOND = 30
/**
 * The least time between two points a page sends: under the room's limit, so the last point of
 * a gesture is never the one dropped.
 */
export const POINT_GAP_MS = 40
