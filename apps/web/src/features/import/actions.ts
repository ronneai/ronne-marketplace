"use server";

import { errorText } from "@/i18n/errors";
import { GitError } from "@/server/domains/git/exceptions/errors";
import { importItems, previewImport } from "@/server/domains/imports/actions/imports";
import { ImportError } from "@/server/domains/imports/exceptions/errors";
import { SubmissionsError } from "@/server/domains/submissions/exceptions/errors";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import type { ImportPayload, ImportSourceFields, ImportState, LookState } from "./types";

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

/** The errors a person can act on, in their language; anything else is the server's. */
const said = async (error: unknown): Promise<string | null> =>
  error instanceof ImportError || error instanceof GitError || error instanceof SubmissionsError
    ? await errorText(error)
    : null;

/** Looks at a repository (154): what's there, with each item's licence. */
export const lookAtSource = serverAction(
  async (_previous: LookState, form: FormData): Promise<LookState> => {
    const asked: ImportSourceFields = {
      source: text(form, "source"),
      repository: text(form, "repository"),
      ref: text(form, "ref"),
      path: text(form, "path"),
    };
    try {
      const preview = await previewImport(await requestHeaders(), {
        source: asked.repository ? null : asked.source,
        repository: asked.repository || null,
        ref: asked.ref || null,
        path: asked.path || null,
      });
      return { preview, asked };
    } catch (error) {
      const message = await said(error);
      if (message) return { asked, error: message };
      throw error;
    }
  },
);

/** Imports the items chosen (154): a draft each, with any permission note's proof. */
export const importChosen = serverAction(
  async (_previous: ImportState, form: FormData): Promise<ImportState> => {
    const payload = JSON.parse(text(form, "payload") || "{}") as ImportPayload;
    try {
      const items = await Promise.all(
        (payload.items ?? []).map(async (item) => {
          const file = form.get(`proof:${item.key}`);
          const proof =
            file instanceof File && file.size > 0
              ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
              : null;
          return {
            key: item.key,
            name: item.name,
            ...(item.description ? { description: item.description } : {}),
            ...(item.permission ? { permission: { ...item.permission, proof } } : {}),
          };
        }),
      );
      const imported = await importItems(await requestHeaders(), {
        source: payload.repository ? null : payload.source,
        repository: payload.repository || null,
        ref: payload.ref || null,
        path: payload.path || null,
        commit: payload.commit,
        scope: payload.scope,
        items,
      });
      return {
        imported: imported.map((entry) => ({
          name: entry.draft.draft.name,
          draftId: entry.draft.draft.id,
          updated: entry.updated,
        })),
      };
    } catch (error) {
      const message = await said(error);
      if (message) return { error: message };
      throw error;
    }
  },
);
