import type { ActionToastOptions } from "@/lib/action-toast-runner";
export type RunSettingAction = (
  work: () => Promise<unknown>,
  options: ActionToastOptions,
) => Promise<boolean>;
