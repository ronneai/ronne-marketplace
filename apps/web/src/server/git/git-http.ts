import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { GitHttpRequest, GitHttpResponse, HttpClient } from "isomorphic-git";
import { pinnedLookup } from "../net/pinned-lookup";
import { GitRemoteError } from "./git-remote";

/**
 * Where Ronne's git client may connect (152): the repository's URL as checked, the addresses its
 * host resolved to when it was checked (null: an operator's host, resolved by the system), and
 * the credential, sent only to the URL's origin.
 */
export type GitTarget = {
  url: URL;
  addresses: readonly string[] | null;
  credential: { username: string; token: string } | null;
};

export type GitHttpOptions = {
  /** How long a request may go without a byte, either way. */
  idleTimeoutMs?: number;
  /** The most bytes all the answers of one remote may hold together (154's limit is 50 MiB). */
  maxBytes?: number;
};

export const GIT_IDLE_TIMEOUT_MS = 30_000;
export const GIT_MAX_BYTES = 50 * 1024 * 1024;
/** Redirects within the origin (a renamed repository), at most this many for one request. */
const MAX_REDIRECTS = 3;

const flatHeaders = (headers: IncomingHttpHeaders): Record<string, string> => {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers))
    if (value !== undefined) flat[name] = Array.isArray(value) ? value.join(", ") : value;
  return flat;
};

/** The body isomorphic-git sends (a push's pack), gathered: a redirect can't replay a stream. */
const readBody = async (body: GitHttpRequest["body"]): Promise<Buffer | null> => {
  if (!body) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
};

const basicAuth = (credential: NonNullable<GitTarget["credential"]>) =>
  `Basic ${Buffer.from(`${credential.username}:${credential.token}`).toString("base64")}`;

/**
 * The HTTP client isomorphic-git uses for one repository (152). It connects only to the checked
 * addresses, adds the credential itself and only on requests to the repository's origin, refuses a
 * request or a redirect to any other origin, follows a few redirects within the origin, and stops
 * an answer that runs past the byte limit or goes quiet. isomorphic-git never sees the token.
 */
export const gitHttp = (target: GitTarget, options: GitHttpOptions = {}): HttpClient => {
  const idleTimeoutMs = options.idleTimeoutMs ?? GIT_IDLE_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? GIT_MAX_BYTES;
  const origin = target.url.origin;
  let received = 0;

  const send = (url: URL, method: string, headers: Record<string, string>, body: Buffer | null) =>
    new Promise<IncomingMessage>((resolve, reject) => {
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
        url,
        {
          method,
          headers: body ? { ...headers, "content-length": String(body.length) } : headers,
          ...(target.addresses ? { lookup: pinnedLookup(target.addresses) } : {}),
        },
        resolve,
      );
      request.setTimeout(idleTimeoutMs, () =>
        request.destroy(new GitRemoteError("unreachable", "timed out")),
      );
      request.on("error", (error) =>
        reject(
          error instanceof GitRemoteError
            ? error
            : new GitRemoteError("unreachable", error.message),
        ),
      );
      request.end(body ?? undefined);
    });

  // The answer's body, counted against the byte limit as it's read.
  const counted = (response: IncomingMessage): AsyncIterableIterator<Uint8Array> => {
    response.setTimeout(idleTimeoutMs, () =>
      response.destroy(new GitRemoteError("unreachable", "timed out")),
    );
    const chunks = response[Symbol.asyncIterator]();
    const iterator: AsyncIterableIterator<Uint8Array> = {
      next: async () => {
        const step = await chunks.next();
        if (step.done) return { done: true, value: undefined };
        received += (step.value as Buffer).length;
        if (received > maxBytes) {
          response.destroy();
          throw new GitRemoteError("too large", `more than ${maxBytes} bytes`);
        }
        return { done: false, value: step.value as Uint8Array };
      },
      return: async () => {
        response.destroy();
        return { done: true, value: undefined };
      },
      [Symbol.asyncIterator]: () => iterator,
    };
    return iterator;
  };

  const request = async ({
    url,
    method = "GET",
    headers = {},
    body,
  }: GitHttpRequest): Promise<GitHttpResponse> => {
    let current = new URL(url);
    if (current.origin !== origin)
      throw new GitRemoteError("other origin", `refused a request to ${current.origin}`);
    // Whatever isomorphic-git set, the credential is this client's to add.
    const sent: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers))
      if (name.toLowerCase() !== "authorization") sent[name] = value;
    if (target.credential) sent.authorization = basicAuth(target.credential);
    const payload = await readBody(body);
    for (let redirects = 0; ; redirects++) {
      const response = await send(current, method, sent, payload);
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (status >= 300 && status < 400 && location) {
        response.resume();
        const next = new URL(location, current);
        if (next.origin !== origin)
          throw new GitRemoteError("other origin", `refused a redirect to ${next.origin}`);
        if (redirects >= MAX_REDIRECTS) throw new GitRemoteError("protocol", "too many redirects");
        current = next;
        continue;
      }
      return {
        url: current.href,
        method,
        statusCode: status,
        statusMessage: response.statusMessage ?? "",
        headers: flatHeaders(response.headers),
        body: counted(response),
      };
    }
  };

  return { request };
};
