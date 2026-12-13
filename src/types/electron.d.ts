import type {
  AddCustomServerInput,
  ApplyOfficialSkinInput,
  AuthSession,
  ContentProjectDetails,
  ContentProjectInput,
  ContentSearchInput,
  ContentSearchResult,
  ContentType,
  CreateInstanceInput,
  CustomServer,
  DownloadItem,
  InstallContentAsInstanceInput,
  InstallContentInput,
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
  NameMCSkinLibraryInput,
  NameMCSkinLibraryResult,
  NameMCSkinSearchResult,
  OfflineLoginInput,
  SavedAuthAccount,
  LauncherSkin,
  SaveNicknameSkinInput,
  SaveNameMCSkinInput,
  ServerStatusLookupInput,
  ServerStatusResult,
  OnlineLibraryServer,
  SkinSearchResult,
  SwitchAccountInput,
  SystemMemoryInfo,
  UpdaterState,
  UpdateCustomServerInput,
  UpdateLauncherSettingsInput,
  UpdateInstanceInput,
  TrashedInstance,
} from "./launcher";

declare global {
  interface Window {
    mlultimate: {
      platform: NodeJS.Platform;
      auth: {
        getSession: () => Promise<AuthSession>;
        listAccounts: () => Promise<SavedAuthAccount[]>;
        loginMicrosoft: () => Promise<AuthSession>;
        loginOffline: (input: OfflineLoginInput) => Promise<AuthSession>;
        loginMlultimate: (input: MlultimateLoginInput) => Promise<AuthSession>;
        switchAccount: (input: SwitchAccountInput) => Promise<AuthSession>;
        logout: () => Promise<AuthSession>;
        removeAccount: (input: SwitchAccountInput) => Promise<AuthSession>;
      };
      launcher: {
        launch: (request: LaunchRequest) => Promise<void>;
        cancel: (request?: LaunchCancelRequest) => Promise<void>;
        kill: (request: { instanceId: string }) => Promise<void>;
        listRunning: () => Promise<string[]>;
        getActive: (instanceId: string) => Promise<LaunchEvent | null>;
        getAllActive: () => Promise<Record<string, LaunchEvent>>;
        onEvent: (callback: (event: LaunchEvent) => void) => () => void;
      };
      minecraft: {
        listVersions: () => Promise<MinecraftVersionSummary[]>;
        installVersion: (versionId: string) => Promise<void>;
      };
      instances: {
        list: () => Promise<LauncherInstance[]>;
        create: (input: CreateInstanceInput) => Promise<LauncherInstance>;
        update: (input: UpdateInstanceInput) => Promise<LauncherInstance>;
        remove: (instanceId: string) => Promise<void>;
        openFolder: (instanceId: string) => Promise<void>;
        listTrash: () => Promise<TrashedInstance[]>;
        restoreTrash: (input: string | { trashId: string; options?: RestoreTrashOptions }) => Promise<LauncherInstance>;
        deleteTrash: (trashIds: string[]) => Promise<void>;
        emptyTrash: () => Promise<void>;
        checkModpackUpdate: (instanceId: string) => Promise<{ hasUpdate: boolean; newVersionId?: string; newVersionNumber?: string }>;
        updateModpack: (instanceId: string, mode: "in-place" | "new-instance", newVersionId: string) => Promise<LauncherInstance>;
        selectIcon: () => Promise<InstanceIconSelection | null>;
        selectArchiveFile: () => Promise<{ filePath: string; fileName: string } | null>;
        selectDirectory: (title?: string) => Promise<string | null>;
        importInstance: (input: ImportInstanceInput) => Promise<LauncherInstance | null>;
        exportInstance: (input: ExportInstanceInput) => Promise<ExportInstanceResult | null>;
        inspect: (instanceId: string) => Promise<InstanceInspection>;
        toggleFile: (input: ToggleInstanceFileInput) => Promise<InstanceInspection>;
        removeFile: (input: InstanceFileActionInput) => Promise<InstanceInspection>;
        readTextFile: (input: ReadInstanceTextFileInput) => Promise<string>;
        openSubfolder: (input: {
          instanceId: string;
          folder: "logs" | "screenshots" | "saves" | "mods" | "resourcepacks" | "shaderpacks";
        }) => Promise<void>;
      };
      servers: {
        fetchLibrary: () => Promise<OnlineLibraryServer[]>;
        status: (input: ServerStatusLookupInput) => Promise<ServerStatusResult[]>;
        listCustom: () => Promise<CustomServer[]>;
        addCustom: (input: AddCustomServerInput) => Promise<CustomServer>;
        updateCustom: (input: UpdateCustomServerInput) => Promise<CustomServer>;
        removeCustom: (id: string) => Promise<void>;
      };
      content: {
        search: (input: ContentSearchInput) => Promise<ContentSearchResult[]>;
        getProject: (input: ContentProjectInput) => Promise<ContentProjectDetails>;
        install: (input: InstallContentInput) => Promise<InstalledContent[]>;
        installAsInstance: (input: InstallContentAsInstanceInput) => Promise<LauncherInstance>;
        listInstalled: (instanceId: string) => Promise<InstalledContent[]>;
        checkUpdates: (instanceId: string) => Promise<InstalledContentUpdateInfo[]>;
        updateInstalled: (id: string) => Promise<InstalledContent>;
        updateAllInstalled: (input: {
          instanceId: string;
          type?: ContentType;
        }) => Promise<InstalledContent[]>;
        toggleInstalled: (input: { id: string; enabled: boolean }) => Promise<InstalledContent>;
        removeInstalled: (id: string) => Promise<void>;
      };
      downloads: {
        list: () => Promise<DownloadItem[]>;
        cancel: (downloadId: string) => Promise<void>;
        openFolder: (destination: string) => Promise<void>;
        onChange: (callback: (items: DownloadItem[]) => void) => () => void;
      };
      settings: {
        get: () => Promise<LauncherSettings>;
        update: (input: UpdateLauncherSettingsInput) => Promise<LauncherSettings>;
      };
      updater: {
        getState: () => Promise<UpdaterState>;
        check: () => Promise<UpdaterState>;
        install: () => Promise<void>;
        onState: (callback: (state: UpdaterState) => void) => () => void;
      };
      avatar: {
        searchNickname: (nickname: string) => Promise<SkinSearchResult>;
        saveNicknameSkin: (input: SaveNicknameSkinInput) => Promise<LauncherSkin>;
        browseNameMcLibrary: (input: NameMCSkinLibraryInput) => Promise<NameMCSkinLibraryResult>;
        searchNameMcLibrary: (query: string) => Promise<NameMCSkinSearchResult>;
        saveNameMcSkin: (input: SaveNameMCSkinInput) => Promise<LauncherSkin>;
        refreshNameMcSkins: () => Promise<{
          checked: number;
          updated: number;
          refreshedAt: string;
        }>;
        applyOfficialSkin: (input: ApplyOfficialSkinInput) => Promise<AuthSession>;
        importCustomSkin: () => Promise<LauncherSkin | null>;
        listSkins: () => Promise<LauncherSkin[]>;
        equipSkin: (skinId: string) => Promise<LauncherSkin>;
        removeSkin: (skinId: string) => Promise<void>;
      };
      system: {
        getMemory: () => Promise<SystemMemoryInfo>;
      };
      servers: {
        status: (input: ServerStatusLookupInput) => Promise<ServerStatusResult[]>;
      };
      window: {
        minimize: () => Promise<void>;
        toggleMaximize: () => Promise<boolean>;
        toggleFullScreen: () => Promise<boolean>;
        setHudScale: (scale: number) => Promise<number>;
        close: () => Promise<void>;
      };
    };
  }
}

export {};
