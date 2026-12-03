/**
 * `@ronneai/rmk/lib` (feature 027): rmk's install pipeline and registry access as functions, with no
 * terminal in them, for the registry MCP server. The `rmk` commands are built on the same code, so
 * the two can't drift.
 */
export { type ApiClient, ApiError, apiClient, joinUrl, rmkVersion } from "./api.js";
export { diskHash, type Plan, type State } from "./apply.js";
export { configDir, readUserConfig } from "./config.js";
export { connectRegistry } from "./connect.js";
export { RmkError } from "./errors.js";
export {
  describeLocalItems,
  discoverLocalItems,
  EXPORT_TOOLS,
  type ExportedItem,
  type ExportPlan,
  type ExportRequest,
  type ExportTool,
  type ExportWarning,
  fetchScopes,
  fromTool,
  type LocalItem,
  type Ownership,
  type PlannedItem,
  planExport,
  type RefusedItem,
  type Scopes,
  type Skipped,
  type SkipReason,
  type SourceTool,
  uploadExport,
} from "./export.js";
export {
  byWorkspace,
  previewText,
  releaseOrder,
  scopeLabel,
  togetherOf,
} from "./export-command.js";
export type { Finding, FindingStatus } from "./export-dependencies.js";
export {
  chooseTargets,
  commitInstall,
  type InstallResult,
  type Prepared,
  places,
  report,
  toolNotes,
} from "./install.js";
export { defaultIo, type Io } from "./io.js";
export { isBehind, type Outdated, outdatedItems } from "./manage.js";
export {
  applyOperation,
  movedItems,
  type Operation,
  type OperationKind,
  type OperationRequest,
  operationFingerprint,
  planOperation,
  projectState,
  removedItems,
} from "./operations.js";
export { type Output, output } from "./output.js";
export { itemPath, matchedInLines, setScopeFilter } from "./registry-commands.js";
export {
  type CheckedDraft,
  orderLine,
  planSubmit,
  type SubmitPlan,
  type SubmitResult,
  sendSubmit,
  submitConsent,
  submitLines,
  togetherLine,
} from "./submit.js";
export { flushAfterCommand } from "./telemetry.js";
export { addUsageHooks } from "./usage-hooks.js";
export {
  fetchWorkspaces,
  WORKSPACES_SINCE,
  type Workspace,
  workspaceLines,
} from "./workspaces.js";
