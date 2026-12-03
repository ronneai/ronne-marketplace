import type { ProbeConfig } from "../probes/probe";

/** What the config is built from: Ronne's own configuration and settings, never a request. */
export type ProbeConfigInputs = {
  publicUrl: string | undefined;
  /** The scanner service in use (156): the environment's addresses, else root's. */
  scanner: { url: URL; semanticUrl: URL | null } | null;
  providers: { id: string; enabled: boolean; issuer: string; discoveryUrl?: string }[];
  /** The mail setup as stored, secrets left out. */
  mail: { transport: string; smtpHost: string; smtpPort: string; smtpTls: string };
  /** The operator's `RONNE_MAIL_HOSTS`. */
  mailHosts: ReadonlySet<string>;
  /** `exportStatus().started`: telemetry running, so the collector has a row (101). */
  telemetryStarted: boolean;
};

const PORT = /^\d{1,5}$/;

/** What to probe now (203). A part that isn't set up, or isn't valid, is left out: no row. */
export const buildProbeConfig = (inputs: ProbeConfigInputs): ProbeConfig => {
  const { mail } = inputs;
  const port = PORT.test(mail.smtpPort) ? Number(mail.smtpPort) : 0;
  const tls = mail.smtpTls;
  return {
    publicUrl: inputs.publicUrl,
    scanner: inputs.scanner,
    oidc: inputs.providers
      .filter((p) => p.enabled)
      .map(({ id, issuer, discoveryUrl }) => ({
        id,
        issuer,
        ...(discoveryUrl === undefined ? {} : { discoveryUrl }),
      })),
    mail:
      mail.transport === "smtp" &&
      mail.smtpHost !== "" &&
      port > 0 &&
      port < 65536 &&
      (tls === "tls" || tls === "starttls" || tls === "none")
        ? { host: mail.smtpHost, port, tls, allowedHosts: inputs.mailHosts }
        : null,
    collector: inputs.telemetryStarted,
  };
};
