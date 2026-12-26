import { computerAccessCheck } from "../../agents/computer-access";
import { passwordActorOf, signInField } from "../../passwords/routes";
import type { SignInService } from "../../passwords/service";
import type { SavedLoginView, SignInRequestView } from "../../passwords/types";
import { SignInRefusedError } from "../../passwords/types";
import type { TransportDeps } from "../deps";
import * as O from "../org";

const r1 = O.tagOp("Saved logins");
const r2 = O.tagOp("Sign-in requests");
const reqField = (
  b: Record<string, unknown> | null,
  name: string,
  max = 4096,
) => signInField(b, name, { required: true, max }) ?? "";
const mapErr = (c: O.OrgContext, err: unknown) =>
  err instanceof SignInRefusedError
    ? O.problem(c, err.status, err.message)
    : O.problem(c, 500, "The sign-in could not be completed.");

/** Org-scoped Saved Logins & Sign-In Requests routes (11 chained routes). */
export function createPasswordsRoutes(deps: TransportDeps) {
  const service = deps.coworker?.passwords;
  const canUseBot = deps.agentProfileStore
    ? computerAccessCheck(deps.agentProfileStore)
    : async () => true;
  const run = O.svcRunner(
    service,
    "This Supabots has no password manager.",
    mapErr,
    "password_manager_not_configured",
    503,
  );
  const reqAction =
    (
      fn: (
        s: SignInService,
        userId: string,
        id: string,
        actor: ReturnType<typeof passwordActorOf>,
        body: Record<string, unknown> | null,
      ) => Promise<unknown>,
      withBody = false,
    ) =>
    (c: O.OrgContext) =>
      run(c, async (s) =>
        c.json(
          {
            signInRequest: await fn(
              s,
              c.var.actor.id,
              c.req.param("signInRequestId") ?? "",
              passwordActorOf(c.var.actor),
              withBody ? await O.readJsonObject(c) : null,
            ),
          },
          200,
        ),
      );
  const BASE = "/people/:personId/sign-in-requests";

  return O.orgFactory
    .createApp()
    .get(
      "/people/:personId/saved-logins",
      r1("listSavedLogins"),
      O.selfOnlyMw,
      (c) =>
        !service
          ? c.json(
              {
                savedLogins: [] as SavedLoginView[],
                passwordManager: false as boolean,
                nextCursor: null as string | null,
              },
              200,
            )
          : run(c, async (s) => {
              const d = await s.logins(c.var.actor.id);
              return c.json(
                {
                  savedLogins: d.logins ?? ([] as SavedLoginView[]),
                  passwordManager: Boolean(d.passwordManager),
                  nextCursor: null as string | null,
                },
                200,
              );
            }),
    )
    .delete(
      "/people/:personId/saved-logins/:savedLoginId",
      r1("deleteSavedLogin", 204),
      O.selfOnlyMw,
      (c) =>
        run(c, async (s) => {
          await s.deleteLogin(
            c.var.actor.id,
            c.req.param("savedLoginId"),
            passwordActorOf(c.var.actor),
          );
          return c.body(null, 204);
        }),
    )
    .get(BASE, r2("listSignInRequests"), O.selfOnlyMw, (c) =>
      !service
        ? O.page(c, "signInRequests", [] as SignInRequestView[])
        : run(c, async (s) =>
            O.page(c, "signInRequests", await s.pending(c.var.actor.id)),
          ),
    )
    .post(BASE, r2("createSignInRequest", 201), O.selfOnlyMw, (c) =>
      run(c, async (s) => {
        const body = await O.readJsonObject(c);
        const botId = reqField(body, "botId", 200);
        if (!(await canUseBot(c.var.actor, botId)))
          throw new SignInRefusedError("There is no such Bot.", 404);
        const req = await s.request({
          ownerUserId: c.var.actor.id,
          botId,
          site: reqField(body, "site", 2048),
          reason: signInField(body, "reason", { max: 500 }),
          actor: passwordActorOf(c.var.actor),
          threadId: signInField(body, "threadId", { max: 200 }),
          toolCallId: signInField(body, "toolCallId", { max: 200 }),
        });
        return c.json(
          { signInRequest: await s.get(c.var.actor.id, req.id) },
          201,
        );
      }),
    )
    .get(
      `${BASE}/:signInRequestId`,
      r2("getSignInRequest"),
      O.selfOnlyMw,
      reqAction((s, u, id) => s.get(u, id)),
    )
    .post(
      `${BASE}/:signInRequestId/submit`,
      r2("submitSignIn"),
      O.selfOnlyMw,
      reqAction(
        (s, u, id, a, b) =>
          s.submit(u, id, a, {
            username: signInField(b, "username", { max: 512 }),
            password: reqField(b, "password"),
            save: b?.save === true,
          }),
        true,
      ),
    )
    .post(
      `${BASE}/:signInRequestId/code`,
      r2("submitSignInCode"),
      O.selfOnlyMw,
      reqAction(
        (s, u, id, a, b) =>
          s.submitCode(u, id, a, { code: reqField(b, "code", 64) }),
        true,
      ),
    )
    .post(
      `${BASE}/:signInRequestId/use-saved`,
      r2("useSavedLogin"),
      O.selfOnlyMw,
      reqAction(
        (s, u, id, a, b) =>
          s.useSaved(u, id, a, { loginId: reqField(b, "loginId", 200) }),
        true,
      ),
    )
    .post(
      `${BASE}/:signInRequestId/take-over`,
      r2("takeOverSignIn"),
      O.selfOnlyMw,
      reqAction((s, u, id, a) => s.takeOver(u, id, a)),
    )
    .post(
      `${BASE}/:signInRequestId/finish`,
      r2("finishSignIn"),
      O.selfOnlyMw,
      reqAction((s, u, id, a) => s.finishTakeover(u, id, a)),
    )
    .post(
      `${BASE}/:signInRequestId/cancel`,
      r2("cancelSignIn"),
      O.selfOnlyMw,
      reqAction((s, u, id, a) => s.cancel(u, id, a)),
    );
}

export type PasswordsRoutes = ReturnType<typeof createPasswordsRoutes>;
