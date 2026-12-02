import { useFormatter, useTranslations } from "next-intl";
import { bytesIn, uptimeParts } from "./format";

/** The page's figures in the reader's language: byte units, durations and numbers (202). */
export const useSystemFormat = () => {
  const t = useTranslations("adminSystem");
  const format = useFormatter();
  const number = (value: number, digits = 1) =>
    format.number(value, { maximumFractionDigits: digits });
  const bytes = (count: number) => {
    const { value, unit } = bytesIn(count);
    return t(`units.${unit}`, { value: number(value, unit === "B" ? 0 : 1) });
  };
  const uptime = (seconds: number) => {
    const parts = uptimeParts(seconds);
    switch (parts.unit) {
      case "days":
        return t("uptime.days", { days: parts.days, hours: parts.hours });
      case "hours":
        return t("uptime.hours", { hours: parts.hours, minutes: parts.minutes });
      case "minutes":
        return t("uptime.minutes", { minutes: parts.minutes, seconds: parts.seconds });
      default:
        return t("uptime.seconds", { seconds: parts.seconds });
    }
  };
  return { number, bytes, uptime };
};
