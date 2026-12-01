import { contextBridge, type IpcRendererEvent, ipcRenderer } from "electron";
import type { RunnerEvent } from "../core/runner/run-plan.js";
import type { AiEvent, WizardApi } from "../shared/api.js";

function subscribe<T>(channel: string, cb: (e: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: WizardApi = {
  probe: (opts) => ipcRenderer.invoke("probe", opts),
  versions: () => ipcRenderer.invoke("versions"),
  recommend: (features) => ipcRenderer.invoke("recommend", features),
  plan: (req) => ipcRenderer.invoke("plan", req),
  validatePatch: (patch) => ipcRenderer.invoke("validatePatch", patch),
  chooseFolder: (current) => ipcRenderer.invoke("chooseFolder", current),
  install: () => ipcRenderer.invoke("install"),
  cancelInstall: () => ipcRenderer.invoke("cancelInstall"),
  onInstallEvent: (cb) => subscribe<RunnerEvent>("install:event", cb),
  addToShellProfile: () => ipcRenderer.invoke("addToShellProfile"),
  copyReport: () => ipcRenderer.invoke("copyReport"),
  openExternal: (url) => ipcRenderer.invoke("openExternal", url),
  ai: {
    status: () => ipcRenderer.invoke("ai:status"),
    ask: (question, screen) => ipcRenderer.invoke("ai:ask", question, screen),
    reset: () => ipcRenderer.invoke("ai:reset"),
    onEvent: (cb) => subscribe<AiEvent>("ai:event", cb),
  },
};

contextBridge.exposeInMainWorld("api", api);
