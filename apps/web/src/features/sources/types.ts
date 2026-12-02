/** What Refresh answered (201): read again, or why it couldn't try. `at` tells two answers apart. */
export type RefreshState = { done?: boolean; error?: string; at?: number };
