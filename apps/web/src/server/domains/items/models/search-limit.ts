import type { Limit } from "../../../rate-limit/rate-limiter";

/**
 * Searches with words one person may make in a minute (210): the catalogue page, the API, `rmk`
 * and the MCP server count together, in 109's limiter, shared by every replica. Browsing and
 * filtering without words aren't searches and never count.
 */
export const SEARCH_PERSON_LIMIT: Limit = { name: "search-person", max: 60, windowMs: 60_000 };
