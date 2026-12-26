import type { Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import type { BotBrowser } from "../browser/bot-browser";
import type { ComputerGateway } from "./gateway";
import { act, errorBody, handoffId, seatOf, statusFor } from "./route-context";
import { validateHumanInput } from "./routes-actions";

type ActFn = Parameters<typeof act>[2];

/** Shared control & secret handoff ops used by both v1 and v2 computer routes. */
export function computerControlOps(
  gateway: ComputerGateway,
  botBrowser?: Pick<
    BotBrowser,
    "wheelMayHaveReturned" | "wheelReturned"
  > | null,
) {
  const finishWheel =
    (kind: "release" | "cancel"): ActFn =>
    async (seat, actor, body) => {
      let state: unknown;
      try {
        state =
          kind === "release"
            ? await gateway.releaseControl(seat, actor, handoffId(body))
            : await gateway.cancelControl(seat, actor, handoffId(body));
      } catch (error) {
        await botBrowser?.wheelMayHaveReturned(seat);
        throw error;
      }
      await botBrowser?.wheelReturned(seat);
      return state;
    };

  return {
    requestHelp: ((seat, actor, body) =>
      gateway.requestHelp(
        seat,
        actor,
        typeof body?.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : "It can't continue without you.",
        typeof body?.toolCallId === "string" ? body.toolCallId : undefined,
        body?.source === "manual" ? "manual" : "model",
      )) satisfies ActFn,
    take: ((seat, actor, body) =>
      gateway.takeControl(seat, actor, handoffId(body))) satisfies ActFn,
    release: finishWheel("release"),
    cancel: finishWheel("cancel"),
    requestSecret: ((seat, actor, body) => {
      if (typeof body?.ref !== "string" || !body.ref) {
        return {
          error:
            "Say which field the value goes in, using a ref from your snapshot.",
        };
      }
      if (
        typeof body?.snapshotId !== "number" ||
        !Number.isInteger(body.snapshotId)
      ) {
        return { error: "The snapshotId the ref came from is required." };
      }
      return gateway.requestSecret(seat, actor, {
        label:
          typeof body?.label === "string" && body.label.trim()
            ? body.label.trim()
            : "the value this page is asking for",
        ref: body.ref,
        snapshotId: body.snapshotId,
      });
    }) satisfies ActFn,
    supplySecret: ((seat, actor, body) =>
      typeof body?.text === "string" && body.text
        ? gateway.supplySecret(seat, actor, body.text)
        : { error: "A value is required." }) satisfies ActFn,
  };
}

export function registerControlRoutes(
  routes: Hono<{ Variables: AppVariables }>,
  gateway: ComputerGateway,
  botBrowser?: BotBrowser,
) {
  const ops = computerControlOps(gateway, botBrowser);
  routes.get("/:botId/control", async (c) => {
    try {
      return c.json(
        await gateway.control(
          await seatOf(gateway, c),
          c.req.query("requestId"),
        ),
      );
    } catch (error) {
      return c.json(errorBody(error), statusFor(error));
    }
  });
  routes.post("/:botId/control/request", (c) =>
    act(c, gateway.seatFor, ops.requestHelp),
  );
  routes.post("/:botId/control/take", (c) => act(c, gateway.seatFor, ops.take));
  routes.post("/:botId/control/release", (c) =>
    act(c, gateway.seatFor, ops.release),
  );
  routes.post("/:botId/control/cancel", (c) =>
    act(c, gateway.seatFor, ops.cancel),
  );
  routes.post("/:botId/control/secret", (c) =>
    act(c, gateway.seatFor, ops.requestSecret),
  );
  routes.post("/:botId/human/secret", (c) =>
    act(c, gateway.seatFor, ops.supplySecret),
  );
  routes.post("/:botId/human/:kind", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const parsed = validateHumanInput(c.req.param("kind"), body);
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    try {
      return c.json(
        await gateway.humanInput(await seatOf(gateway, c), parsed.input),
      );
    } catch (error) {
      return c.json(errorBody(error), statusFor(error));
    }
  });
}
