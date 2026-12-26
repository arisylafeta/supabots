import * as H from "../hc-client";
import type * as M from "../models";

const P = "/people";
const C = "/connections";
const A = "/apps";
const S = "/shared-connection";
type AuthUrl = H.Wr<"authorizationUrl", string>;
type Conn = H.Wr<"connected", boolean>;
type Rev = H.Wr<"revocationRequested", boolean>;

export const authorizeConnectionAction = H.p2<
  M.AuthorizeActionRequest,
  AuthUrl
>(P, C, "/authorize");
export const authorizeSharedConnectionAction = H.p1<
  M.AuthorizeActionRequest,
  AuthUrl
>(A, `${S}/authorize`);
export const confirmConnection = H.x2<Conn>(P, C, "/confirm");
export const confirmSharedConnection = H.x1<Conn>(A, `${S}/confirm`);
export const connectApp = H.p2<M.ConnectAppRequest, M.ConnectionStart>(
  P,
  C,
  "/connect",
);
export const connectSharedApp = H.p1<
  { returnTo?: "apps" | "desktop"; values?: M.ConnectionValues },
  M.ConnectionStart
>(A, `${S}/connect`);
export const disconnectApp = H.x2<Rev>(P, C, "/disconnect");
export const disconnectConnectedAccount = H.h3<M.AccountDisconnection>(
  "POST",
  P,
  C,
  "/accounts",
  "/disconnect",
);
export const disconnectSharedApp = H.x1<Rev>(A, `${S}/disconnect`);
export const getConnection = H.g2<M.Connection>(P, C);
export const getConnectionAuthorizations = H.g2<M.ActionAuthorizations>(
  P,
  C,
  "/authorizations",
);
export const getConnectionDisconnectPreview = H.g2<{
  alsoEnds: string[];
  uncheckedCount: number;
}>(P, C, "/disconnect-preview");
export const getSharedConnection = H.g1<M.SharedConnection>(A, S);
export const getSharedConnectionAuthorizations = H.g1<M.ActionAuthorizations>(
  A,
  `${S}/authorizations`,
);
export const listConnectedAccounts = H.q2<H.Pg<"accounts", M.ConnectedAccount>>(
  P,
  C,
  "/accounts",
);
export const listConnections = H.q1<H.Pg<"connections", M.Connection>>(P, C);
export const makeConnectedAccountDefault = H.h3(
  "POST",
  P,
  C,
  "/accounts",
  "/make-default",
);
export const recheckConnection = H.x2<M.ConnectionCheck>(P, C, "/recheck");
export const recheckSharedConnection = H.x1<M.ConnectionCheck>(
  A,
  `${S}/recheck`,
);
