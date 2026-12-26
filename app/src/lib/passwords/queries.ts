import { queryOptions } from "@tanstack/react-query";
import { getSignInRequest, listSavedLogins } from "@/lib/api/domains/passwords";
import { everyPage } from "@/lib/api/every-page";
import type {
  SavedLogin as ApiSavedLogin,
  SignInRequest as ApiSignInRequest,
  SignInStatus as ApiSignInStatus,
} from "@/lib/api/models";
import { organizationId } from "@/lib/api/request";

export const ME = "me";
export type SignInStatus = ApiSignInStatus;
export type SignInRequest = ApiSignInRequest;
export type SavedLogin = ApiSavedLogin;

export const passwordKeys = {
  all: ["passwords"] as const,
  logins: () => ["passwords", "logins"] as const,
  signIn: (id: string) => ["passwords", "sign-in", id] as const,
  pending: () => ["passwords", "sign-in-requests"] as const,
};

export const FINAL_SIGN_IN: readonly SignInStatus[] = [
  "signed_in",
  "failed",
  "cancelled",
  "expired",
];

export const signInRequestQueryOptions = (id: string) =>
  queryOptions({
    queryKey: passwordKeys.signIn(id),
    queryFn: async (): Promise<SignInRequest> =>
      (
        await getSignInRequest(organizationId(), ME, id, {
          fallback: "Could not load this sign-in request",
        })
      ).signInRequest,
  });

export const savedLoginsQueryOptions = () =>
  queryOptions({
    queryKey: passwordKeys.logins(),
    queryFn: async (): Promise<{
      passwordManager: boolean;
      logins: SavedLogin[];
    }> => {
      let passwordManager = false;
      const logins = await everyPage(async (cursor) => {
        const page = await listSavedLogins(
          organizationId(),
          ME,
          { limit: 100, ...(cursor ? { cursor } : {}) },
          { fallback: "Could not load your passwords" },
        );
        passwordManager ||= page.passwordManager;
        return { items: page.savedLogins, nextCursor: page.nextCursor };
      });
      return { passwordManager, logins };
    },
  });
