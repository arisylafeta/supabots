import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { batchUpdateBotGrants } from "@/lib/api/domains/bot-grants";
import { once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { invalidatePlugins } from "@/lib/plugins/mutations";
import {
  type SharedUseApproval,
  sharedUseKeys,
} from "@/lib/plugins/shared-use";
import { appGrantKeys } from "./queries";

export type AppGrantAuthoring = { source: "english"; text: string };

/** Turn one app's actions on and off for one Bot atomically. */
export const saveAppGrantsMutationOptions = (qc: QueryClient) =>
  mutationOptions({
    mutationFn: ({
      agentId,
      app,
      add,
      remove,
      authoring,
      approval,
    }: {
      agentId: string;
      app: string;
      add: string[];
      remove: string[];
      authoring?: AppGrantAuthoring;
      approval?: SharedUseApproval;
    }) =>
      batchUpdateBotGrants(
        organizationId(),
        agentId,
        {
          appId: app,
          add,
          remove,
          ...(authoring ? { authoring } : {}),
          ...(approval ? { approval } : {}),
        },
        once(),
        { fallback: "Couldn't change that Bot." },
      ),
    onSuccess: (_response, v) =>
      Promise.all([
        invalidatePlugins(qc),
        qc.invalidateQueries({ queryKey: appGrantKeys.all }),
        qc.invalidateQueries({ queryKey: sharedUseKeys.bot(v.agentId) }),
      ]),
  });
