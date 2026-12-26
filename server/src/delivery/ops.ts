import { z } from "zod";
import type { OpenTagTransport } from "./opentag";
import type { DeliveryStore } from "./store";
import type { TwilioTransport } from "./twilio";
import {
  DeliveryNotFoundError,
  DeliveryRefusedError,
  type DeliveryScope,
} from "./types";

export type DeliveryScopeResolver = (
  owner: string,
  channelId: string,
  agentId: string,
) => Promise<DeliveryScope | null>;

export const deliveryTargetSchema = z.strictObject({
  channelId: z.string().min(1),
  agentId: z.string().min(1),
});

export const smsConfirmSchema = z.strictObject({
  challengeId: z.string().uuid(),
  code: z.string().regex(/^\d{4,10}$/),
});

export const pushDeviceSchema = z.strictObject({
  id: z.string().uuid(),
  token: z.string().regex(/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/),
  projectId: z.string().uuid(),
  platform: z.enum(["ios", "android"]),
});

export async function ownedScope(
  resolve: DeliveryScopeResolver,
  owner: string,
  target: { channelId: string; agentId: string },
) {
  const scope = await resolve(owner, target.channelId, target.agentId);
  if (
    !scope ||
    scope.ownerUserId !== owner ||
    scope.channelId !== target.channelId ||
    scope.agentId !== target.agentId
  ) {
    throw new DeliveryRefusedError(
      "Choose an accessible Bot in your conversation.",
    );
  }
  return scope;
}

export function classifyDeliveryError(error: unknown): {
  status: 400 | 404 | 503;
  message: string;
  unexpected?: boolean;
} {
  if (error instanceof DeliveryNotFoundError) {
    return { status: 404, message: error.message };
  }
  if (
    error instanceof DeliveryRefusedError ||
    error instanceof z.ZodError ||
    error instanceof SyntaxError
  ) {
    return {
      status: 400,
      message:
        error instanceof DeliveryRefusedError
          ? error.message
          : "Supply a valid request.",
    };
  }
  return {
    status: 503,
    message: "Delivery is unavailable. Try again.",
    unexpected: true,
  };
}

export async function startChatLinkOp(
  deps: {
    store: DeliveryStore;
    scopeFor: DeliveryScopeResolver;
    slack?: OpenTagTransport;
  },
  ownerId: string,
  raw: unknown,
  fixed?: "slack" | "teams",
) {
  if (!deps.slack) {
    throw new DeliveryRefusedError(
      "Slack and Teams are not paired with OpenTag on this deployment.",
    );
  }
  const input = deliveryTargetSchema
    .extend({ platform: z.enum(["slack", "teams"]).optional() })
    .parse(raw);
  const platform = fixed ?? input.platform ?? "slack";
  const scope = await ownedScope(deps.scopeFor, ownerId, input);
  const code = await deps.store.challenge(scope, platform, null);
  return { platform, code, command: `link ${code}` };
}

export async function startSmsVerifyOp(
  deps: {
    store: DeliveryStore;
    scopeFor: DeliveryScopeResolver;
    twilio?: TwilioTransport;
  },
  ownerId: string,
  raw: unknown,
) {
  if (!deps.twilio) {
    throw new DeliveryRefusedError("SMS is not configured on this deployment.");
  }
  const target = deliveryTargetSchema
    .extend({ phone: z.string().regex(/^\+[1-9]\d{7,14}$/) })
    .parse(raw);
  const scope = await ownedScope(deps.scopeFor, ownerId, target);
  await deps.twilio.startVerification(target.phone);
  return deps.store.challenge(scope, "sms", target.phone);
}

export async function confirmSmsOp(
  deps: {
    store: DeliveryStore;
    scopeFor: DeliveryScopeResolver;
    twilio?: TwilioTransport;
  },
  ownerId: string,
  raw: unknown,
) {
  if (!deps.twilio) {
    throw new DeliveryRefusedError("SMS is not configured on this deployment.");
  }
  const input = smsConfirmSchema.parse(raw);
  const challenge = await deps.store.readChallenge(input.challengeId, ownerId);
  if (challenge?.transport !== "sms" || !challenge.address) {
    throw new DeliveryRefusedError(
      "This phone verification expired or was already used.",
    );
  }
  const scope = await ownedScope(deps.scopeFor, ownerId, challenge);
  if (scope.threadId !== challenge.threadId) {
    throw new DeliveryRefusedError(
      "The conversation changed. Start verification again.",
    );
  }
  if (!(await deps.twilio.checkVerification(challenge.address, input.code))) {
    throw new DeliveryRefusedError("The verification code was not approved.");
  }
  if (!(await deps.store.consumeChallenge(challenge.id, ownerId))) {
    throw new DeliveryRefusedError("This phone verification was already used.");
  }
  return deps.store.bind({
    ...scope,
    transport: "sms",
    identity: challenge.address,
    realm: deps.twilio.config.accountSid,
    address: challenge.address,
  });
}

export async function registerPushDeviceOp(
  deps: { store: DeliveryStore; pushProjectId?: string },
  ownerId: string,
  raw: unknown,
) {
  if (!deps.pushProjectId) {
    throw new DeliveryRefusedError(
      "Native push is not configured on this deployment.",
    );
  }
  const input = pushDeviceSchema.parse(raw);
  if (input.projectId !== deps.pushProjectId) {
    throw new DeliveryRefusedError(
      "This device belongs to another push project.",
    );
  }
  const device = await deps.store.registerDevice({
    ...input,
    ownerUserId: ownerId,
  });
  return { input, device };
}
