import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import {
  cancelSignIn,
  deleteSavedLogin,
  finishSignIn,
  submitSignIn,
  submitSignInCode,
  takeOverSignIn,
  useSavedLogin,
} from "@/lib/api/domains/passwords";
import { invMut, once } from "@/lib/api/every-page";
import { organizationId } from "@/lib/api/request";
import { ME, passwordKeys, type SignInRequest } from "./queries";

const said = { fallback: "The sign-in could not be completed" };

/** Show the updated sign-in request at once on success and always refetch password queries. */
const showMut = <V>(
  qc: QueryClient,
  fn: (v: V) => Promise<{ signInRequest: SignInRequest }>,
) =>
  mutationOptions({
    mutationFn: async (v: V) => (await fn(v)).signInRequest,
    onSuccess: (req) => qc.setQueryData(passwordKeys.signIn(req.id), req),
    onSettled: () => qc.invalidateQueries({ queryKey: passwordKeys.all }),
  });

const idMut = (qc: QueryClient, op: typeof takeOverSignIn) =>
  invMut(
    qc,
    [passwordKeys.all],
    async (id: string) =>
      (await op(organizationId(), ME, id, once(), said)).signInRequest,
  );

/**
 * The credential goes in the request body and nowhere else: not state, not the cache, not a log.
 *
 * No verification code: one is asked for only after the site has the password, and only if the site
 * then asks (the request is `code_required`). See `submitSignInCodeMutationOptions`.
 */
export type SignInSubmission = {
  username?: string;
  password: string;
  save?: boolean;
};

export const submitSignInMutationOptions = (qc: QueryClient) =>
  showMut(qc, (v: { id: string; input: SignInSubmission }) =>
    submitSignIn(organizationId(), ME, v.id, v.input, once(), said),
  );

/** The verification code the site sent, once the request is `code_required`. The code and nothing else. */
export const submitSignInCodeMutationOptions = (qc: QueryClient) =>
  showMut(qc, (v: { id: string; code: string }) =>
    submitSignInCode(
      organizationId(),
      ME,
      v.id,
      { code: v.code },
      once(),
      said,
    ),
  );

/** Choosing a saved login in the form is the owner's confirmation to use it for this sign-in. */
export const confirmSavedLoginMutationOptions = (qc: QueryClient) =>
  showMut(qc, (v: { id: string; loginId: string }) =>
    useSavedLogin(
      organizationId(),
      ME,
      v.id,
      { savedLoginId: v.loginId },
      once(),
      said,
    ),
  );

export const takeOverSignInMutationOptions = (qc: QueryClient) =>
  idMut(qc, takeOverSignIn);

export const finishSignInMutationOptions = (qc: QueryClient) =>
  idMut(qc, finishSignIn);

export const cancelSignInMutationOptions = (qc: QueryClient) =>
  idMut(qc, cancelSignIn);

export const deleteSavedLoginMutationOptions = (qc: QueryClient) =>
  invMut(qc, [passwordKeys.all], async (loginId: string) => {
    await deleteSavedLogin(organizationId(), ME, loginId, once(), {
      fallback: "Could not delete that password",
    });
  });
