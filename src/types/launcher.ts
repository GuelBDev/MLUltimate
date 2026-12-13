export type AuthProvider = "microsoft" | "offline" | "mlultimate";
export type AccountProvider = AuthProvider;

export type LicenseStatus = "verified" | "unverified" | "offline-not-required";

export type PublicAccount = {
  id: string;
  provider: AuthProvider;
  displayName: string;
  email?: string;
  avatarLabel: string;
  skinDataUrl?: string;
  license: {
    status: LicenseStatus;
    checkedAt?: string;
  };
  serverAccess: "online-mode" | "offline-only";
  expiresAt?: string;
};

export type AuthSession =
  | {
      status: "signed-in";
      account: PublicAccount;
      encryptionAvailable: boolean;
    }
  | {
      status: "signed-out";
      encryptionAvailable: boolean;
    };

export type SavedAuthAccount = PublicAccount & {
  active: boolean;
};

export type OfflineLoginInput = {
  username: string;
};

export type MlultimateLoginInput = {
  login: string;
  password: string;
};

export type SwitchAccountInput = {
  provider: AuthProvider;
  id: string;
};

export type LaunchRequest = {
  instanceId: string;
  force?: boolean;
  server?: {
    name?: string;
    host: string;
    port?: number;
    requiresMicrosoft?: boolean;
  };
};

export type LaunchCancelRequest = {
  instanceId?: string;
};

export type ServerStatusLookupInput = {
  hosts: string[];
};

export type CustomServer = {
  id: string;
  name: string;
  host: string;
  port: number;
  requiresMicrosoft: boolean;
  preferredInstanceId?: string;
  createdAt: string;
  updatedAt: string;
};

export type AddCustomServerInput = {
  name: string;
  host: string;
  port?: number;
  requiresMicrosoft?: boolean;
  preferredInstanceId?: string;
};

export type UpdateCustomServerInput = {
  id: string;
  name?: string;
  host?: string;
  port?: number;
  requiresMicrosoft?: boolean;
  preferredInstanceId?: string;
};

export type ServerStatusResult = {
  host: string;
  online: boolean;
  playersOnline?: number;
  playersMax?: number;
  version?: string;
  motd?: string;
  icon?: string;
  error?: string;
  retrievedAt?: string;
};

export type LaunchEventType =
  | "step"
  | "console"
  | "security"
  | "running"
  | "closed"
  | "killed"
  | "cancelled"
  | "complete"
  | "error";

export type CrashReportDetails = {
  crashFilePath?: string;
  crashFileName?: string;
  exceptionType?: string;
  exceptionMessage?: string;
  culpritModName?: string;
  culpritModId?: string;
  culpritFilePath?: string;
  description?: string;
  fullContent?: string;
  recommendation?: string;
};

export type LaunchEvent = {
  id: string;
  type: LaunchEventType;
  message: string;
  progress?: number;
  createdAt: string;
  crashReport?: CrashReportDetails;
};

export type LoaderType =
  | "vanilla"
  | "fabric"
  | "iris"
  | "iris-sodium"
  | "forge"
  | "neoforge"
  | "quilt";

export type ContentProvider = "modrinth" | "curseforge";
export type ContentProviderFilter = ContentProvider | "all";

export type ContentType = "mod" | "modpack" | "shader" | "resourcepack";

export type MinecraftVersionSummary = {
  id: string;
  type: "release" | "snapshot" | "old_beta" | "old_alpha";
  releaseTime: string;
  installed: boolean;
};

export type CreateInstanceInput = {
  name: string;
  minecraftVersion: string;
  loader: LoaderType;
  loaderVersion?: string;
  ramMb: number;
  javaPath?: string;
  iconPath?: string;
  gameDir?: string;
  contentManagementEnabled?: boolean;
};

export type UpdateInstanceInput = {
  id: string;
  name?: string;
  ramMb?: number;
  javaPath?: string;
  iconPath?: string;
  loaderVersion?: string;
  contentManagementEnabled?: boolean;
  autoUpdateModpack?: boolean;
};

export type LauncherInstance = {
  id: string;
  name: string;
  minecraftVersion: string;
  loader: LoaderType;
  loaderVersion?: string;
  ramMb: number;
  javaPath?: string;
  gameDir: string;
  iconPath?: string;
  iconDataUrl?: string;
  modsCount: number;
  resourcepacksCount: number;
  shaderpacksCount: number;
  dataPacksCount: number;
  modpackFilesCount?: number;
  worldsCount: number;
  shaderSupport: {
    supported: boolean;
    engines: string[];
  };
  contentManagementEnabled: boolean;
  sourceProvider?: ContentProvider;
  sourceProjectId?: string;
  sourceVersionId?: string;
  autoUpdateModpack?: boolean;
  sourceProjectSlug?: string;
  playTimeSeconds: number;
  lastPlayedAt?: string;
  lastLaunchedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type TrashedWorld = {
  folderName: string;
  name: string;
  sizeBytes?: number;
  lastPlayed?: string;
};

export type TrashedModManifest = {
  name: string;
  fileName: string;
  provider?: string;
  projectId?: string;
  versionId?: string;
  type?: string;
};

export type RestoreTrashOptions = {
  worlds?: boolean;
  mods?: boolean;
  resourcepacks?: boolean;
  shaders?: boolean;
  config?: boolean;
};

export type TrashedInstance = {
  id: string;
  originalInstanceId: string;
  name: string;
  minecraftVersion: string;
  loader: LoaderType;
  loaderVersion?: string;
  ramMb: number;
  iconDataUrl?: string;
  deletedAt: string;
  worlds: TrashedWorld[];
  mods: TrashedModManifest[];
  resourcepacks?: TrashedModManifest[];
  shaderpacks?: TrashedModManifest[];
  worldsCount: number;
  modsCount: number;
  resourcepacksCount?: number;
  shaderpacksCount?: number;
  sourceProvider?: ContentProvider;
  sourceProjectId?: string;
  sourceVersionId?: string;
};

export type DownloadStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export type DownloadItem = {
  id: string;
  label: string;
  sourceUrl: string;
  destination: string;
  status: DownloadStatus;
  progress: number;
  bytesReceived: number;
  totalBytes?: number;
  speedBytesPerSecond: number;
  startedAt: string;
  completedAt?: string;
  error?: string;
  currentStep?: string;
  groupId?: string;
  groupTitle?: string;
  contentType?: ContentType;
  contentVersion?: string;
  contentName?: string;
};

export type ContentSearchInput = {
  provider: ContentProviderFilter;
  type: ContentType;
  query: string;
  minecraftVersion?: string;
  loader?: LoaderType;
  sort?: "relevance" | "downloads" | "updated" | "newest";
  limit?: number;
  offset?: number;
};

export type ContentCompatibilityPair = {
  gameVersion: string;
  loader?: LoaderType;
};

export type ContentSearchResult = {
  provider: ContentProvider;
  providers?: ContentProvider[];
  providerProjects?: Partial<
    Record<
      ContentProvider,
      {
        projectId: string;
        slug?: string;
      }
    >
  >;
  type: ContentType;
  projectId: string;
  slug?: string;
  title: string;
  author?: string;
  description: string;
  downloads?: number;
  iconUrl?: string;
  projectUrl?: string;
  updatedAt?: string;
  latestGameVersion?: string;
  compatibleGameVersions?: string[];
  compatibleLoaders?: LoaderType[];
  compatibilityPairs?: ContentCompatibilityPair[];
};

export type ContentVersion = {
  provider: ContentProvider;
  id: string;
  name: string;
  fileName: string;
  datePublished?: string;
  gameVersions: string[];
  loaders: LoaderType[];
  downloads?: number;
  changelog?: string;
  releaseType?: "release" | "beta" | "alpha";
};

export type ContentGalleryImage = {
  url: string;
  title?: string;
  description?: string;
};

export type ContentProjectDetails = ContentSearchResult & {
  body?: string;
  sourceUrl?: string;
  categories?: string[];
  versions: ContentVersion[];
  gallery: ContentGalleryImage[];
  modpackContent?: ModpackContentEntry[];
  commentsNote?: string;
  contentNote?: string;
};

export type ModpackContentEntry = {
  provider: ContentProvider;
  projectId: string;
  versionId: string;
  category: "mod" | "datapack" | "resourcepack" | "shader";
  name: string;
  fileName?: string;
  iconUrl?: string;
  required: boolean;
};

export type InstallContentInput = {
  provider: ContentProvider;
  type: ContentType;
  projectId: string;
  instanceId: string;
  versionId?: string;
};

export type InstallContentAsInstanceInput = {
  provider: ContentProvider;
  type: "mod" | "modpack";
  projectId: string;
  versionId?: string;
  title?: string;
};

export type ContentProjectInput = {
  provider: ContentProvider;
  type: ContentType;
  projectId: string;
  minecraftVersion?: string;
  loader?: LoaderType;
  includeModpackContent?: boolean;
};

export type ImportInstanceInput = {
  source: "archive" | "code";
  archivePath?: string;
  code?: string;
};

export type ExportInstanceFormat = "zip" | "mrpack" | "mlultimate";

export type ExportInstanceFolder =
  | "config"
  | "datapacks"
  | "mods"
  | "resourcepacks"
  | "shaderpacks";

export type ExportInstanceInput = {
  instanceId: string;
  format?: ExportInstanceFormat;
  folders: ExportInstanceFolder[];
};

export type ExportInstanceResult = {
  filePath: string;
  manifestFiles: number;
  overrideFiles: number;
};

export type InstanceIconSelection = {
  iconPath: string;
  iconDataUrl: string;
};

export type SkinSource = "namemc" | "custom";

export type MinecraftSkinVariant = "classic" | "slim";

export type NameMCSkinLibraryCategory = "trending" | "new" | "random" | "tag";

export type SkinSearchResult = {
  nickname: string;
  uuid: string;
  skinUrl: string;
  avatarUrl: string;
  namemcUrl: string;
  variant?: MinecraftSkinVariant;
  match?: "exact" | "similar";
};

export type NameMCSkinLibraryItem = {
  id: string;
  name: string;
  skinUrl: string;
  previewUrl: string;
  namemcUrl: string;
  model?: "classic" | "slim";
  rank?: number;
};

export type NameMCSkinLibraryResult = {
  category: NameMCSkinLibraryCategory;
  tag?: string;
  page: number;
  fetchedAt: string;
  source: "namemc" | "cache";
  items: NameMCSkinLibraryItem[];
};

export type NameMCSkinSearchResult = {
  query: string;
  fetchedAt: string;
  source: "namemc" | "cache";
  profiles: SkinSearchResult[];
  skins: NameMCSkinLibraryItem[];
};

export type LauncherSkin = {
  id: string;
  name: string;
  source: SkinSource;
  nickname?: string;
  uuid?: string;
  skinUrl?: string;
  previewUrl?: string;
  variant?: MinecraftSkinVariant;
  imageDataUrl?: string;
  createdAt: string;
  equippedAt?: string;
};

export type SaveNicknameSkinInput = {
  nickname: string;
  name?: string;
};

export type SaveNameMCSkinInput = {
  skinId?: string;
  skinUrl?: string;
  previewUrl?: string;
  name?: string;
  variant?: MinecraftSkinVariant;
};

export type NameMCSkinLibraryInput = {
  category: NameMCSkinLibraryCategory;
  tag?: string;
  page?: number;
  refresh?: boolean;
};

export type ApplyOfficialSkinInput = {
  variant: MinecraftSkinVariant;
};

export type AppLanguage =
  | "pt-BR"
  | "pt-PT"
  | "en"
  | "es"
  | "fr"
  | "de"
  | "it"
  | "ru"
  | "zh-CN"
  | "ja"
  | "ko"
  | "ar"
  | "hi"
  | "tr";
export type MinecraftOpenAction = "none" | "minimize" | "background";
export type MinecraftWindowMode = "fullscreen" | "windowed" | "borderless";
export type LauncherAppearancePreset = string;

export type LauncherSettings = {
  encryptionAvailable: boolean;
  language: AppLanguage;
  languageSelected: boolean;
  gpuAcceleration: boolean;
  minecraftOpenAction: MinecraftOpenAction;
  minecraftWindowMode: MinecraftWindowMode;
  appearancePreset: LauncherAppearancePreset;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  mainColor: string;
  sidebarColor: string;
  rightPanelColor: string;
  cardColor: string;
  panelColor: string;
  inputColor: string;
  borderColor: string;
  textColor: string;
  mutedTextColor: string;
  navActiveColor: string;
  buttonTextColor: string;
  backgroundOpacity: number;
  mainOpacity: number;
  surfaceOpacity: number;
  panelOpacity: number;
  inputOpacity: number;
  sidebarOpacity: number;
  rightPanelOpacity: number;
  navActiveOpacity: number;
  borderOpacity: number;
  backgroundImageOpacity: number;
  sidebarImageOpacity: number;
  backgroundImageDataUrl?: string;
  backgroundImageName?: string;
  sidebarImageDataUrl?: string;
  sidebarImageName?: string;
  sidebarNavOrder?: string[];
  sidebarCollapsed?: boolean;
  favoritePresets?: string[];
};

export type SystemMemoryInfo = {
  totalMb: number;
};

export type UpdateLauncherSettingsInput = {
  language?: AppLanguage;
  languageSelected?: boolean;
  gpuAcceleration?: boolean;
  minecraftOpenAction?: MinecraftOpenAction;
  minecraftWindowMode?: MinecraftWindowMode;
  appearancePreset?: LauncherAppearancePreset;
  primaryColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  mainColor?: string;
  sidebarColor?: string;
  rightPanelColor?: string;
  cardColor?: string;
  panelColor?: string;
  inputColor?: string;
  borderColor?: string;
  textColor?: string;
  mutedTextColor?: string;
  navActiveColor?: string;
  buttonTextColor?: string;
  backgroundOpacity?: number;
  mainOpacity?: number;
  surfaceOpacity?: number;
  panelOpacity?: number;
  inputOpacity?: number;
  sidebarOpacity?: number;
  rightPanelOpacity?: number;
  navActiveOpacity?: number;
  borderOpacity?: number;
  backgroundImageOpacity?: number;
  sidebarImageOpacity?: number;
  backgroundImageDataUrl?: string | null;
  backgroundImageName?: string | null;
  sidebarImageDataUrl?: string | null;
  sidebarImageName?: string | null;
  sidebarNavOrder?: string[];
  sidebarCollapsed?: boolean;
  favoritePresets?: string[];
};

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "downloaded"
  | "error";

export type UpdaterState = {
  status: UpdaterStatus;
  currentVersion: string;
  availableVersion?: string;
  progress?: number;
  message?: string;
  lastCheckedAt?: string;
};

export type InstalledContent = {
  id: string;
  instanceId: string;
  provider: ContentProvider;
  type: ContentType;
  projectId: string;
  versionId: string;
  name: string;
  fileName: string;
  filePath: string;
  iconUrl?: string;
  enabled: boolean;
  installedAt: string;
};

export type InstalledContentUpdateInfo = {
  id: string;
  updateAvailable: boolean;
  latestVersionId?: string;
  latestVersionName?: string;
  latestFileName?: string;
};

export type InstanceContentCategory =
  | "mod"
  | "datapack"
  | "resourcepack"
  | "shader"
  | "world";

export type InstanceContentEntry = {
  id: string;
  category: InstanceContentCategory;
  name: string;
  fileName: string;
  relativePath: string;
  enabled: boolean;
  sizeBytes: number;
  modifiedAt: string;
  provider?: ContentProvider;
  projectId?: string;
  versionId?: string;
  iconUrl?: string;
  previewDataUrl?: string;
  installedContentId?: string;
};

export type InstanceLogFile = {
  name: string;
  relativePath: string;
  sizeBytes: number;
  modifiedAt: string;
};

export type InstanceScreenshot = {
  name: string;
  relativePath: string;
  sizeBytes: number;
  createdAt: string;
  imageDataUrl?: string;
};

export type InstanceInspection = {
  content: InstanceContentEntry[];
  logs: InstanceLogFile[];
  screenshots: InstanceScreenshot[];
  configFilesCount: number;
  totalContentSizeBytes: number;
};

export type InstanceFileActionInput = {
  instanceId: string;
  relativePath: string;
};

export type ToggleInstanceFileInput = InstanceFileActionInput & {
  enabled: boolean;
};

export type ReadInstanceTextFileInput = InstanceFileActionInput & {
  maxBytes?: number;
};

export type OnlineLibraryServer = {
  id: string;
  name: string;
  host: string;
  port: number;
  version: string;
  category: "pvp" | "survival" | "minigames" | "anarchy" | "rpg" | "modded";
  requiresMicrosoft: boolean;
  hasMods: boolean;
  allowPirate: boolean;
  description: string;
  tags: string[];
  playersOnline?: number;
  playersMax?: number;
  bannerUrl?: string;
  source: "reishost" | "public_api" | "featured";
};
