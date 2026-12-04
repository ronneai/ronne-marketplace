import { loadConfig } from "../../../config";
import { jobsOff, SCHEDULED_JOBS } from "../../../jobs/scheduler";
import { getStorage } from "../../../storage";
import { exportStatus } from "../../../telemetry/failures";
import { getCurrentUser } from "../../identity/actions/session";
import { oidcPreset } from "../../identity/models/oidc-presets";
import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { kyselyIdentityProviderRepository } from "../../identity/repositories/kysely-identity-provider-repository";
import { MAIL_KEYS, parseLastStatus, parseMailRelays } from "../../mail/models/mail-settings";
import { kyselyOutboxRepository } from "../../mail/repositories/kysely-outbox-repository";
import { storedMailSetup } from "../../mail/services/mail-setup";
import { scanSetupNow } from "../../scans/actions/scans";
import { searchSummaryNow } from "../../search/actions/search";
import { searchEngineNow } from "../../settings/actions/search-engine";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { kyselySystemRepository } from "../repositories/kysely-system-repository";
import { collector } from "../services/probes/collector";
import { readMailApi } from "../services/probes/mail-outbox";
import { oidcProviders } from "../services/probes/oidc";
import { scannerServices } from "../services/probes/scanner";
import { searchEngine } from "../services/probes/search";
import { smtpServer } from "../services/probes/smtp";
import { readDatabase } from "../services/readers/database";
import { readHost } from "../services/readers/host";
import { readInstance } from "../services/readers/instance";
import { readJobs } from "../services/readers/jobs";
import { buildProbeConfig } from "../services/readers/probe-config";
import { createServicesReader } from "../services/readers/services";
import { readStorage } from "../services/readers/storage";
import { createSystemLimiter } from "../services/system-limiter";
import * as service from "../services/system-status";

export type { SystemStatus } from "../models/system-status";

const API_MAIL = ["ses", "mailgun", "postmark", "resend"];

/**
 * The Services panel's reader, kept per process so its 30-second reuse holds across page reads
 * (203). It is built for one app; a different `app` (tests) gets its own.
 */
const servicesReaders = new WeakMap<
  AppAuth,
  () => ReturnType<ReturnType<typeof createServicesReader>>
>();
const servicesReader = (app: AppAuth) => {
  const known = servicesReaders.get(app);
  if (known) return known;
  const settings = kyselySettingsRepository(app.db, app.dialect);
  const config = loadConfig();
  const reader = createServicesReader({
    sources: [scannerServices(), smtpServer(), oidcProviders(), collector(), searchEngine()],
    // Read from Ronne's own configuration and settings only: nothing here comes from a request.
    config: async () => {
      const [mail, scan, providers, search] = await Promise.all([
        storedMailSetup(settings),
        scanSetupNow(app),
        kyselyIdentityProviderRepository(app.db, app.dialect).list(),
        searchEngineNow(app),
      ]);
      return buildProbeConfig({
        scanner: scan.service
          ? { url: scan.service.url, semanticUrl: scan.service.semanticUrl }
          : null,
        providers: providers.map((p) => ({
          id: p.id,
          enabled: p.enabled,
          issuer: String(p.config.issuer ?? ""),
          ...(oidcPreset(p.preset).discoveryUrl === undefined
            ? {}
            : { discoveryUrl: oidcPreset(p.preset).discoveryUrl as string }),
        })),
        mail,
        mailHosts: parseMailRelays(config.mailHosts),
        telemetryStarted: exportStatus().started,
        search: { engine: search.engine, url: search.url, allowedHosts: search.allowedHosts },
      });
    },
    search: () => searchSummaryNow(app),
    database: async () => {
      const started = performance.now();
      await kyselySystemRepository(app.db, app.dialect).serverVersion();
      return Math.max(0, performance.now() - started);
    },
    mailApi: async () => {
      const { transport } = await storedMailSetup(settings);
      if (!API_MAIL.includes(transport)) return null;
      return readMailApi({
        outbox: kyselyOutboxRepository(app.db, app.dialect),
        lastStatus: async () => parseLastStatus((await settings.get(MAIL_KEYS.lastStatus))?.value),
      });
    },
  });
  servicesReaders.set(app, reader);
  return reader;
};

/**
 * Admin › System (202), for root: the page's data, read now. Thin: the service checks the
 * permission and the limit, and reads each panel through its reader.
 */
export const systemStatus = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const repo = kyselySystemRepository(app.db, app.dialect);
  const config = loadConfig();
  return service.systemStatus(
    {
      readers: {
        instance: () => readInstance(),
        host: () => readHost(),
        database: () => readDatabase(repo),
        storage: () => readStorage(getStorage(), repo, config.storagePath),
        jobs: () => readJobs(repo, SCHEDULED_JOBS, jobsOff(config.jobs)),
        services: servicesReader(app),
      },
      limiter: createSystemLimiter(app.rateLimits),
    },
    { user: await getCurrentUser(headers, app) },
  );
};
