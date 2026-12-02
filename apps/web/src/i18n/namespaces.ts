import type account from "../../messages/en/account.json";
import type admin from "../../messages/en/admin.json";
import type adminSystem from "../../messages/en/adminSystem.json";
import type auth from "../../messages/en/auth.json";
import type author from "../../messages/en/author.json";
import type catalogue from "../../messages/en/catalogue.json";
import type common from "../../messages/en/common.json";
import type errors from "../../messages/en/errors.json";
import type feedback from "../../messages/en/feedback.json";
import type help from "../../messages/en/help.json";
import type home from "../../messages/en/home.json";
import type item from "../../messages/en/item.json";
import type mail from "../../messages/en/mail.json";
import type notifications from "../../messages/en/notifications.json";
import type shell from "../../messages/en/shell.json";
import type shelves from "../../messages/en/shelves.json";
import type types from "../../messages/en/types.json";
import type workspaces from "../../messages/en/workspaces.json";

/**
 * The message files (feature 129): `messages/<locale>/<namespace>.json`, one file per area of the
 * app, English the source of every text. A new area adds its file in all three languages and a line
 * here; the parity test fails until they all agree.
 */
export const NAMESPACES = [
  "common",
  "shell",
  "account",
  "auth",
  "errors",
  "admin",
  "adminSystem",
  "home",
  "types",
  "catalogue",
  "item",
  "workspaces",
  "help",
  "shelves",
  "feedback",
  "author",
  "notifications",
  "mail",
] as const;
export type Namespace = (typeof NAMESPACES)[number];

/** The shape of the messages, taken from the English files, so a wrong key fails the typecheck. */
export type Messages = {
  common: typeof common;
  shell: typeof shell;
  account: typeof account;
  auth: typeof auth;
  errors: typeof errors;
  admin: typeof admin;
  adminSystem: typeof adminSystem;
  home: typeof home;
  types: typeof types;
  catalogue: typeof catalogue;
  item: typeof item;
  workspaces: typeof workspaces;
  help: typeof help;
  shelves: typeof shelves;
  feedback: typeof feedback;
  author: typeof author;
  notifications: typeof notifications;
  /** The emails (189): rendered on the server only, never sent to the browser. */
  mail: typeof mail;
};
