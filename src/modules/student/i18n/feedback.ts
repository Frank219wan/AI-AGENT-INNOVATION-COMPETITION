import { translate } from "./core";
import type { Locale, MessageKey } from "./types";
// Presentation mapping only. Preserve transport errors/status codes and all
// recovery decisions. Never display raw backend details or credentials.
export function translateFeedback(message: string, locale: Locale) {
  if (locale === "en") return message;
  const rules: [RegExp, MessageKey][] = [
    [/recovery storage|journal|restore storage/i, "feedback.journal"],
    [/cancellation still needs/i, "feedback.pending.cancel"],
    [/Agent ticket write has an unknown outcome/i, "feedback.pending.agent"],
    [/confirmed ticket request still needs/i, "feedback.pending.issue"],
    [
      /private link|private ticket link|other ticket.*substitut/i,
      "feedback.private",
    ],
    [
      /outcome.*unknown|outcome.*recover|previous request|write response.*interrupt|cancellation result.*match|response.*verified|success.*assumed/i,
      "feedback.unknown",
    ],
    [/too many|Retry-After|wait.*retry/i, "feedback.rate"],
    [/already.*active ticket|active ticket.*already/i, "feedback.active"],
    [/proposal.*expir|approval.*expir/i, "feedback.expired"],
    [/approval.*already used|approval.*was already used/i, "feedback.used"],
    [
      /proposal|operating day changed|operating date changed/i,
      "feedback.proposal",
    ],
    [/no longer open|closed|outside.*hours/i, "feedback.closed"],
    [/paused/i, "feedback.paused"],
    [/no ticket was issued|didn.t go through/i, "feedback.issueFailed"],
    [/assistant|Agent|approval.*not enabled/i, "feedback.agent"],
    [/timed out/i, "feedback.timeout"],
    [
      /couldn.t refresh|has not caught up|unable to refresh/i,
      "feedback.refresh",
    ],
    [/not authorized/i, "feedback.forbidden"],
    [/browser recovery.*unavailable/i, "feedback.auth"],
    [/not found/i, "feedback.notFound"],
    [
      /changed|conflict|still running|not.*waiting|version/i,
      "feedback.conflict",
    ],
    [/rejected|not valid|hours response/i, "feedback.validation"],
    [/service.*unavailable/i, "feedback.unavailable"],
    [/network|could not be reached|unable to load/i, "feedback.network"],
  ];
  const key =
    rules.find(([pattern]) => pattern.test(message))?.[1] ?? "feedback.generic";
  const seconds = message.match(/Retry after (\d+) seconds/i)?.[1];
  return (
    translate(locale, key) +
    (seconds
      ? translate(locale, "feedback.retryAfter", { count: Number(seconds) })
      : "")
  );
}
