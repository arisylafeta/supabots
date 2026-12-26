import { queryOptions } from "@tanstack/react-query";
import {
  callComponentFunction as callComponentFunctionApi,
  listComponents,
} from "@/lib/api/domains/runtime";
import { allPages, once } from "@/lib/api/every-page";
import type { Component, PlaygroundDraftSource } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";

export const PLAYGROUND_KIND = "playground";
export type { PlaygroundDraftSource };
export type GrantedComponent = { name: string; description: string };
export type PlaygroundRecord = {
  name: string;
  title: string;
  draftDescription: string;
  draftHtml: string;
  draftCss: string;
  draftJsFunctions: string;
  draftArgumentSchema: Record<string, unknown>;
  publishedHtml: string | null;
  publishedCss: string | null;
  publishedJsFunctions: string | null;
  publishedArgumentSchema: Record<string, unknown> | null;
  sampleArguments: Record<string, unknown>;
  revision: number;
  published: boolean;
  publishedAt: string | null;
  hasUnpublishedChanges: boolean;
};
export type PublishedPlayground = {
  name: string;
  html: string;
  css: string;
  jsFunctions: string;
  argumentSchema: Record<string, unknown>;
};

export const componentKeys = {
  all: ["components"] as const,
  list: () => ["components", "list"] as const,
  forAgent: (agentId: string) => ["components", "for-agent", agentId] as const,
  functions: (name: string) => ["components", "functions", name] as const,
  playground: () => ["components", "playground"] as const,
  published: () => ["components", "playground", "published"] as const,
};

const everyComponent = (kind?: string): Promise<Component[]> =>
  allPages("components", (p) =>
    listComponents(
      organizationId(),
      { ...p, ...(kind === undefined ? {} : { kind }) },
      { fallback: "The components could not be loaded." },
    ),
  );

export const playgroundListQueryOptions = () =>
  queryOptions({
    queryKey: componentKeys.playground(),
    queryFn: async (): Promise<PlaygroundRecord[]> =>
      (await everyComponent(PLAYGROUND_KIND)).map((c) => {
        const draft = c.draft?.source;
        return {
          name: c.name,
          title: c.title,
          draftDescription: c.draft?.description ?? "",
          draftHtml: draft?.html ?? "",
          draftCss: draft?.css ?? "",
          draftJsFunctions: draft?.jsFunctions ?? "",
          draftArgumentSchema: draft?.argumentSchema ?? {},
          publishedHtml: c.source?.html ?? null,
          publishedCss: c.source?.css ?? null,
          publishedJsFunctions: c.source?.jsFunctions ?? null,
          publishedArgumentSchema: c.source?.argumentSchema ?? null,
          sampleArguments: draft?.sampleArguments ?? {},
          revision: c.source?.revision ?? 0,
          published: c.published,
          publishedAt: c.publishedAt,
          hasUnpublishedChanges: c.hasUnpublishedChanges ?? false,
        };
      }),
  });

export async function callComponentFunction(
  component: string,
  functionName: string,
  args: Record<string, unknown>,
  agentId: string,
): Promise<{ allowed: boolean; data?: unknown; reason?: string }> {
  try {
    const result = await callComponentFunctionApi(
      organizationId(),
      agentId,
      component,
      { function: functionName, arguments: args },
      once(),
    );
    return result.allowed
      ? { allowed: true, data: result.data }
      : { allowed: false, reason: result.reason ?? undefined };
  } catch (error) {
    return {
      allowed: false,
      reason:
        error instanceof ClientError
          ? error.message
          : "Supabots couldn't be reached to read that data.",
    };
  }
}
