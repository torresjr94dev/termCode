import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { ApprovalDecision, ApprovalRequest } from "../store/approvalStore";
import { IS_WINDOWS } from "./shortcuts";
import type { AgentActivity, AgentAttention, AgentSessionEvent, AgentStatus, AgentsInfo, ProcessUsage, ShellInfo, SystemStats, UsageSnapshot } from "../types/layout";

/** `false` en un navegador normal (p. ej. el harness de pruebas): todo se vuelve no-op. */
export const IS_TAURI = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!IS_TAURI) return null;
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    console.warn(`[termCode] ${command} falló:`, err);
    return null;
  }
}

async function on<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  if (!IS_TAURI) return () => {};
  try {
    return await listen<T>(event, (e) => handler(e.payload));
  } catch (err) {
    console.warn(`[termCode] no se pudo escuchar ${event}:`, err);
    return () => {};
  }
}

export const ipc = {
  usageGet: () => call<UsageSnapshot>("usage_get"),
  usageRefresh: () => call<void>("usage_refresh"),
  agentsInfo: () => call<AgentsInfo>("agents_info"),
  /** Los `Host` concretos de ~/.ssh/config. */
  sshHosts: () => call<import("./ssh").SshHost[]>("ssh_hosts"),
  /** Shells instaladas, la predeterminada primero. */
  shells: () => call<ShellInfo[]>("shells_available"),
  /** `processes`: también los que más memoria usan (recorre todos los procesos). */
  systemStats: (processes: boolean) => call<SystemStats>("system_stats", { processes }),
  /** Los que más usan, por memoria o CPU (detalle del sistema). */
  systemProcesses: (sort: "memory" | "cpu", limit: number) => call<ProcessUsage[]>("system_processes", { sort, limit }),
  /** SIGTERM a un proceso tuyo. Lanza un error legible si no se puede. */
  async processTerminate(pid: number): Promise<void> {
    if (!IS_TAURI) throw new Error("Solo disponible en la app de escritorio.");
    await invoke("process_terminate", { pid });
  },
  /** `iCloud Drive`, `Dropbox`… si la carpeta está sincronizada con una nube; null si es local. */
  cloudProvider: (path: string) => call<string | null>("fs_cloud_provider", { path }),

  /** Lanza un error legible: el llamador lo muestra al usuario. */
  async worktreeCreate(cwd: string, label: string): Promise<string> {
    if (!IS_TAURI) throw new Error("Solo disponible en la app de escritorio.");
    return invoke<string>("git_worktree_create", { cwd, label });
  },

  /** Abre un archivo en el editor configurado (lanza un error legible si no hay). */
  async openInEditor(path: string, line: number | null, editor: string): Promise<void> {
    if (!IS_TAURI) throw new Error("Solo disponible en la app de escritorio.");
    await invoke("open_in_editor", { path, line, column: null, editor });
  },

  onUsage: (handler: (snapshot: UsageSnapshot) => void) => on("usage-updated", handler),
  onAgentStatus: (handler: (status: AgentStatus) => void) => on("agent-status", handler),
  onAgentAttention: (handler: (attention: AgentAttention) => void) => on("agent-attention", handler),
  onAgentActivity: (handler: (activity: AgentActivity) => void) => on("agent-activity", handler),
  onAgentSession: (handler: (session: AgentSessionEvent) => void) => on("agent-session", handler),
  approvalDecide: async (id: string, decision: ApprovalDecision, message?: string): Promise<void> => {
    if (!IS_TAURI) return;
    await invoke("approval_decide", { id, decision, message: message ?? null });
  },
  approvalsSetEnabled: (enabled: boolean) => call<void>("approvals_set_enabled", { enabled }),
  approvalsPending: () => call<ApprovalRequest[]>("approvals_pending"),
  onApprovalRequest: (handler: (request: ApprovalRequest) => void) => on("approval-request", handler),
  onApprovalClosed: (handler: (closed: { id: string }) => void) => on("approval-closed", handler),
  paneSetTitle: (paneId: string, title: string) => call<void>("pane_set_title", { paneId, title }),
  setUnsaved: (unsaved: boolean) => call<void>("editor_set_unsaved", { unsaved }),
  /** Rutas de lo copiado en Finder o el Explorador (vacío si no hay). */
  clipboardFiles: () => call<string[]>("clipboard_files"),
  /** La imagen del portapapeles del sistema (macOS y Windows), guardada desde el backend (null si no hay). */
  clipboardImage: async (): Promise<string | null> => {
    if (!IS_TAURI) return null;
    return invoke<string | null>("clipboard_image");
  },
  /** Guarda una imagen pegada y devuelve su ruta. Lanza un error legible. */
  async saveClipboardImage(bytes: Uint8Array): Promise<string> {
    if (!IS_TAURI) throw new Error("Solo disponible en la app de escritorio.");
    return invoke<string>("clipboard_save_image", bytes);
  },
  /** Bytes de una imagen del disco para la vista previa de la terminal. Lanza un error legible. */
  async imagePreview(path: string): Promise<ArrayBuffer> {
    if (!IS_TAURI) throw new Error("Solo disponible en la app de escritorio.");
    return invoke<ArrayBuffer>("fs_image_preview", { path });
  },
  quitApp: () => call<void>("app_quit"),
  onQuitRequested: (handler: () => void) => on<null>("quit-requested", handler),
};

/** Comillas POSIX: rutas con espacios o comillas llegan intactas a la shell. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Una ruta lista para pegar en la shell del sistema (PowerShell en Windows). */
export function quotePath(value: string): string {
  return IS_WINDOWS ? powershellQuote(value) : shellQuote(value);
}

/**
 * Comillas de PowerShell: dentro de `'…'` solo la comilla simple se escribe
 * doble. PowerShell también cierra con las tipográficas (`’`, como en
 * «Jorge’s MacBook Air»): cada una se duplica tal cual, sin cambiar la ruta.
 */
export function powershellQuote(value: string): string {
  return `'${value.replace(/['‘’‚‛]/g, (quote) => quote + quote)}'`;
}
