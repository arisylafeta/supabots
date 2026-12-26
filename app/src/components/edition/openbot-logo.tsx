import type { Icon } from "@tabler/icons-react";
import { SupabotsMark } from "@/components/brand/supabots-mark";

/**
 * The product's own mark (Supabots Twin Blobs), drawn where a navigation icon goes. Shaped like a
 * Tabler icon, so every frame sizes it with the same rules it sizes its Tabler icons by; `stroke`
 * is accepted and ignored, because there is no line to draw.
 */
export const OpenBotLogo: Icon = ({
  size = 24,
  stroke: _stroke,
  title,
  ...props
}) => <SupabotsMark size={size} title={title} {...props} />;
OpenBotLogo.displayName = "OpenBotLogo";
