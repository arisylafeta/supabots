import type { Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import { type ComputerSeat, seatText } from "./computer-key";
import {
  ActionRefusedError,
  type ComputerGateway,
  NavigationRefusedError,
} from "./gateway";
import type { PageFrameStore } from "./page-frames";
import {
  act,
  actorOf,
  asRef,
  badDeltaY,
  badRef,
  errorBody,
  frameIsOfThisPage,
  seatOf,
  statusFor,
  usableDeltaY,
} from "./route-context";

type ActFn = Parameters<typeof act>[2];
type Body = Record<string, unknown> | null;

/** Saves a page-frame screenshot after a navigation when `toolCallId` and `pageFrames` are present. */
export async function keepComputerFrame(
  gateway: ComputerGateway,
  pageFrames: PageFrameStore | undefined,
  seat: ComputerSeat,
  toolCallId: string,
  url: string,
  title: string,
) {
  if (!pageFrames || !toolCallId) return;
  try {
    if ((await gateway.status(seat)).state !== "ready") return;
    const shot = await gateway.screenshot(seat);
    if (!frameIsOfThisPage(shot.url, url, gateway.provider.isolation).ok)
      return;
    await pageFrames.save({
      computerId: seatText(seat),
      toolCallId,
      url,
      title,
      frame: shot.base64,
    });
  } catch (error) {
    console.warn(
      `[computer] could not keep a frame of ${url}:`,
      error instanceof Error ? error.message : error,
    );
  }
}

/** Shared acting handlers used by both v1 `/api/computer/*` and v2 `/computers/*`. */
export function computerActionOps(gateway: ComputerGateway) {
  return {
    click: ((seat, actor, body, signal) => {
      const ref = asRef(body);
      return ref ? gateway.click(seat, actor, ref, signal) : badRef;
    }) satisfies ActFn,
    type: ((seat, actor, body, signal) => {
      const ref = asRef(body);
      if (!ref) return badRef;
      if (typeof body?.text !== "string")
        return { error: "The text to enter is required." };
      return gateway.type(
        seat,
        actor,
        { ...ref, text: body.text, submit: body?.submit === true },
        signal,
      );
    }) satisfies ActFn,
    key: ((seat, actor, body, signal) => {
      if (typeof body?.key !== "string" || !body.key)
        return { error: "A key name is required, such as Enter or Tab." };
      return gateway.key(
        seat,
        actor,
        { key: body.key, ...(asRef(body) ?? {}) },
        signal,
      );
    }) satisfies ActFn,
    scroll: ((seat, actor, body) =>
      usableDeltaY(body?.deltaY)
        ? gateway.scroll(
            seat,
            actor,
            typeof body?.deltaY === "number" ? { deltaY: body.deltaY } : {},
          )
        : badDeltaY) satisfies ActFn,
  };
}

/** Shared human-input validator used by both v1 and v2 computer routes. */
export function validateHumanInput(
  kind: string,
  body: Body,
):
  | { ok: true; input: Parameters<ComputerGateway["humanInput"]>[1] }
  | { ok: false; error: string } {
  if (
    kind !== "click" &&
    kind !== "type" &&
    kind !== "key" &&
    kind !== "scroll"
  ) {
    return { ok: false, error: "Unknown input." };
  }
  if (
    kind === "click" &&
    (typeof body?.x !== "number" ||
      !Number.isFinite(body.x) ||
      typeof body?.y !== "number" ||
      !Number.isFinite(body.y))
  ) {
    return { ok: false, error: "A click needs numeric x and y coordinates." };
  }
  if (kind === "type" && typeof body?.text !== "string")
    return { ok: false, error: "The text to enter is required." };
  if (kind === "key" && (typeof body?.key !== "string" || !body.key))
    return {
      ok: false,
      error: "A key name is required, such as Enter or Tab.",
    };
  if (kind === "scroll" && !usableDeltaY(body?.deltaY))
    return { ok: false, error: badDeltaY.error };
  return {
    ok: true,
    input: {
      ...(body ?? {}),
      kind,
    } as Parameters<ComputerGateway["humanInput"]>[1],
  };
}

export function registerActionRoutes(
  routes: Hono<{ Variables: AppVariables }>,
  gateway: ComputerGateway,
  pageFrames?: PageFrameStore,
) {
  const ops = computerActionOps(gateway);
  routes.get("/:botId/status", async (c) =>
    c.json(await gateway.status(await seatOf(gateway, c))),
  );
  routes.get("/:botId/screenshot", async (c) => {
    try {
      const seat = await seatOf(gateway, c);
      const status = await gateway.status(seat);
      if (status.state !== "ready") {
        return c.json({
          ready: false,
          state: status.state,
          ...(status.reason ? { reason: status.reason } : {}),
        });
      }
      return c.json(await gateway.screenshot(seat));
    } catch (error) {
      return c.json(errorBody(error), statusFor(error));
    }
  });
  routes.get("/:botId/read", async (c) => {
    try {
      return c.json(await gateway.read(await seatOf(gateway, c)));
    } catch (error) {
      return c.json(errorBody(error), statusFor(error));
    }
  });
  routes.post("/:botId/navigate", async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      url?: unknown;
      toolCallId?: unknown;
    } | null;
    if (typeof body?.url !== "string" || !body.url.trim())
      return c.json({ error: "A web address is required." }, 400);
    const toolCallId =
      typeof body.toolCallId === "string" ? body.toolCallId : "";
    try {
      const seat = await seatOf(gateway, c);
      const result = await gateway.navigate(
        seat,
        actorOf(c.var.actor),
        body.url.trim(),
        toolCallId || undefined,
      );
      await keepComputerFrame(
        gateway,
        pageFrames,
        seat,
        toolCallId,
        result.url,
        result.title,
      );
      return c.json(result);
    } catch (error) {
      if (error instanceof ActionRefusedError)
        return c.json({ error: error.message, rule: error.rule }, 403);
      if (error instanceof NavigationRefusedError)
        return c.json({ error: error.message }, 403);
      return c.json(errorBody(error), statusFor(error));
    }
  });
  routes.post("/:botId/snapshot", async (c) => {
    try {
      return c.json(await gateway.snapshot(await seatOf(gateway, c)));
    } catch (error) {
      return c.json(errorBody(error), statusFor(error));
    }
  });
  routes.post("/:botId/click", (c) => act(c, gateway.seatFor, ops.click));
  routes.post("/:botId/type", (c) => act(c, gateway.seatFor, ops.type));
  routes.post("/:botId/key", (c) => act(c, gateway.seatFor, ops.key));
  routes.post("/:botId/scroll", (c) => act(c, gateway.seatFor, ops.scroll));
}
