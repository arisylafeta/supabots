import { mutationOptions, type QueryClient } from "@tanstack/react-query";
import { invMut } from "@/lib/api/every-page";
import {
  type DesktopAppUpdateCheck,
  desktopKeys,
  invokeDesktop,
} from "./queries";

const desktopCmd = (command: string) =>
  mutationOptions({
    mutationFn: (): Promise<void> => invokeDesktop(command),
  });

/** Restart processes via desktop supervisor. */
export const restartOpenBotMutationOptions = (qc: QueryClient) =>
  invMut(qc, [desktopKeys.all], (): Promise<void> => invokeDesktop("restart"));

/** Stop local server processes and return desktop window to setup. */
export const stopOpenBotMutationOptions = () => desktopCmd("stop");

/** Stop server and open setup at the AI connection screen. */
export const changeAiConnectionMutationOptions = () =>
  desktopCmd("change_ai_connection");

/** Sign out of a connected remote instance and return to setup. */
export const signOutOfConnectedOpenBotMutationOptions = () =>
  desktopCmd("sign_out");

/** Switch back to local instance setup. */
export const changeConnectionMutationOptions = () =>
  desktopCmd("change_connection");

/** Check desktop app update feed now. */
export const checkAppUpdateMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [desktopKeys.appUpdate],
    (): Promise<DesktopAppUpdateCheck> => invokeDesktop("check_update"),
  );

/** Close the update banner on `version`, until a newer version comes out. */
export const dismissAppUpdateMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [desktopKeys.appUpdate],
    (version: string): Promise<void> =>
      invokeDesktop("dismiss_update", { version }),
  );

/** Download, verify, install desktop update, and restart. */
export const installAppUpdateMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [desktopKeys.appUpdate],
    (): Promise<void> => invokeDesktop("install_update"),
    "settled",
  );

/** Open the desktop app's log folder in the system file manager. */
export const openLogFolderMutationOptions = () => desktopCmd("open_logs");

/** Start or stop the local services stack. */
export const intelligenceMutationOptions = (qc: QueryClient) =>
  invMut(
    qc,
    [desktopKeys.all],
    async (action: "start" | "stop"): Promise<void> => {
      const report = await invokeDesktop<{ outcome: string }>("intelligence", {
        action,
      });
      if (report.outcome !== "completed")
        throw new Error(
          action === "start"
            ? "Supabots' services didn't start. Try again."
            : "Supabots' services didn't stop. Try again.",
        );
    },
    "settled",
  );
