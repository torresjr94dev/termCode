import { create } from "zustand";
import type { LucideIcon } from "lucide-react";
import type { DropZone } from "../lib/layout";

/** Una opción del menú contextual propio (el del webview traía «Recargar», que mata todas las terminales). */
export type MenuItem =
  | {
      label: string;
      icon?: LucideIcon;
      /** Atajo o dato a la derecha. */
      hint?: string;
      onSelect: () => void;
      disabled?: boolean;
    }
  | "separator";

export interface ContextMenuRequest {
  /** Coordenadas del clic (CSS, relativas a la ventana). */
  x: number;
  y: number;
  /** Para lectores de pantalla: de qué es el menú. */
  label: string;
  items: MenuItem[];
}

/** Qué busca el buscador: nombres de archivo o texto dentro de ellos. */
export type FinderMode = "files" | "text";

export interface FinderRequest {
  mode: FinderMode;
  /** Carpeta a la que se limita (relativa a la raíz del proyecto); `undefined` = la que tenga elegida. */
  dir?: string;
  /** Texto con el que empieza (p. ej. lo seleccionado en la terminal). */
  query?: string;
}

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  /** Se llama si se cancela (Esc, botón o clic fuera). */
  onCancel?: () => void;
  /** Decisiones de confianza: el foco empieza en Cancelar (un Enter de más no aprueba nada). */
  safeDefault?: boolean;
}

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
}

interface UiState {
  isPaletteOpen: boolean;
  isSettingsOpen: boolean;
  isOverviewOpen: boolean;
  isMissionOpen: boolean;
  /** El buscador (⌘P archivos, ⌘⇧F texto) abierto y con qué. */
  finder: FinderRequest | null;
  contextMenu: ContextMenuRequest | null;
  /** Detalle del sistema (CPU, GPU, memoria, procesos) sobre la barra de estado. */
  isSystemOpen: boolean;
  /** Diálogo de servidor SSH: nuevo o editar uno guardado. */
  sshDialog: { id?: string } | null;
  /** «Acerca de termCode» abierto; `checkUpdates`: buscar versión nueva al abrir. */
  about: { checkUpdates: boolean } | null;
  /** ⌘ mantenido: se muestran los atajos sobre la interfaz. */
  showHints: boolean;
  confirm: ConfirmRequest | null;
  toast: Toast | null;
  /** Panel con la barra de búsqueda abierta. */
  findPaneId: string | null;
  /** Panel bajo el cursor mientras se arrastran archivos. */
  dropPaneId: string | null;
  /** Un panel que se arrastra por su barra: sobre qué panel y en qué zona caería (null = en ninguno). */
  paneDrag: PaneDrag | null;
  /** Lo que hay bajo el ratón en la terminal: una imagen, un texto pegado o a dónde lleva un enlace. */
  hoverPreview: HoverPreviewRequest | null;
  /** Vistas previas fijadas (se quedan mientras escribes), la última encima. */
  pinnedPreviews: PinnedPreview[];

  setPaletteOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setOverviewOpen: (open: boolean) => void;
  setMissionOpen: (open: boolean) => void;
  openFinder: (request: FinderRequest) => void;
  closeFinder: () => void;
  openContextMenu: (request: ContextMenuRequest) => void;
  closeContextMenu: () => void;
  setSystemOpen: (open: boolean) => void;
  setSshDialog: (dialog: { id?: string } | null) => void;
  openAbout: (checkUpdates?: boolean) => void;
  closeAbout: () => void;
  setShowHints: (show: boolean) => void;
  askConfirm: (request: ConfirmRequest) => void;
  resolveConfirm: (accepted: boolean) => void;
  showToast: (text: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  setFindPane: (paneId: string | null) => void;
  setDropPane: (paneId: string | null) => void;
  setPaneDrag: (drag: PaneDrag | null) => void;
  setHoverPreview: (preview: HoverPreviewRequest | null) => void;
  /** Fija una vista previa en `x`/`y` (si ya estaba fijada, la trae al frente). */
  pinPreview: (target: PinnableTarget, x: number, y: number) => void;
  movePinnedPreview: (id: number, x: number, y: number) => void;
  unpinPreview: (id: number) => void;
}

/** Un texto pegado en un agente (Claude Code lo muestra como `[Pasted text #N +X lines]`). */
export interface PastedText {
  /** El texto (como mucho los primeros 256 KB). */
  text: string;
  /** Saltos de línea y caracteres del texto completo. */
  lines: number;
  chars: number;
  truncated: boolean;
}

export type PreviewTarget =
  | { kind: "image"; /** Ruta absoluta en este disco. */ path: string }
  | { kind: "text"; text: PastedText }
  | { kind: "link"; url: string; /** Lo que el enlace muestra en pantalla. */ text: string };

export type PinnableTarget = Extract<PreviewTarget, { kind: "image" | "text" }>;

export const canPin = (target: PreviewTarget): target is PinnableTarget => target.kind !== "link";

/** La misma cosa (el mismo enlace repintado, la misma imagen): la tarjeta no parpadea. */
export function sameTarget(a: PreviewTarget, b: PreviewTarget): boolean {
  if (a.kind === "image" && b.kind === "image") return a.path === b.path;
  if (a.kind === "text" && b.kind === "text") return a.text === b.text;
  if (a.kind === "link" && b.kind === "link") return a.url === b.url && a.text === b.text;
  return false;
}

export interface HoverPreviewRequest {
  target: PreviewTarget;
  /** Dónde estaba el ratón (CSS, relativo a la ventana): la tarjeta va al lado. */
  x: number;
  y: number;
}

export interface PinnedPreview {
  id: number;
  target: PinnableTarget;
  /** Esquina superior izquierda (CSS, relativa a la ventana). */
  x: number;
  y: number;
}

/** Fijadas a la vez como mucho: la más vieja se va al fijar otra. */
const MAX_PINNED = 4;
let pinSeq = 0;

export interface PaneDrag {
  sourceId: string;
  targetId: string | null;
  zone: DropZone | null;
}

let toastSeq = 0;
const TOAST_MS = 4500;

export const useUiStore = create<UiState>((set, get) => ({
  isPaletteOpen: false,
  isSettingsOpen: false,
  isOverviewOpen: false,
  isMissionOpen: false,
  finder: null,
  contextMenu: null,
  isSystemOpen: false,
  sshDialog: null,
  about: null,
  showHints: false,
  confirm: null,
  toast: null,
  findPaneId: null,
  dropPaneId: null,
  paneDrag: null,
  hoverPreview: null,
  pinnedPreviews: [],

  setPaletteOpen: (open) => set({ isPaletteOpen: open }),
  setSettingsOpen: (open) => set({ isSettingsOpen: open }),
  setOverviewOpen: (open) => set({ isOverviewOpen: open }),
  setMissionOpen: (open) => set({ isMissionOpen: open }),
  openFinder: (request) => set({ finder: request, contextMenu: null }),
  closeFinder: () => set({ finder: null }),
  openContextMenu: (request) => set({ contextMenu: request }),
  closeContextMenu: () => {
    if (get().contextMenu) set({ contextMenu: null });
  },
  setSystemOpen: (open) => set({ isSystemOpen: open }),
  setSshDialog: (dialog) => set({ sshDialog: dialog }),
  // Lo que estuviera abierto encima (paleta, ajustes) se cierra: «Acerca de» va al frente.
  openAbout: (checkUpdates = false) => set({ about: { checkUpdates }, isPaletteOpen: false, isSettingsOpen: false, contextMenu: null }),
  closeAbout: () => set({ about: null }),
  setShowHints: (show) => {
    if (get().showHints !== show) set({ showHints: show });
  },
  askConfirm: (request) => set({ confirm: request }),
  resolveConfirm: (accepted) => {
    const request = get().confirm;
    set({ confirm: null });
    if (accepted) request?.onConfirm();
    else request?.onCancel?.();
  },

  showToast: (text, tone = "info") => {
    const id = ++toastSeq;
    set({ toast: { id, text, tone } });
    setTimeout(() => get().dismissToast(id), TOAST_MS);
  },
  dismissToast: (id) => {
    if (get().toast?.id === id) set({ toast: null });
  },

  setFindPane: (paneId) => set({ findPaneId: paneId }),
  setDropPane: (paneId) => {
    if (get().dropPaneId !== paneId) set({ dropPaneId: paneId });
  },
  // Llega en cada movimiento del puntero: sin cambios no hay re-render.
  setPaneDrag: (drag) => {
    const current = get().paneDrag;
    if (current === drag) return;
    if (current && drag && current.sourceId === drag.sourceId && current.targetId === drag.targetId && current.zone === drag.zone) return;
    set({ paneDrag: drag });
  },
  setHoverPreview: (preview) => {
    if (get().hoverPreview !== preview) set({ hoverPreview: preview });
  },
  pinPreview: (target, x, y) => {
    const pinned = get().pinnedPreviews;
    const existing = pinned.find((p) => sameTarget(p.target, target));
    const card = existing ?? { id: ++pinSeq, target, x, y };
    set({ pinnedPreviews: [...pinned.filter((p) => p !== existing), card].slice(-MAX_PINNED), hoverPreview: null });
  },
  movePinnedPreview: (id, x, y) =>
    set({ pinnedPreviews: get().pinnedPreviews.map((p) => (p.id === id ? { ...p, x, y } : p)) }),
  unpinPreview: (id) => set({ pinnedPreviews: get().pinnedPreviews.filter((p) => p.id !== id) }),
}));
