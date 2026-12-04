/** The engines a catalogue can be copied to (205). */
const EXTERNAL = ["opensearch", "elasticsearch", "solr"];

/** An address as it's stored: normalised when it parses, as typed otherwise. */
const normalised = (url: string): string => {
  try {
    return new URL(url.trim()).href;
  } catch {
    return url.trim();
  }
};

/**
 * Whether saving would copy the catalogue somewhere it isn't copied now (205): an external engine,
 * and another engine or address than the one saved. Root confirms that first.
 */
export const copiesElsewhere = (
  saved: { engine: string; url: string | null },
  typed: { engine: string; url: string },
): boolean =>
  EXTERNAL.includes(typed.engine) &&
  (typed.engine !== saved.engine || normalised(typed.url) !== (saved.url ?? ""));

/** The host (with its port) an address names, for the confirmation; the text when it doesn't parse. */
export const hostOf = (url: string): string => {
  try {
    return new URL(url.trim()).host;
  } catch {
    return url.trim();
  }
};
