import type {
  WhatIfAction,
  WhatIfLabels,
  WhatIfRecorded,
  WhatIfResult,
} from "@openbot/shared/what-if";
import {
  askWhatIf as ask,
  checkWhatIf as check,
  explainAuditEvent as explain,
} from "@/lib/api/domains/enterprise";
import { once } from "@/lib/api/every-page";
import type { WhatIfReading } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

export type { WhatIfReading };
export type WhatIfChecked = {
  action: WhatIfAction;
  labels: WhatIfLabels;
  result: WhatIfResult;
};
/** An audit row's action, what the row recorded, and what the controls say about it now. */
export type WhatIfExplained = WhatIfChecked & { recorded: WhatIfRecorded };

/** Question in, action out. The model only names the action; nothing is decided yet. */
export const askWhatIf = (question: string): Promise<WhatIfReading> =>
  ask(organizationId(), { question }, once(), {
    fallback:
      "Couldn't read that question. Try again, or set the action yourself.",
  });

/** An action in, what every control decides out. No model is asked. */
export const checkWhatIf = (
  action: WhatIfAction,
  question?: string,
): Promise<WhatIfChecked> =>
  check(
    organizationId(),
    { action, ...(question ? { question } : {}) },
    once(),
    { fallback: "Couldn't check that action. Try again." },
  ) as Promise<WhatIfChecked>;

/** "Why did this happen?" about one audit row, from what the row recorded. No model is asked. */
export const explainAuditEvent = (eventId: string): Promise<WhatIfExplained> =>
  explain(organizationId(), eventId, {
    fallback: "Couldn't explain this event. Try again.",
  }) as Promise<WhatIfExplained>;
