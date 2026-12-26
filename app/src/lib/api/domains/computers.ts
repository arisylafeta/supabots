import * as H from "../hc-client";
import type * as M from "../models";

const C = "/computers";
type Act = M.ComputerActionResult;
type Ctrl = M.ComputerControl;
type Ref = H.Wr<"requestId", string>;
type Tgt = { computer: string; botId?: string };

export const cancelComputerControl = H.p1<Ref, Ctrl>(C, "/control/cancel");
export const clickComputer = H.p1<{ ref: string; snapshotId: number }, Act>(
  C,
  "/click",
);
export const getComputer = H.g1<M.ComputerStatus>(C);
export const getComputerControl = H.q1<Ctrl, { requestId?: string }>(
  C,
  "/control",
);
export const getComputerPageFrame = H.g2<{ frame: M.ComputerPageFrame | null }>(
  C,
  "/page-frames",
);
export const getComputerScreenshot = H.g1<M.ComputerFrame | M.ComputerNotReady>(
  C,
  "/screenshot",
);
export const getGetComputerUrl = (org: string, botId: string) =>
  H.orgUrl(org, `${C}/${H.enc(botId)}`);
export const listComputerFiles = H.p1<
  { path?: string },
  { path: string; entries: M.ComputerFileEntry[]; truncated: boolean }
>(C, "/files/list");
export const listComputers = H.q0<M.ComputerPage>(C);
export const navigateComputer = H.p1<
  { url: string; toolCallId?: string },
  M.ComputerNavigation
>(C, "/navigate");
export const pressComputerKey = H.p1<
  { key: string; ref?: string; snapshotId?: number },
  Act
>(C, "/key");
export const readComputerFile = H.p1<
  { path: string },
  {
    untrusted?: string;
    path: string;
    text: string;
    truncated: boolean;
    bytes: number;
  }
>(C, "/files/read");
export const readComputerPage = H.g1<{
  untrusted?: string;
  challenge?: M.ComputerChallenge;
  url: string;
  title: string;
  text: string;
  truncated: boolean;
}>(C, "/page");
export const releaseComputerControl = H.p1<Ref, Ctrl>(C, "/control/release");
export const requestComputerControl = H.p1<
  { reason?: string; toolCallId?: string; source?: "manual" },
  Ctrl
>(C, "/control/request");
export const requestComputerSecret = H.p1<
  { ref: string; snapshotId: number; label?: string },
  Ctrl
>(C, "/control/secret");
export const resetComputer = H.p0<Tgt, { cleared: boolean }>(`${C}/reset`);
export const runComputerCommand = H.p1<
  { command: string; timeoutMs?: number },
  M.ComputerCommandResult
>(C, "/exec");
export const scrollComputer = H.p1<{ deltaY?: number }, Act>(C, "/scroll");
export const snapshotComputer = H.x1<M.ComputerSnapshot>(C, "/snapshot");
export const stopComputer = H.p0<Tgt, { wasRunning: boolean }>(`${C}/stop`);
export const supplyComputerSecret = H.p1<
  H.Wr<"text", string>,
  { supplied: boolean; characters: number; url: string }
>(C, "/human-input/secret");
export const takeComputerControl = H.p1<Ref, Ctrl>(C, "/control/take");
export const typeComputer = H.p1<
  { ref: string; snapshotId: number; text: string; submit?: boolean },
  Act
>(C, "/type");
export const updateComputer = H.p0<
  Tgt,
  { updated: boolean; wasRunning: boolean; from?: string; to?: string }
>(`${C}/update`);
export const wakeComputer = H.x1<M.ComputerStatus>(C, "/wake");
export const writeComputerFile = H.p1<
  { path: string; contents: string; append?: boolean },
  { path: string; bytes: number; appended: boolean }
>(C, "/files/write");
