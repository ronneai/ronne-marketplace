import { isIPv6, type LookupFunction } from "node:net";

/**
 * A lookup that gives the checked addresses whatever DNS says now, so a changed answer can't send
 * the connection elsewhere (136; git, 152). The URL checks resolve the host once; every connection
 * after that goes to those addresses only.
 */
export const pinnedLookup =
  (addresses: readonly string[]): LookupFunction =>
  (_hostname, options, callback) => {
    const all = addresses.map((address) => ({ address, family: isIPv6(address) ? 6 : 4 }));
    const first = all[0];
    if (!first) {
      callback(Object.assign(new Error("no address"), { code: "ENOTFOUND" }), "", 0);
      return;
    }
    if (typeof options === "object" && options.all)
      (callback as unknown as (e: null, a: typeof all) => void)(null, all);
    else callback(null, first.address, first.family);
  };
