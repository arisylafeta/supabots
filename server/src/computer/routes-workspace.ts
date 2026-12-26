import { downloadHeaders } from "@openbot/shared/file-download";
import type { Hono } from "hono";
import type { AppVariables } from "../auth/guards";
import { personSeat, seatText } from "./computer-key";
import type { ComputerGateway } from "./gateway";
import type { PageFrameStore } from "./page-frames";
import { act, actionFailure, actorOf, seatOf } from "./route-context";

type ActFn = Parameters<typeof act>[2];

/** Shared workspace file & exec ops used by both v1 and v2 computer routes. */
export function computerWorkspaceOps(gateway: ComputerGateway) {
  return {
    listFiles: ((seat, actor, body) =>
      gateway.listFiles(
        seat,
        actor,
        typeof body?.path === "string" && body.path.trim()
          ? { path: body.path.trim() }
          : {},
      )) satisfies ActFn,
    readFile: ((seat, actor, body) =>
      typeof body?.path === "string" && body.path.trim()
        ? gateway.readFile(seat, actor, { path: body.path.trim() })
        : { error: "A file path is required." }) satisfies ActFn,
    writeFile: ((seat, actor, body) => {
      if (typeof body?.path !== "string" || !body.path.trim())
        return { error: "A file path is required." };
      if (typeof body?.contents !== "string")
        return { error: "The contents to write are required." };
      return gateway.writeFile(seat, actor, {
        path: body.path.trim(),
        contents: body.contents,
        append: body.append === true,
      });
    }) satisfies ActFn,
    exec: ((seat, actor, body, signal) => {
      if (typeof body?.command !== "string" || !body.command.trim())
        return { error: "A command is required." };
      if (
        body.timeoutMs !== undefined &&
        (typeof body.timeoutMs !== "number" ||
          !Number.isInteger(body.timeoutMs) ||
          body.timeoutMs < 1_000 ||
          body.timeoutMs > 600_000)
      ) {
        return {
          error:
            "timeoutMs must be a whole number of milliseconds between 1000 and 600000.",
        };
      }
      return gateway.runCommand(
        seat,
        actor,
        {
          command: body.command,
          ...(typeof body.timeoutMs === "number"
            ? { timeoutMs: body.timeoutMs }
            : {}),
        },
        signal,
      );
    }) satisfies ActFn,
  };
}

export function registerWorkspaceRoutes(
  routes: Hono<{ Variables: AppVariables }>,
  gateway: ComputerGateway,
  pageFrames?: PageFrameStore,
) {
  const ops = computerWorkspaceOps(gateway);
  routes.get("/:botId/page-frame/:toolCallId", async (c) => {
    if (!pageFrames) return c.json({ frame: null });
    const botId = c.req.param("botId");
    const toolCallId = c.req.param("toolCallId");
    if (
      !botId.trim() ||
      !toolCallId.trim() ||
      botId.length > 200 ||
      toolCallId.length > 200
    ) {
      return c.json({ error: "A Bot and a turn are required." }, 400);
    }
    const seat = await seatOf(gateway, c);
    for (const computerId of new Set([
      seatText(seat),
      seatText(personSeat(c.var.actor.id, botId)),
      botId,
    ])) {
      const stored = await pageFrames.load(computerId, toolCallId);
      if (stored) return c.json({ frame: stored });
    }
    return c.json({ frame: null });
  });
  routes.post("/:botId/files/list", (c) =>
    act(c, gateway.seatFor, ops.listFiles),
  );
  routes.post("/:botId/files/read", (c) =>
    act(c, gateway.seatFor, ops.readFile),
  );
  routes.get("/:botId/files/download", async (c) => {
    const path = c.req.query("path");
    if (!path?.trim())
      return c.json({ error: "A file path is required." }, 400);
    try {
      const file = await gateway.downloadFile(
        await seatOf(gateway, c),
        actorOf(c.var.actor),
        { path: path.trim() },
        c.req.raw.signal,
      );
      return new Response(file.body, {
        headers: downloadHeaders(file.name, file.bytes),
      });
    } catch (error) {
      return actionFailure(c, error);
    }
  });
  routes.post("/:botId/exec", (c) => act(c, gateway.seatFor, ops.exec));
  routes.post("/:botId/files/write", (c) =>
    act(c, gateway.seatFor, ops.writeFile),
  );
}
