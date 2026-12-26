import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { deleteLinkedAccount, linkAccount } from "@/lib/api/domains/models";
import { invMut, once } from "@/lib/api/every-page";
import type { SlackLinkCode as ApiSlackLinkCode } from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";
import { ClientError } from "@/lib/client";
import { identityKeys } from "./queries";

const UNLINK_FALLBACK = "The account could not be disconnected";

/** The API's code for "no such link". */
export const LINKED_ACCOUNT_NOT_FOUND = "LINKED_ACCOUNT_NOT_FOUND";

/** True only for the API's own 404 `LINKED_ACCOUNT_NOT_FOUND`. */
export function alreadyUnlinked(error: unknown): boolean {
  return (
    error instanceof ClientError &&
    error.status === 404 &&
    error.code === LINKED_ACCOUNT_NOT_FOUND
  );
}

export const unlinkMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [identityKeys.links()],
    async (id: string): Promise<void> => {
      try {
        await deleteLinkedAccount(organizationId(), "me", id, once(), {
          fallback: UNLINK_FALLBACK,
        });
      } catch (error) {
        if (alreadyUnlinked(error)) return;
        throw error;
      }
    },
    "settled",
  );

/** A one-time code the person sends to the bot in Slack to link their account. */
export type SlackLinkCode = Omit<ApiSlackLinkCode, "provider">;

const SLACK_CODE_FAILED = "Could not create a Slack link code";

export function issueSlackCodeMutationOptions() {
  return mutationOptions({
    mutationFn: async (): Promise<SlackLinkCode> => {
      const started = await linkAccount(
        organizationId(),
        "me",
        { provider: "slack" },
        once(),
        { fallback: SLACK_CODE_FAILED },
      );
      if (started.provider !== "slack") throw new Error(SLACK_CODE_FAILED);
      return {
        code: started.code,
        expiresAt: started.expiresAt,
        instruction: started.instruction,
      };
    },
  });
}

const CONNECT_GITHUB_FAILED = "Could not start connecting GitHub. Try again.";

/** Validates that a GitHub OAuth redirect points strictly to https://github.com/login/oauth/authorize. */
export function githubAuthorizationUrl(value: unknown): string {
  const candidate =
    value && typeof value === "object"
      ? (value as { authorizationUrl?: unknown }).authorizationUrl
      : undefined;
  if (typeof candidate !== "string") throw new Error(CONNECT_GITHUB_FAILED);
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error(CONNECT_GITHUB_FAILED);
  }
  if (
    url.protocol !== "https:" ||
    url.host !== "github.com" ||
    url.pathname !== "/login/oauth/authorize"
  ) {
    throw new Error(CONNECT_GITHUB_FAILED);
  }
  return candidate;
}

/** Resolves to the GitHub consent URL; the caller navigates, not this factory. */
export function connectGithubMutationOptions() {
  return mutationOptions({
    mutationFn: async (): Promise<string> =>
      githubAuthorizationUrl(
        await linkAccount(
          organizationId(),
          "me",
          { provider: "github" },
          once(),
          { fallback: CONNECT_GITHUB_FAILED },
        ),
      ),
  });
}
