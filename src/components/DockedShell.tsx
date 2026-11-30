import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronUp, Plus, SquareTerminal, X } from "lucide-react";
import { MAX_DRAWER_SHELLS, useTerminalStore } from "../store/terminalStore";
import { terminalManager } from "../terminal/TerminalManager";
import { useRunningCommand } from "../terminal/useRunningCommand";
import { actions } from "../lib/actions";
import { cn } from "../lib/layout";
import { startDividerDrag } from "../lib/dividerDrag";
import { basename, tildify } from "../lib/paths";
import { shortcutLabel } from "../lib/shortcuts";
import { shortCommand } from "../lib/identity";
import type { DrawerShell, PaneDrawer, PaneNode } from "../types/layout";
import { IconButton } from "./ui";
import { PortChips } from "./PortChips";
import { ShellStartup, useWatchedShell } from "./ShellStartup";

/** Carpeta en vivo de una shell acoplada (OSC 7), con re-render al cambiar. */
function useShellCwd(id: string): string | null {
  const subscribe = React.useCallback(
    (listener: () => void) => terminalManager.getTracker(id)?.subscribe(listener) ?? (() => {}),
    [id],
  );
  return useSyncExternalStore(subscribe, () => terminalManager.knownCwd(id));
}

/**
 * La terminal acoplada abajo del agente, en su carpeta: correr tests o ver git
 * sin dividir el panel ni perder de vista al agente. Puede llevar varias
 * shells en pestañas (su «+», o ⌘T con el foco en ella). Plegada queda una
 * barra (las shells siguen vivas); cerrar una pestaña termina su proceso, y
 * cerrar la última se lleva la terminal acoplada.
 */
export const DockedShell: React.FC<{
  pane: PaneNode;
  drawer: PaneDrawer;
}> = ({ pane, drawer }) => {
  const project = useTerminalStore((s) => s.paneProject[pane.id]);
  const toggleDrawer = useTerminalStore((s) => s.toggleDrawer);
  const setDrawerRatio = useTerminalStore((s) => s.setDrawerRatio);
  const [dragging, setDragging] = useState(false);
  // La primera arranca donde está el agente; las demás, donde estaba la del frente al abrirlas.
  const [agentCwd] = useState(() => project?.cwd ?? pane.cwd);
  const active = drawer.shells.find((shell) => shell.id === drawer.activeId) ?? drawer.shells[0];
  const liveCwd = useShellCwd(active.id);
  const running = useRunningCommand(active.id);
  const cwd = liveCwd ?? active.cwd ?? agentCwd;
  const tabbed = drawer.shells.length > 1;
  const full = drawer.shells.length >= MAX_DRAWER_SHELLS;

  const select = (id: string) => actions.selectAgentShell(pane.id, id);
  const close = (id: string) => actions.closeAgentShell(id);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setDragging(true);
    // La terminal acoplada (la sección de abajo) mide `ratio`: crece al subir el cursor.
    startDividerDrag(e.currentTarget, e, {
      axis: "y",
      start: drawer.ratio,
      sized: e.currentTarget.nextElementSibling,
      sign: -1,
      onRatio: (ratio) => setDrawerRatio(pane.id, ratio),
      onEnd: () => setDragging(false),
    });
  };

  const header = (
    <div className="flex h-7 shrink-0 items-center gap-2 pl-3 pr-1">
      <SquareTerminal size={12.5} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-ink-3" />
      {tabbed ? (
        <ShellTabs drawer={drawer} agentCwd={agentCwd} onSelect={select} onClose={close} />
      ) : (
        <span className="shrink-0 text-[12px] font-medium text-ink-2">Terminal</span>
      )}
      <IconButton
        icon={Plus}
        label={full ? `Caben ${MAX_DRAWER_SHELLS} terminales por agente` : "Otra terminal, en esta carpeta"}
        shortcut={shortcutLabel("newTab")}
        size="sm"
        disabled={full}
        onClick={() => actions.newAgentShell(pane.id)}
      />
      {cwd && (
        <span title={cwd} className="min-w-0 shrink truncate font-mono text-[11px] text-ink-3">
          {tildify(cwd, terminalManager.getHome())}
        </span>
      )}
      {running && !tabbed && <span className="min-w-0 shrink-[2] truncate font-mono text-[11px] text-accent">▸ {shortCommand(running, 3)}</span>}
      <PortChips paneId={active.id} max={2} />
      <span className="flex-1" />
      <IconButton
        icon={drawer.open ? ChevronDown : ChevronUp}
        label={drawer.open ? "Plegar la terminal" : "Mostrar la terminal"}
        shortcut={shortcutLabel("agentShell")}
        size="sm"
        onClick={() => {
          toggleDrawer(pane.id);
          // Plegada, el teclado vuelve al agente; desplegada, a la shell del frente.
          requestAnimationFrame(() => terminalManager.focus(drawer.open ? pane.id : active.id));
        }}
      />
      {!tabbed && (
        <IconButton icon={X} tone="danger" label="Cerrar la terminal (termina su proceso)" size="sm" onClick={() => close(active.id)} />
      )}
    </div>
  );

  if (!drawer.open) {
    return (
      <div data-drawer className="shrink-0 border-t border-line bg-chrome/60">
        {header}
      </div>
    );
  }

  return (
    <>
      <div
        role="separator"
        tabIndex={0}
        aria-label="Redimensionar la terminal acoplada"
        aria-orientation="horizontal"
        aria-valuemin={15}
        aria-valuemax={75}
        aria-valuenow={Math.round(drawer.ratio * 100)}
        data-dragging={dragging || undefined}
        onPointerDown={startDrag}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          setDrawerRatio(pane.id, drawer.ratio + (e.key === "ArrowUp" ? 0.05 : -0.05));
        }}
        // Encima del borde, sin abrir un hueco dentro del panel.
        className="divider z-10 -my-1"
      />
      <section
        data-drawer
        aria-label="Terminal acoplada"
        className={cn("flex min-h-0 flex-col border-t border-line bg-canvas", dragging && "select-none")}
        style={{ flex: `${drawer.ratio} 1 0px` }}
      >
        <div className="bg-chrome/60">{header}</div>
        <div className="relative min-h-0 flex-1">
          {/* Todas montadas, solo la del frente a la vista: cambiar de pestaña no corta ni redibuja nada. */}
          {drawer.shells.map((shell) => (
            <ShellView key={shell.id} shell={shell} cwd={shell.cwd ?? agentCwd} front={shell.id === active.id} />
          ))}
        </div>
      </section>
    </>
  );
};

/** Una shell acoplada: su propio contenedor (attach mueve el xterm a él), oculto si no está al frente. */
const ShellView: React.FC<{ shell: DrawerShell; cwd?: string; front: boolean }> = ({ shell, cwd, front }) => {
  const termRef = useRef<HTMLDivElement | null>(null);
  const watchedShell = useWatchedShell({});
  // La carpeta de arranque solo cuenta para la primera vez (después manda la shell).
  const [startCwd] = useState(cwd);

  useEffect(() => {
    const node = termRef.current;
    if (!node) return;
    terminalManager.attach(shell.id, node, { cwd: startCwd });
    // Oculta mide 0: fit no hace nada (no encoge la PTY); al volver al frente, ajusta.
    const observer = new ResizeObserver(() => terminalManager.fit(shell.id));
    observer.observe(node);
    return () => observer.disconnect();
  }, [shell.id, startCwd]);

  return (
    <div data-drawer-shell={shell.id} hidden={!front} className="absolute inset-0">
      <div ref={termRef} className="absolute inset-0 overflow-hidden" />
      {watchedShell && front && <ShellStartup id={shell.id} shellName={watchedShell} />}
    </div>
  );
};

/** Las pestañas de las shells acopladas (con dos o más). Clic central también cierra. */
const ShellTabs: React.FC<{
  drawer: PaneDrawer;
  agentCwd?: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}> = ({ drawer, agentCwd, onSelect, onClose }) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  // Flechas entre pestañas (patrón tablist de WAI-ARIA): la del frente es la única con Tab.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const ids = drawer.shells.map((shell) => shell.id);
    const at = ids.indexOf(drawer.activeId);
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
    onSelect(ids[next]);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-shell-tab="${ids[next]}"]`)?.focus());
  };
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Terminales del agente"
      onKeyDown={onKeyDown}
      className="flex min-w-0 shrink items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
    >
      {drawer.shells.map((shell, i) => (
        <ShellTab
          key={shell.id}
          shell={shell}
          index={i + 1}
          fallbackCwd={shell.cwd ?? agentCwd}
          selected={shell.id === drawer.activeId}
          onSelect={() => onSelect(shell.id)}
          onClose={() => onClose(shell.id)}
        />
      ))}
    </div>
  );
};

const ShellTab: React.FC<{
  shell: DrawerShell;
  index: number;
  fallbackCwd?: string;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
}> = ({ shell, index, fallbackCwd, selected, onSelect, onClose }) => {
  const running = useRunningCommand(shell.id);
  const cwd = useShellCwd(shell.id) ?? fallbackCwd;
  // Lo que corre manda (se ve en una pestaña de atrás); si nada, su carpeta. El número las
  // distingue cuando dos están en la misma carpeta (lo normal: la nueva arranca donde la otra).
  const label = running ? `▸ ${shortCommand(running, 2)}` : (cwd && basename(cwd)) || "Terminal";
  return (
    <div
      className={cn(
        "group flex h-[22px] max-w-[180px] shrink-0 items-center rounded-md border text-[11.5px]",
        selected ? "border-line-strong bg-canvas text-ink" : "border-transparent text-ink-3 hover:bg-hover hover:text-ink-2",
      )}
    >
      <button
        type="button"
        role="tab"
        data-shell-tab={shell.id}
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        title={cwd ?? undefined}
        onClick={onSelect}
        onAuxClick={(e) => {
          if (e.button === 1) onClose();
        }}
        className={cn("min-w-0 truncate pl-1.5 pr-1 font-mono", running && "text-accent")}
      >
        <span className="mr-1 text-ink-3">{index}</span>
        {label}
      </button>
      <button
        type="button"
        aria-label={`Cerrar la terminal ${index}, ${label} (termina su proceso)`}
        title="Cerrar (termina su proceso)"
        tabIndex={-1}
        onClick={onClose}
        className={cn(
          "mr-0.5 grid size-4 shrink-0 place-items-center rounded text-ink-3 hover:bg-hover hover:text-signal",
          !selected && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
      >
        <X size={11} strokeWidth={2.2} aria-hidden="true" />
      </button>
    </div>
  );
};
