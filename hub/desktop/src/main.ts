/**
 * Le hub dans sa propre fenêtre. L'application n'a aucun pont vers la page : elle affiche le site du hub, garde la connexion et envoie les
 * autres liens au navigateur.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, Menu, screen, session, shell, type MenuItemConstructorOptions } from "electron";
import { hubOrigin, isApp, isExternal, MIN_HEIGHT, MIN_WIDTH, opening, readBounds, startBounds } from "./rules";

declare const HUB_URL: string;
/** L'adresse vient de la fabrication. Lancée depuis le dépôt, l'application accepte une autre adresse pour un essai. */
const ORIGIN = hubOrigin((!app.isPackaged && process.env.HUB_URL) || HUB_URL);
const OFFLINE = join(__dirname, "offline.html");
const isMac = process.platform === "darwin";
const PLUM = "#150e19";
let win: BrowserWindow | null = null;

const stateFile = () => join(app.getPath("userData"), "fenetre.json");
const readState = () => {
  try {
    return readBounds(readFileSync(stateFile(), "utf8"));
  } catch {
    return readBounds("");
  }
};
const openExternal = (url: string) => {
  if (isExternal(url)) void shell.openExternal(url).catch(() => undefined);
};

function show(): void {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(): void {
  const state = readState();
  const w = new BrowserWindow({
    ...startBounds(state.bounds, screen.getAllDisplays().map((d) => d.workArea)),
    minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT, show: false, title: "Aïssa Events", backgroundColor: PLUM, autoHideMenuBar: true,
    ...(process.platform === "linux" ? { icon: join(__dirname, "icon.png") } : {}),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true },
  });
  win = w;
  if (state.maximized) w.maximize();
  w.once("ready-to-show", () => w.show());
  w.on("close", () => {
    try {
      writeFileSync(stateFile(), JSON.stringify({ bounds: w.getNormalBounds(), maximized: w.isMaximized() }));
    } catch {
      // dossier protégé : la fenêtre s'ouvrira au centre
    }
  });
  w.on("closed", () => {
    if (win === w) win = null;
  });
  // -3 : chargement interrompu par un autre, pas une panne
  w.webContents.on("did-fail-load", (_e, code, _text, _url, main) => {
    if (main && code !== -3) void w.loadFile(OFFLINE, { query: { hub: ORIGIN } });
  });
  w.webContents.on("render-process-gone", (_e, d) => {
    if (d.reason !== "clean-exit") void w.loadURL(ORIGIN).catch(() => undefined);
  });
  // le clic droit propose de copier et de coller, et corrige l'orthographe
  w.webContents.on("context-menu", (_e, p) => {
    const items: MenuItemConstructorOptions[] = [
      ...p.dictionarySuggestions.slice(0, 4).map((s): MenuItemConstructorOptions => ({ label: s, click: () => w.webContents.replaceMisspelling(s) })),
      ...(p.dictionarySuggestions.length ? [{ type: "separator" } as const] : []),
      ...(p.isEditable ? [{ role: "cut", label: "Couper", enabled: p.editFlags.canCut } as const] : []),
      ...(p.selectionText || p.isEditable ? [{ role: "copy", label: "Copier", enabled: p.editFlags.canCopy } as const] : []),
      ...(p.isEditable ? [{ role: "paste", label: "Coller", enabled: p.editFlags.canPaste } as const] : []),
    ];
    if (items.length) Menu.buildFromTemplate(items).popup({ window: w });
  });
  void w.loadURL(ORIGIN).catch(() => undefined);
}

function guard(): void {
  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-navigate", (event) => {
      if (isApp(event.url, ORIGIN)) return;
      event.preventDefault();
      openExternal(event.url);
    });
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      const kind = opening(url, ORIGIN);
      if (kind === "navigateur") openExternal(url);
      if (kind !== "fenetre" && kind !== "apercu") return { action: "deny" };
      return { action: "allow", overrideBrowserWindowOptions: { width: 1100, height: 850, minWidth: 400, backgroundColor: "#ffffff", autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    });
  });
}

/** L'appareil photo et la copie, pour les pages du hub seulement. */
function permissions(): void {
  const allowed = (permission: string, from: string) => ["media", "clipboard-sanitized-write", "fullscreen"].includes(permission) && isApp(from, ORIGIN);
  session.defaultSession.setPermissionRequestHandler((contents, permission, done, d) => done(allowed(permission, d.requestingUrl || contents.getURL())));
  session.defaultSession.setPermissionCheckHandler((_c, permission, origin) => allowed(permission, origin));
}

function menu(): void {
  const t: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [{ label: "Aïssa Events", submenu: [{ role: "about", label: "À propos" }, { type: "separator" }, { role: "hide", label: "Masquer" }, { role: "hideOthers", label: "Masquer les autres" }, { type: "separator" }, { role: "quit", label: "Quitter" }] } as MenuItemConstructorOptions]
      : [{ label: "Fichier", submenu: [{ role: "quit", label: "Quitter" }] } as MenuItemConstructorOptions]),
    { label: "Modifier", submenu: [{ role: "undo", label: "Annuler la saisie" }, { role: "redo", label: "Rétablir" }, { type: "separator" }, { role: "cut", label: "Couper" }, { role: "copy", label: "Copier" }, { role: "paste", label: "Coller" }, { role: "selectAll", label: "Tout sélectionner" }] },
    {
      label: "Affichage",
      submenu: [
        { label: "Page précédente", accelerator: isMac ? "Cmd+[" : "Alt+Left", click: () => win?.webContents.navigationHistory.goBack() },
        { role: "reload", label: "Actualiser" },
        { type: "separator" },
        { role: "zoomIn", label: "Agrandir" }, { role: "zoomOut", label: "Réduire" }, { role: "resetZoom", label: "Taille normale" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Plein écran" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools", label: "Outils de développement" } as const]),
      ],
    },
    { label: "Fenêtre", submenu: [{ role: "minimize", label: "Réduire la fenêtre" }, { role: "close", label: "Fermer la fenêtre" }, { type: "separator" }, { label: "Ouvrir dans le navigateur", click: () => openExternal(ORIGIN) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

if (app.requestSingleInstanceLock()) {
  app.setAppUserModelId("com.aissaevents.hub");
  guard();
  app.on("second-instance", show);
  app.on("window-all-closed", () => {
    if (!isMac) app.quit();
  });
  void app.whenReady().then(() => {
    permissions();
    menu();
    createWindow();
    app.on("activate", show);
  });
} else app.quit();
