import {
  type ToastManager,
  Toast as ToastPrimitive,
} from "@base-ui/react/toast";

const manager = ToastPrimitive.createToastManager();

/** An error with no timeout of its own is given none. */
function lasting<T extends { type?: string; timeout?: number }>(options: T): T {
  return options.type === "error" && options.timeout === undefined
    ? { ...options, timeout: 0 }
    : options;
}

/**
 * Shared Base UI toast manager. Lives in `lib/` so query/mutation helpers can raise notifications
 * without importing upward from `components/ui/`.
 */
export const toast: ToastManager = {
  ...manager,
  add: (options) => manager.add(lasting(options)),
  update: (id, updates) => manager.update(id, lasting(updates)),
  promise: (promiseValue, options) =>
    manager.promise(promiseValue, {
      ...options,
      error: (error) => {
        const said =
          typeof options.error === "function"
            ? options.error(error)
            : options.error;
        return lasting({
          ...(typeof said === "string" ? { description: said } : said),
          type: "error",
        });
      },
    }),
};
