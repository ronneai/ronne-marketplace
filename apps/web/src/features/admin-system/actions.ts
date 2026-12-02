"use server";

import { systemStatus } from "@/server/domains/operations/actions/system";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import { toSystemRead } from "./read";

/** Admin › System's Refresh and its slow refresh (202): root only, and limited per person (109). */
export const readSystemStatus = serverAction(async () =>
  toSystemRead(async () => systemStatus(await requestHeaders())),
);
