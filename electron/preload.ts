import { contextBridge, ipcRenderer } from "electron";
import type {
  ApplyOfficialSkinInput,
  AddCustomServerInput,
  AuthSession,
  ContentProjectDetails,
  ContentProjectInput,
  ContentSearchInput,
  ContentSearchResult,
  ContentType,
  CreateInstanceInput,
  CustomServer,
  DownloadItem,
  InstallContentInput,
  InstallContentAsInstanceInput,
  InstalledContent,
  InstalledContentUpdateInfo,
  ImportInstanceInput,
  ExportInstanceInput,
  ExportInstanceResult,
  InstanceInspection,
  InstanceFileActionInput,
  ToggleInstanceFileInput,
  ReadInstanceTextFileInput,
  RestoreTrashOptions,
  InstanceIconSelection,
  LaunchEvent,
  LaunchCancelRequest,
  LaunchRequest,
  LauncherSettings,
  LauncherInstance,
  MinecraftVersionSummary,
  MlultimateLoginInput,
  OfflineLoginInput,
  SavedAuthAccount,
  SwitchAccountInput,
  LauncherSkin,
  NameMCSkinLibraryInput,
  NameMCSkinLibraryResult,
  NameMCSkinSearchResult,
  SaveNicknameSkinInput,
  SaveNameMCSkinInput,
  ServerStatusLookupInput,
  ServerStatusResult,
  SkinSearchResult,
  SystemMemoryInfo,
  UpdaterState,
  UpdateCustomServerInput,
  UpdateLauncherSettingsInput,
  UpdateInstanceInput,
  OnlineLibraryServer,
  TrashedInstance,
} from "../src/types/launcher";

const api = {
  platform: process.platform,
  auth: {
    getSession: () => ipcRenderer.invoke("auth:get-session") as Promise<AuthSession>,
    listAccounts: () =>
      ipcRenderer.invoke("auth:list-accounts") as Promise<SavedAuthAccount[]>,
    loginMicrosoft: () =>
      ipcRenderer.invoke("auth:login-microsoft") as Promise<AuthSession>,
    loginOffline: (input: OfflineLoginInput) =>
      ipcRenderer.invoke("auth:login-offline", input) as Promise<AuthSession>,
    loginMlultimate: (input: MlultimateLoginInput) =>
      ipcRenderer.invoke("auth:login-mlultimate", input) as Promise<AuthSession>,
    switchAccount: (input: SwitchAccountInput) =>
      ipcRenderer.invoke("auth:switch-account", input) as Promise<AuthSession>,
    logout: () => ipcRenderer.invoke("auth:logout") as Promise<AuthSession>,
    removeAccount: (input: SwitchAccountInput) =>
      ipcRenderer.invoke("auth:remove-account", input) as Promise<AuthSession>,
  },
  launcher: {
    launch: (request: LaunchRequest) =>
      ipcRenderer.invoke("launcher:launch", request) as Promise<void>,
    cancel: (request?: LaunchCancelRequest) =>
      ipcRenderer.invoke("launcher:cancel", request) as Promise<void>,
    kill: (request: { instanceId: string }) =>
      ipcRenderer.invoke("launcher:kill", request) as Promise<void>,
    listRunning: () =>
      ipcRenderer.invoke("launcher:list-running") as Promise<string[]>,
    getActive: (instanceId: string) =>
      ipcRenderer.invoke("launcher:get-active", instanceId) as Promise<LaunchEvent | null>,
    getAllActive: () =>
      ipcRenderer.invoke("launcher:get-all-active") as Promise<Record<string, LaunchEvent>>,
    onEvent: (callback: (event: LaunchEvent) => void) => {
      const listener = (_: Electron.IpcRendererEvent, event: LaunchEvent) => {
        callback(event);
      };

      ipcRenderer.on("launcher:event", listener);

      return () => ipcRenderer.removeListener("launcher:event", listener);
    },
  },
  minecraft: {
    listVersions: () =>
      ipcRenderer.invoke("minecraft:list-versions") as Promise<
        MinecraftVersionSummary[]
      >,
    installVersion: (versionId: string) =>
      ipcRenderer.invoke("minecraft:install-version", versionId) as Promise<void>,
  },
  instances: {
    list: () =>
      ipcRenderer.invoke("instances:list") as Promise<LauncherInstance[]>,
    create: (input: CreateInstanceInput) =>
      ipcRenderer.invoke("instances:create", input) as Promise<LauncherInstance>,
    update: (input: UpdateInstanceInput) =>
      ipcRenderer.invoke("instances:update", input) as Promise<LauncherInstance>,
    remove: (instanceId: string) =>
      ipcRenderer.invoke("instances:remove", instanceId) as Promise<void>,
    openFolder: (instanceId: string) =>
      ipcRenderer.invoke("instances:open-folder", instanceId) as Promise<void>,
    listTrash: () =>
      ipcRenderer.invoke("instances:list-trash") as Promise<TrashedInstance[]>,
    restoreTrash: (input: string | { trashId: string; options?: RestoreTrashOptions }) =>
      ipcRenderer.invoke("instances:restore-trash", input) as Promise<LauncherInstance>,
    deleteTrash: (trashIds: string[]) =>
      ipcRenderer.invoke("instances:delete-trash", trashIds) as Promise<void>,
    emptyTrash: () =>
      ipcRenderer.invoke("instances:empty-trash") as Promise<void>,
    checkModpackUpdate: (instanceId: string) =>
      ipcRenderer.invoke("instances.checkModpackUpdate", instanceId) as Promise<{ hasUpdate: boolean; newVersionId?: string; newVersionNumber?: string }>,
    updateModpack: (instanceId: string, mode: "in-place" | "new-instance", newVersionId: string) =>
      ipcRenderer.invoke("instances.updateModpack", instanceId, mode, newVersionId) as Promise<LauncherInstance>,
    selectIcon: () =>
      ipcRenderer.invoke("instances:select-icon") as Promise<InstanceIconSelection | null>,
    selectArchiveFile: () =>
      ipcRenderer.invoke("instances:select-archive-file") as Promise<{ filePath: string; fileName: string } | null>,
    selectDirectory: (title?: string) =>
      ipcRenderer.invoke("instances:select-directory", title) as Promise<string | null>,
    importInstance: (input: ImportInstanceInput) =>
      ipcRenderer.invoke("instances:import", input) as Promise<LauncherInstance | null>,
    exportInstance: (input: ExportInstanceInput) =>
      ipcRenderer.invoke("instances:export", input) as Promise<ExportInstanceResult | null>,
    inspect: (instanceId: string) =>
      ipcRenderer.invoke("instances:inspect", instanceId) as Promise<InstanceInspection>,
    toggleFile: (input: ToggleInstanceFileInput) =>
      ipcRenderer.invoke("instances:toggle-file", input) as Promise<InstanceInspection>,
    removeFile: (input: InstanceFileActionInput) =>
      ipcRenderer.invoke("instances:remove-file", input) as Promise<InstanceInspection>,
    readTextFile: (input: ReadInstanceTextFileInput) =>
      ipcRenderer.invoke("instances:read-text-file", input) as Promise<string>,
    openSubfolder: (input: {
      instanceId: string;
      folder: "logs" | "screenshots" | "saves" | "mods" | "resourcepacks" | "shaderpacks";
    }) => ipcRenderer.invoke("instances:open-subfolder", input) as Promise<void>,
  },
  content: {
    search: (input: ContentSearchInput) =>
      ipcRenderer.invoke("content:search", input) as Promise<ContentSearchResult[]>,
    getProject: (input: ContentProjectInput) =>
      ipcRenderer.invoke("content:get-project", input) as Promise<ContentProjectDetails>,
    install: (input: InstallContentInput) =>
      ipcRenderer.invoke("content:install", input) as Promise<InstalledContent[]>,
    installAsInstance: (input: InstallContentAsInstanceInput) =>
      ipcRenderer.invoke("content:install-as-instance", input) as Promise<LauncherInstance>,
    listInstalled: (instanceId: string) =>
      ipcRenderer.invoke("content:list-installed", instanceId) as Promise<InstalledContent[]>,
    checkUpdates: (instanceId: string) =>
      ipcRenderer.invoke("content:check-updates", instanceId) as Promise<InstalledContentUpdateInfo[]>,
    updateInstalled: (id: string) =>
      ipcRenderer.invoke("content:update-installed", id) as Promise<InstalledContent>,
    updateAllInstalled: (input: { instanceId: string; type?: ContentType }) =>
      ipcRenderer.invoke("content:update-all-installed", input) as Promise<InstalledContent[]>,
    toggleInstalled: (input: { id: string; enabled: boolean }) =>
      ipcRenderer.invoke("content:toggle-installed", input) as Promise<InstalledContent>,
    removeInstalled: (id: string) =>
      ipcRenderer.invoke("content:remove-installed", id) as Promise<void>,
  },
  downloads: {
    list: () => ipcRenderer.invoke("downloads:list") as Promise<DownloadItem[]>,
    cancel: (downloadId: string) =>
      ipcRenderer.invoke("downloads:cancel", downloadId) as Promise<void>,
    openFolder: (destination: string) =>
      ipcRenderer.invoke("downloads:open-folder", destination) as Promise<void>,
    onChange: (callback: (items: DownloadItem[]) => void) => {
      const listener = (_: Electron.IpcRendererEvent, items: DownloadItem[]) => {
        callback(items);
      };

      ipcRenderer.on("downloads:changed", listener);

      return () => ipcRenderer.removeListener("downloads:changed", listener);
    },
  },
  settings: {
    get: () => ipcRenderer.invoke("settings:get") as Promise<LauncherSettings>,
    update: (input: UpdateLauncherSettingsInput) =>
      ipcRenderer.invoke("settings:update", input) as Promise<LauncherSettings>,
  },
  updater: {
    getState: () => ipcRenderer.invoke("updater:get-state") as Promise<UpdaterState>,
    check: () => ipcRenderer.invoke("updater:check") as Promise<UpdaterState>,
    install: () => ipcRenderer.invoke("updater:install") as Promise<void>,
    onState: (callback: (state: UpdaterState) => void) => {
      const listener = (_: Electron.IpcRendererEvent, state: UpdaterState) => {
        callback(state);
      };

      ipcRenderer.on("updater:state", listener);

      return () => ipcRenderer.removeListener("updater:state", listener);
    },
  },
  avatar: {
    searchNickname: (nickname: string) =>
      ipcRenderer.invoke("avatar:search-nickname", nickname) as Promise<SkinSearchResult>,
    saveNicknameSkin: (input: SaveNicknameSkinInput) =>
      ipcRenderer.invoke("avatar:save-nickname-skin", input) as Promise<LauncherSkin>,
    browseNameMcLibrary: (input: NameMCSkinLibraryInput) =>
      ipcRenderer.invoke("avatar:browse-namemc-library", input) as Promise<NameMCSkinLibraryResult>,
    searchNameMcLibrary: (query: string) =>
      ipcRenderer.invoke("avatar:search-namemc-library", query) as Promise<NameMCSkinSearchResult>,
    saveNameMcSkin: (input: SaveNameMCSkinInput) =>
      ipcRenderer.invoke("avatar:save-namemc-skin", input) as Promise<LauncherSkin>,
    refreshNameMcSkins: () =>
      ipcRenderer.invoke("avatar:refresh-namemc-skins") as Promise<{
        checked: number;
        updated: number;
        refreshedAt: string;
      }>,
    applyOfficialSkin: (input: ApplyOfficialSkinInput) =>
      ipcRenderer.invoke("avatar:apply-official-skin", input) as Promise<AuthSession>,
    importCustomSkin: () =>
      ipcRenderer.invoke("avatar:import-custom-skin") as Promise<LauncherSkin | null>,
    listSkins: () => ipcRenderer.invoke("avatar:list-skins") as Promise<LauncherSkin[]>,
    equipSkin: (skinId: string) =>
      ipcRenderer.invoke("avatar:equip-skin", skinId) as Promise<LauncherSkin>,
    removeSkin: (skinId: string) =>
      ipcRenderer.invoke("avatar:remove-skin", skinId) as Promise<void>,
  },
  system: {
    getMemory: () =>
      ipcRenderer.invoke("system:get-memory") as Promise<SystemMemoryInfo>,
  },
  servers: {
    fetchLibrary: () =>
      ipcRenderer.invoke("servers:fetch-library") as Promise<OnlineLibraryServer[]>,
    status: (input: ServerStatusLookupInput) =>
      ipcRenderer.invoke("servers:status", input) as Promise<ServerStatusResult[]>,
    listCustom: () =>
      ipcRenderer.invoke("servers:list-custom") as Promise<CustomServer[]>,
    addCustom: (input: AddCustomServerInput) =>
      ipcRenderer.invoke("servers:add-custom", input) as Promise<CustomServer>,
    updateCustom: (input: UpdateCustomServerInput) =>
      ipcRenderer.invoke("servers:update-custom", input) as Promise<CustomServer>,
    removeCustom: (id: string) =>
      ipcRenderer.invoke("servers:remove-custom", id) as Promise<void>,
  },
  window: {
    minimize: () => ipcRenderer.invoke("window:minimize") as Promise<void>,
    toggleMaximize: () =>
      ipcRenderer.invoke("window:toggle-maximize") as Promise<boolean>,
    toggleFullScreen: () =>
      ipcRenderer.invoke("window:toggle-full-screen") as Promise<boolean>,
    setHudScale: (scale: number) =>
      ipcRenderer.invoke("window:set-hud-scale", scale) as Promise<number>,
    close: () => ipcRenderer.invoke("window:close") as Promise<void>,
  },
};

contextBridge.exposeInMainWorld("mlultimate", api);
