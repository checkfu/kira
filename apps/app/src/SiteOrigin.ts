/** Where this app is served: what its own addresses begin with, written whole. "" outside a browser. */
export const siteOrigin = () => (typeof location === "undefined" ? "" : location.origin)
