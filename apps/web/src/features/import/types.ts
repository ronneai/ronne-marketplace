import type { ImportPreview } from "@/server/domains/imports/services/imports";

/** Where the person asked to read from, kept for the import step (154). */
export type ImportSourceFields = {
  source: string;
  repository: string;
  ref: string;
  path: string;
};

/** The look step's answer: what's there, or why not. */
export type LookState = {
  preview?: ImportPreview;
  asked?: ImportSourceFields;
  error?: string;
};

/** The import step's answer: the drafts made or updated, or why not. */
export type ImportState = {
  imported?: { name: string; draftId: string; updated: boolean }[];
  error?: string;
};

/** What the import step posts as `payload` (the proofs ride as files beside it). */
export type ImportPayload = ImportSourceFields & {
  commit: string;
  scope: string;
  items: {
    key: string;
    name: string;
    /** Written by the person when the source gives none (053). */
    description?: string;
    permission?: { from: string; how: string; text: string; url: string; confirmed: boolean };
  }[];
};
