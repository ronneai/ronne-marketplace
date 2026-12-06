import { identity } from "./0001_identity";
import { auditLog } from "./0002_audit_log";
import { accessTokenPrefix } from "./0003_access_token_prefix";
import { scopes } from "./0004_scopes";
import { submissions } from "./0005_submissions";
import { reviews } from "./0006_reviews";
import { items } from "./0007_items";
import { yankReason } from "./0008_yank_reason";
import { catalogue } from "./0009_catalogue";
import { proposalConflicts } from "./0010_proposal_conflicts";
import { disabledTargets } from "./0011_disabled_targets";
import { usage } from "./0012_usage";
import { instanceSettings } from "./0013_instance_settings";
import { auditLogActionIndex } from "./0014_audit_log_action_index";
import { userNameIndex } from "./0015_user_name_index";
import { submissionsQueueIndexes } from "./0016_submissions_queue_indexes";
import { submissionsAuthorIndexes } from "./0017_submissions_author_indexes";
import { pluginFeeds } from "./0018_plugin_feeds";
import { workspaces } from "./0019_workspaces";
import { workspaceMembers } from "./0020_workspace_members";
import { workspaceAccessRequests } from "./0021_workspace_access_requests";
import { workspaceInNames } from "./0022_workspace_in_names";
import { personalWorkspaces } from "./0023_personal_workspaces";
import { scopeMoves } from "./0024_scope_moves";
import { twoFactor } from "./0025_two_factor";
import { identityProviders } from "./0026_identity_providers";
import { deviceGrants } from "./0027_device_grants";
import { scim } from "./0028_scim";
import { jobs } from "./0029_jobs";
import { erasedAt } from "./0030_erased_at";
import { userErasures } from "./0031_user_erasures";
import { userLocale } from "./0032_user_locale";
import { pinsAndFavorites } from "./0033_pins_and_favorites";
import { userOnboarding } from "./0034_user_onboarding";
import { feedback } from "./0035_feedback";
import { passwordChangeRequired } from "./0036_password_change_required";
import { itemMoves } from "./0037_item_moves";
import { contentScans } from "./0038_content_scans";
import { scanDismissals } from "./0039_scan_dismissals";
import { scanDismissalKind } from "./0040_scan_dismissal_kind";
import { notifications } from "./0041_notifications";
import { notificationWorkspaces } from "./0042_notification_workspaces";
import { auditContext } from "./0043_audit_context";
import { rateLimits } from "./0044_rate_limits";
import { mailOutbox } from "./0045_mail_outbox";
import { selfRegistration } from "./0046_self_registration";
import { accountRules } from "./0047_account_rules";
import { passwordResetFlows } from "./0048_password_reset_flows";
import { gitRepositories } from "./0049_git_repositories";
import { itemImports } from "./0050_item_imports";
import { importSourceListings } from "./0051_import_source_listings";
import { itemImportFingerprints } from "./0052_item_import_fingerprints";
import { searchTexts } from "./0053_search_texts";
import { searchState } from "./0054_search_state";
import { passwordChecks } from "./0055_password_checks";
import { emailChanges } from "./0056_email_changes";
import { emailCodePauses } from "./0057_email_code_pauses";
import type { AppMigration } from "./types";

/**
 * Every migration, in order. A static list rather than reading the folder at runtime, so migrations
 * are included in the Next.js production build and the Docker image. Names are `NNNN_name`.
 */
export const migrations: Record<string, AppMigration> = {
  "0001_identity": identity,
  "0002_audit_log": auditLog,
  "0003_access_token_prefix": accessTokenPrefix,
  "0004_scopes": scopes,
  "0005_submissions": submissions,
  "0006_reviews": reviews,
  "0007_items": items,
  "0008_yank_reason": yankReason,
  "0009_catalogue": catalogue,
  "0010_proposal_conflicts": proposalConflicts,
  "0011_disabled_targets": disabledTargets,
  "0012_usage": usage,
  "0013_instance_settings": instanceSettings,
  "0014_audit_log_action_index": auditLogActionIndex,
  "0015_user_name_index": userNameIndex,
  "0016_submissions_queue_indexes": submissionsQueueIndexes,
  "0017_submissions_author_indexes": submissionsAuthorIndexes,
  "0018_plugin_feeds": pluginFeeds,
  "0019_workspaces": workspaces,
  "0020_workspace_members": workspaceMembers,
  "0021_workspace_access_requests": workspaceAccessRequests,
  "0022_workspace_in_names": workspaceInNames,
  "0023_personal_workspaces": personalWorkspaces,
  "0024_scope_moves": scopeMoves,
  "0025_two_factor": twoFactor,
  "0026_identity_providers": identityProviders,
  "0027_device_grants": deviceGrants,
  "0028_scim": scim,
  "0029_jobs": jobs,
  "0030_erased_at": erasedAt,
  "0031_user_erasures": userErasures,
  "0032_user_locale": userLocale,
  "0033_pins_and_favorites": pinsAndFavorites,
  "0034_user_onboarding": userOnboarding,
  "0035_feedback": feedback,
  "0036_password_change_required": passwordChangeRequired,
  "0037_item_moves": itemMoves,
  "0038_content_scans": contentScans,
  "0039_scan_dismissals": scanDismissals,
  "0040_scan_dismissal_kind": scanDismissalKind,
  "0041_notifications": notifications,
  "0042_notification_workspaces": notificationWorkspaces,
  "0043_audit_context": auditContext,
  "0044_rate_limits": rateLimits,
  "0045_mail_outbox": mailOutbox,
  "0046_self_registration": selfRegistration,
  "0047_account_rules": accountRules,
  "0048_password_reset_flows": passwordResetFlows,
  "0049_git_repositories": gitRepositories,
  "0050_item_imports": itemImports,
  "0051_import_source_listings": importSourceListings,
  "0052_item_import_fingerprints": itemImportFingerprints,
  "0053_search_texts": searchTexts,
  "0054_search_state": searchState,
  "0055_password_checks": passwordChecks,
  "0056_email_changes": emailChanges,
  "0057_email_code_pauses": emailCodePauses,
};
