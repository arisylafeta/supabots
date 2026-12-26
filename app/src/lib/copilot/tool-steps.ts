import { useMemo, useSyncExternalStore } from "react";
import {
  componentKeys,
  type PublishedPlayground,
} from "@/lib/components/queries";
import { queryClient } from "@/query-client";
import { GALLERY_COMPONENTS } from "./gallery-registry";

/**
 * Which tools draw a component in the conversation: this build's gallery, its cards that ask the
 * person included, and the components authored in this OpenBot that are published.
 *
 * Read from the gallery each time, not once: the registry is filled when its modules load.
 */
export function componentTest(
  published: readonly Pick<PublishedPlayground, "name">[] = [],
): (name: string) => boolean {
  const authored = new Set(published.map((component) => component.name));
  return (name) =>
    authored.has(name) ||
    GALLERY_COMPONENTS.some((component) => component.name === name);
}

/**
 * The same test for a component that draws: it follows the published components as the page loads
 * them, and never fetches them itself (`SandboxedTools` does). Read from the page's own query cache,
 * as the handlers read it, so a transcript drawn outside a query provider still has its answer.
 */
export function useComponentTest(): (name: string) => boolean {
  const published = useSyncExternalStore(
    (changed) => queryClient.getQueryCache().subscribe(changed),
    () =>
      queryClient.getQueryData<PublishedPlayground[]>(
        componentKeys.published(),
      ),
  );
  return useMemo(() => componentTest(published), [published]);
}
