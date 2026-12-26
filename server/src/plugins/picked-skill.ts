import { PICKED_SKILL_PROP } from "@openbot/toolkit/turn";
import { textOf } from "../agents/message-text";

export { PICKED_SKILL_PROP };

export function latestUserText(
  messages: readonly { role?: string; content?: unknown }[],
): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== "user") continue;
    if (typeof message.content === "string") return message.content;
    return textOf(message.content);
  }
  return "";
}

export function leadingSkillCommand(text: string): string | undefined {
  return /^\s*\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/.exec(text)?.[1];
}
