import React, { useCallback, useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Header } from "./components/Header";
import { Sidebar } from "./components/Sidebar";
import { SplitView } from "./components/SplitView";
import { UsagePopover } from "./components/UsagePopover";
import { CommandPalette } from "./components/CommandPalette";
import { StatusBar } from "./components/StatusBar";
import { ConfirmDialog, ToastHost } from "./components/Overlays";
import { HoverPreview } from "./components/HoverPreview";
import { PinnedPreviews } from "./components/PinnedPreviews";
import { ProjectPanel } from "./components/project/ProjectPanel";
import { Viewer } from "./components/project/Viewer";
import { PrDialog } from "./components/project/PrDialog";
import { SwitchBranchDialog } from "./components/project/SwitchBranchDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { AboutDialog } from "./components/About";
import { ThemeBackdrop } from "./components/ThemeBackdrop";
import { FestiveLayer } from "./components/festive/Festive";
import { MissionControl } from "./components/MissionControl";
import { FileFinder } from "./components/FileFinder";
import { ContextMenu } from "./components/ContextMenu";
import { toggleFinder } from "./lib/finder";
import { Overview } from "./components/Overview";
import { ShortcutHints } from "./components/ShortcutHints";
import { Welcome } from "./components/Welcome";
import { ApprovalTray } from "./components/ApprovalTray";
import { SystemPopover } from "./components/SystemMonitor";
import { SshDialog } from "./components/SshDialog";
import { useTerminalStore, visibleTerminals } from "./store/terminalStore";
import { useProjectStore } from "./store/projectStore";
import { useUiStore } from "./store/uiStore";
import { settingsNow } from "./store/settingsStore";
import { terminalManager } from "./terminal/TerminalManager";
import { actions } from "./lib/actions";
import { closeActiveFileTab, hasUnsavedEdits, openBranchPicker, openProject, unsavedTabs } from "./lib/project";
import { ipc } from "./lib/ipc";
import { IS_TAURI } from "./lib/ipc";
import { pasteFromClipboard } from "./lib/clipboardPaste";
import { collectPanes } from "./lib/layout";
import { IS_MAC, matchShortcut, matchTabIndex, type ShortcutId } from "./lib/shortcuts";

const SHORTCUT_HANDLERS: Record<Exclude<ShortcutId, "palette">, () => unknown> = {
  newTab: actions.newTab,
  closePane: () => actions.closePane(),
  splitRight: actions.splitRight,
  splitDown: actions.splitDown,
  nextPane: () => actions.focusPaneOffset(1),
  prevPane: () => actions.focusPaneOffset(-1),
  toggleSidebar: actions.toggleSidebar,
  toggleUsage: actions.toggleUsage,
  toggleBroadcast: actions.toggleBroadcast,
  find: actions.toggleFind,
  fontBigger: actions.fontBigger,
  fontSmaller: actions.fontSmaller,
  fontReset: actions.fontReset,
  projectFiles: () => openProject("files"),
  projectChanges: () => openProject("changes"),
  prevCommand: () => actions.jumpCommand(-1),
  nextCommand: () => actions.jumpCommand(1),
  zoomPane: actions.toggleZoom,
  reopenClosed: actions.reopenClosed,
  settings: actions.openSettings,
  overview: () => useUiStore.getState().setOverviewOpen(!useUiStore.getState().isOverviewOpen),
  missionControl: () => useUiStore.getState().setMissionOpen(!useUiStore.getState().isMissionOpen),
  fileFinder: () => toggleFinder("files"),
  searchText: () => toggleFinder("text"),
  switchBranch: openBranchPicker,
  nextAttention: actions.focusNextAttention,
  agentShell: () => actions.toggleAgentShell(),
};

const EDITOR_OWNED = new Set<ShortcutId>(["find", "splitRight", "prevCommand", "nextCommand"]);

/**
 * Teclas con las que WebView2 recarga o imprime la vista (en macOS no hay).
 * Recargar cierra todas las terminales y agentes. Dentro de xterm, F5 y
 * Ctrl+R son de la shell (xterm las envía y las consume); Ctrl+Shift+R no, y
 * está junto a los atajos Ctrl+Shift de termCode.
 */
function isBrowserAccelerator(e: KeyboardEvent): boolean {
  if (IS_MAC || import.meta.env.DEV || e.altKey || e.metaKey) return false;
  const key = e.key.toLowerCase();
  if (e.ctrlKey && e.shiftKey && key === "r") return true;
  const inTerminal = e.target instanceof Element && Boolean(e.target.closest(".xterm"));
  if (inTerminal) return false;
  return e.key === "F5" || (e.ctrlKey && !e.shiftKey && (key === "r" || key === "p"));
}

function focusActivePane() {
  // El visor encima de las terminales se queda con el teclado (Esc lo cierra, ⌘F busca);
  // acoplado a su lado, las terminales siguen a mano.
  const { viewer, viewerDock } = useProjectStore.getState();
  if (viewer && !viewerDock.docked) return;
  const { tabs, activeTabId } = useTerminalStore.getState();
  const tab = tabs.find((t) => t.id === activeTabId);
  if (tab) terminalManager.focus(tab.activePaneId);
}

/** Panel bajo un punto de la ventana (coordenadas CSS). */
function paneAt(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y);
  return el?.closest<HTMLElement>("[data-pane-id]")?.dataset.paneId ?? null;
}

/**
 * Arrastrar archivos sobre un panel pega sus rutas escapadas (p. ej. una
 * captura de pantalla directo a Claude Code).
 */
function useFileDrop() {
  useEffect(() => {
    if (!IS_TAURI) return;
    const setDropPane = useUiStore.getState().setDropPane;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    getCurrentWebview()
      .onDragDropEvent(({ payload }) => {
        if (payload.type === "leave") {
          setDropPane(null);
          return;
        }
        const scale = window.devicePixelRatio || 1;
        const paneId = paneAt(payload.position.x / scale, payload.position.y / scale);
        if (payload.type === "drop") {
          setDropPane(null);
          if (!paneId || !payload.paths.length) return;
          terminalManager.pastePaths(paneId, payload.paths);
          useTerminalStore.getState().setActivePane(paneId);
        } else {
          setDropPane(paneId);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((err) => console.warn("[termCode] drag & drop no disponible:", err));

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}

/**
 * El menú del clic derecho del webview no sirve en una app: fuera de los
 * campos de texto solo trae «Recargar» (cierra todas las terminales y agentes)
 * y, sobre un enlace, «Abrir enlace» (saca a la app de su página). Se quita
 * ahí; donde hay algo que hacer, cada componente abre el suyo (ContextMenu).
 * Se conserva en campos de texto, el editor y la terminal (Copiar, Pegar) y
 * sobre texto seleccionado (Copiar). En desarrollo, Shift+clic derecho lo
 * muestra igual (Inspeccionar elemento).
 */
function useNativeMenuGuard() {
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || (import.meta.env.DEV && e.shiftKey)) return;
      const target = e.target instanceof Element ? e.target : null;
      // Sobre un enlace el menú nativo trae «Abrir enlace», que navega la vista: nunca.
      const onLink = Boolean(target?.closest("a[href]"));
      if (!onLink && target?.closest("input, textarea, [contenteditable]:not([contenteditable='false']), .cm-editor, .xterm")) return;
      const selection = window.getSelection();
      if (!onLink && target && selection && !selection.isCollapsed && selection.toString().trim() && selection.containsNode(target, true)) return;
      e.preventDefault();
      useUiStore.getState().closeContextMenu();
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);
}

/** Pegar capturas y archivos copiados (xterm solo sabe pegar texto). */
function useRichPaste() {
  useEffect(() => {
    terminalManager.setRichPasteHandler((paneId, clip) => void pasteFromClipboard(paneId, clip));
    return () => terminalManager.setRichPasteHandler(null);
  }, []);
}

/** «Acerca de termCode» y «Buscar actualizaciones…» del menú de la app (macOS). */
function useAppMenu() {
  useEffect(() => {
    if (!IS_TAURI) return;
    let disposed = false;
    const unlisten: Array<() => void> = [];
    const keep = (fn: () => void) => (disposed ? fn() : unlisten.push(fn));
    void import("@tauri-apps/api/event").then(({ listen }) => {
      listen("menu-about", () => useUiStore.getState().openAbout(false))
        .then(keep)
        .catch(() => {});
      listen("menu-check-updates", () => useUiStore.getState().openAbout(true))
        .then(keep)
        .catch(() => {});
    });
    return () => {
      disposed = true;
      unlisten.forEach((fn) => fn());
    };
  }, []);
}

/** Cerrar la ventana o salir con un archivo sin guardar: se pregunta antes. */
function useQuitGuard() {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void ipc
      .onQuitRequested(() => {
        if (!hasUnsavedEdits()) {
          void ipc.quitApp();
          return;
        }
        const pending = unsavedTabs().map((t) => t.path);
        useUiStore.getState().askConfirm({
          title: "¿Salir sin guardar?",
          body: `${pending.length === 1 ? "Hay un archivo" : `Hay ${pending.length} archivos`} con cambios sin guardar en el visor (${pending.join(", ")}). Si sales ahora, se pierden.`,
          confirmLabel: "Salir sin guardar",
          onConfirm: () => void ipc.quitApp(),
        });
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}

export const App: React.FC = () => {
  const isPaletteOpen = useUiStore((s) => s.isPaletteOpen);
  const setPaletteOpen = useUiStore((s) => s.setPaletteOpen);

  const tabs = useTerminalStore((s) => s.tabs);
  const activeTabId = useTerminalStore((s) => s.activeTabId);
  const isBroadcastEnabled = useTerminalStore((s) => s.isBroadcastEnabled);

  useFileDrop();
  useRichPaste();
  useNativeMenuGuard();
  useQuitGuard();
  useAppMenu();

  const closePalette = useCallback(() => {
    setPaletteOpen(false);
    focusActivePane();
  }, [setPaletteOpen]);

  const closeUsage = useCallback(() => {
    if (useTerminalStore.getState().isUsageDrawerOpen) actions.toggleUsage();
    focusActivePane();
  }, []);

  // Fase de captura: el atajo se consume antes de que xterm lo envíe al PTY.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isBrowserAccelerator(e)) {
        e.preventDefault();
        return;
      }
      const shortcut = matchShortcut(e);
      const tabIndex = shortcut ? null : matchTabIndex(e);
      if (!shortcut && tabIndex === null) return;

      // En el editor de archivos, estos acordes son del editor (buscar, siguiente
      // coincidencia, inicio/fin del documento), no de la terminal de atrás.
      const target = e.target instanceof Element ? e.target : null;
      if (shortcut && EDITOR_OWNED.has(shortcut) && target?.closest(".cm-editor")) return;

      e.preventDefault();
      e.stopPropagation();

      const ui = useUiStore.getState();
      if (shortcut === "palette") {
        ui.setPaletteOpen(!ui.isPaletteOpen);
        if (ui.isPaletteOpen) focusActivePane();
        return;
      }
      // Con la paleta o un diálogo abiertos, el resto de atajos no debe actuar a ciegas.
      if (ui.isPaletteOpen || ui.confirm || ui.isSettingsOpen || ui.about || !settingsNow().onboardingDone) return;
      if (useProjectStore.getState().pendingSwitch) return;
      if (ui.finder && shortcut !== "fileFinder" && shortcut !== "searchText") return;
      if (ui.isOverviewOpen && shortcut !== "overview") return;
      if (ui.isMissionOpen && shortcut !== "missionControl") return;

      // ⌘W en el visor cierra la pestaña del archivo, no el panel que está debajo.
      if (shortcut === "closePane" && target?.closest("[data-viewer]")) closeActiveFileTab();
      // En la terminal acoplada, ⌘W cierra la pestaña que tiene el foco (no al agente de arriba)
      // y ⌘T abre otra junto a ella (no una pestaña de termCode).
      else if ((shortcut === "closePane" || shortcut === "newTab") && target?.closest("[data-drawer]")) {
        const paneId = target.closest<HTMLElement>("[data-pane-id]")?.dataset.paneId;
        const store = useTerminalStore.getState();
        const pane = paneId ? store.tabs.flatMap((t) => collectPanes(t.root)).find((p) => p.id === paneId) : undefined;
        if (pane?.drawer && shortcut === "newTab") actions.newAgentShell(pane.id);
        else if (pane?.drawer) actions.closeAgentShell(target.closest<HTMLElement>("[data-drawer-shell]")?.dataset.drawerShell ?? pane.drawer.activeId);
      }
      else if (shortcut === "toggleUsage" && useTerminalStore.getState().isUsageDrawerOpen) closeUsage();
      else if (shortcut) void SHORTCUT_HANDLERS[shortcut]();
      else if (tabIndex !== null) actions.goToTab(tabIndex);
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [closeUsage]);

  // Al cambiar de pestaña: foco al panel activo y WebGL solo donde se ve.
  // (El ResizeObserver de cada panel se encarga del fit al volverse visible.)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const active = useTerminalStore.getState().tabs.find((t) => t.id === activeTabId);
      terminalManager.syncRenderers(visibleTerminals(active));
      focusActivePane();
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTabId, tabs.length]);

  return (
    <div className="flex h-full w-full overflow-hidden bg-window text-ink">
      <ThemeBackdrop />
      <FestiveLayer />
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenPalette={() => setPaletteOpen(true)} />

        {/* Las tarjetas (terminales, visor, proyecto) flotan sobre el vidrio con 8 px de aire. */}
        <div className="flex min-h-0 flex-1 gap-2 px-2">
          {/* Sin fondo propio: cada panel pinta el suyo (con glass, un solo velo sobre el escritorio). */}
          <main className="relative flex min-w-0 flex-1">
            <div className="relative min-w-0 flex-1">
              {tabs.map((tab) => (
                <div key={tab.id} hidden={tab.id !== activeTabId} className="absolute inset-0">
                  <SplitView node={tab.root} activePaneId={tab.activePaneId} zoomedPaneId={tab.zoomedPaneId} />
                </div>
              ))}
              {/* Broadcast es peligroso: el marco rojo no se puede pasar por alto */}
              {isBroadcastEnabled && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20 rounded-xl shadow-[inset_0_0_0_1.5px_var(--color-signal)]"
                />
              )}
            </div>
            {/* Diffs, archivos y salidas: encima de las terminales o acoplados a su lado. */}
            <Viewer />
          </main>
          <ProjectPanel />
        </div>

        <StatusBar />
      </div>

      <UsagePopover onClose={closeUsage} />
      <CommandPalette isOpen={isPaletteOpen} onClose={closePalette} />
      <PrDialog />
      <SwitchBranchDialog onSettled={focusActivePane} />
      <SettingsDialog onClosed={focusActivePane} />
      <AboutDialog onClosed={focusActivePane} />
      <MissionControl onClosed={focusActivePane} />
      <FileFinder onClosed={focusActivePane} />
      <Overview onClosed={focusActivePane} />
      <ShortcutHints />
      <Welcome onClosed={focusActivePane} />
      <ApprovalTray />
      <SystemPopover />
      <SshDialog onClosed={focusActivePane} />
      <ContextMenu />
      <ConfirmDialog onSettled={focusActivePane} />
      <ToastHost />
      <PinnedPreviews />
      <HoverPreview />
    </div>
  );
};

export default App;
