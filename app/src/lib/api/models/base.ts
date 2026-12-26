export type Page<K extends string, T> = Record<K, T[]> & {
  nextCursor: string | null;
};
export type Wrap<K extends string, T> = Record<K, T>;
export type ReturnTo = "connections" | "apps" | "desktop" | "popup";
export type SkinName =
  | "openbot"
  | "synthwave84"
  | "tokyo-night"
  | "catppuccin-mocha"
  | "dracula"
  | "nord"
  | "one-dark-pro"
  | "gruvbox";
export type AppAccountKind = "personal" | "shared" | "deployment";
export type AppRequestKind = "enable" | "grant" | "connect_shared";
export type ScopeKind4 = "organization" | "role" | "group" | "team";
export type EngAuthoring = { source: "english"; text: string };
