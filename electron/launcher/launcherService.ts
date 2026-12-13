import AdmZip from "adm-zip";
import { createHash } from "node:crypto";
import { app, net } from "electron";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { getLauncherDataSubpath } from "../utils/launcherPaths";
import { AvatarService } from "../avatar/avatarService";
import { MicrosoftAuthService } from "../auth/microsoftAuthService";
import { MlultimateAuthService } from "../auth/mlultimateAuthService";
import { YggdrasilBridgeServer } from "../auth/yggdrasilBridgeServer";
import { OfflineAuthService } from "../auth/offlineAuthService";
import { InstanceService } from "../instances/instanceService";
import { JavaRuntimeService } from "../java/javaRuntimeService";
import { MinecraftVersionService } from "../minecraft/minecraftVersionService";
import { ServersDatService } from "../minecraft/serversDatService";
import { repairLaunchCompatibility } from "./launchCompatibility";
import { analyzeInstanceCrash } from "./crashAnalyzer";
import type { CrashReportDetails, LauncherInstance, LaunchEvent, LaunchRequest, MinecraftWindowMode } from "../../src/types/launcher";

type EmitLaunchEvent = (event: LaunchEvent) => void;
type LaunchState = {
  cancelled: boolean;
  child?: ChildProcess;
  running: boolean;
  playStartedAt?: number;
  playRecordedAt?: number;
  playTimer?: ReturnType<typeof setInterval>;
  lastCrashReport?: CrashReportDetails;
};

export class LauncherService {
  private activeLaunches = new Map<string, LaunchState>();
  private activeLaunchEvents = new Map<string, LaunchEvent>();
  private readonly emit: EmitLaunchEvent;
  private readonly yggdrasilBridge: YggdrasilBridgeServer;

  constructor(
    private readonly microsoftAuth: MicrosoftAuthService,
    private readonly offlineAuth: OfflineAuthService,
    private readonly mlultimateAuth: MlultimateAuthService,
    private readonly instances: InstanceService,
    private readonly javaRuntimes: JavaRuntimeService,
    private readonly minecraftVersions: MinecraftVersionService,
    _avatar: AvatarService,
    emit: EmitLaunchEvent,
    private readonly getWindowMode?: () => MinecraftWindowMode,
  ) {
    this.yggdrasilBridge = new YggdrasilBridgeServer(this.mlultimateAuth);
    this.emit = (event: LaunchEvent) => {
      this.activeLaunchEvents.set(event.id, event);
      if (["complete", "cancelled", "closed", "killed", "error"].includes(event.type)) {
        setTimeout(() => {
          if (this.activeLaunchEvents.get(event.id) === event) {
            this.activeLaunchEvents.delete(event.id);
          }
        }, 3000);
      }
      emit(event);
    };
  }

  async launch(request: LaunchRequest) {
    const activeLaunch = this.activeLaunches.get(request.instanceId);

    if (activeLaunch && !request.force) {
      throw new Error("INSTANCE_ALREADY_RUNNING: Esta instância já está aberta ou iniciando.");
    }

    const launchState: LaunchState = {
      cancelled: false,
      child: undefined,
      running: false,
    };
    this.activeLaunches.set(request.instanceId, launchState);
    this.emit({
      id: request.instanceId,
      type: "step",
      message: "Preparando inicializacao...",
      progress: 5,
      createdAt: new Date().toISOString(),
    });

    try {
      let instance = await this.instances.getById(request.instanceId);

      if (instance.autoUpdateModpack && (instance.sourceProvider === "modrinth" || instance.sourceProvider === "curseforge")) {
        this.emit({
          id: request.instanceId,
          type: "step",
          message: "Buscando atualizações de modpack...",
          progress: 5,
          createdAt: new Date().toISOString(),
        });
        
        try {
          const update = await this.instances.checkModpackUpdate(instance.id);
          if (update.hasUpdate && update.newVersionId) {
             this.emit({
               id: request.instanceId,
               type: "step",
               message: `Baixando nova versão do modpack (${update.newVersionNumber || update.newVersionId})...`,
               progress: 8,
               createdAt: new Date().toISOString(),
             });
             await this.instances.updateModpack(instance.id, "in-place", update.newVersionId);
          }
        } catch (e) {
           console.warn("Falha ao atualizar modpack automaticamente antes de iniciar", e);
        }
      }

      instance = await this.instances.applyModpackRuntimeRecommendations(
        request.instanceId,
      );
      const removedPvpArtifacts = cleanupLegacyPvpKitArtifacts(instance);

      if (removedPvpArtifacts.length > 0) {
        this.emit({
          id: request.instanceId,
          type: "step",
          message: `Reparando Kit PvP: removendo ${removedPvpArtifacts.join(", ")}...`,
          progress: 12,
          createdAt: new Date().toISOString(),
        });
      }

      const modInstalled = ensureOfficialPvpModInstalled(instance);
      if (modInstalled) {
        this.emit({
          id: request.instanceId,
          type: "step",
          message: "Instalando MLUltimate PvP Mod 1.8.9 (CPS, FPS, Custom HUD, Barra de Vida, Crosshair)...",
          progress: 13,
          createdAt: new Date().toISOString(),
        });
      }

      const sanitizedCount = await this.instances.sanitizeInstanceStructure(instance);
      if (sanitizedCount > 0) {
        this.emit({
          id: request.instanceId,
          type: "step",
          message: `Estrutura da instância verificada e organizada (${sanitizedCount} arquivo(s) ajustado(s))...`,
          progress: 13,
          createdAt: new Date().toISOString(),
        });
      }

      const lockedFileRepairs = await this.instances.repairLockedModpackFiles(instance);

      if (lockedFileRepairs.length > 0) {
        this.emit({
          id: request.instanceId,
          type: "step",
          message: `Arquivos do modpack reparados:\n${lockedFileRepairs.slice(0, 6).join("\n")}`,
          progress: 14,
          createdAt: new Date().toISOString(),
        });
      }

      if (
        !["vanilla", "fabric", "iris", "iris-sodium", "quilt", "forge", "neoforge"].includes(
          instance.loader,
        )
      ) {
        throw new Error(
          `A execução real de ${instance.loader} ainda precisa de instalador próprio.`,
        );
      }

      const session = await this.getLaunchSession();

      if (request.server?.requiresMicrosoft && session.provider !== "microsoft") {
        throw new Error(
          `${request.server.name ?? request.server.host} exige uma conta Microsoft licenciada. Entre com Microsoft para acessar servidores premium como Hypixel.`,
        );
      }
      normalizeMinecraftWindowOptions(instance.gameDir);
      const installed = this.minecraftVersions.getInstalledVersion(instance.minecraftVersion);

      this.assertLaunchNotCancelled(request.instanceId, launchState);

      if (!installed) {
        this.emit({
          id: request.instanceId,
          type: "step",
          message: "Baixando versão do Minecraft...",
          progress: 18,
          createdAt: new Date().toISOString(),
        });
        await this.minecraftVersions.installVersion(instance.minecraftVersion);
      }

      this.assertLaunchNotCancelled(request.instanceId, launchState);

      const installedAfterDownload = this.minecraftVersions.getInstalledVersion(
        instance.minecraftVersion,
      );

      if (!installedAfterDownload) {
        throw new Error("A versão do Minecraft não foi instalada corretamente.");
      }

      this.emit({
        id: request.instanceId,
        type: "step",
        message: "Preparando arquivos...",
        progress: 38,
        createdAt: new Date().toISOString(),
      });

      const versionJson = await this.minecraftVersions.readInstalledVersionJson(
        instance.minecraftVersion,
      );

      this.emit({
        id: request.instanceId,
        type: "step",
        message: "Baixando bibliotecas...",
        progress: 42,
        createdAt: new Date().toISOString(),
      });
      await this.minecraftVersions.verifyLibrariesForLaunch({
        minecraftVersion: instance.minecraftVersion,
        loader: instance.loader,
        loaderVersion: instance.loaderVersion,
      });
      this.assertLaunchNotCancelled(request.instanceId, launchState);

      this.emit({
        id: request.instanceId,
        type: "step",
        message: "Verificando assets do jogo...",
        progress: 56,
        createdAt: new Date().toISOString(),
      });
      await this.minecraftVersions.verifyAssetsForLaunch(instance.minecraftVersion);
      this.assertLaunchNotCancelled(request.instanceId, launchState);

      this.emit({
        id: request.instanceId,
        type: "step",
        message: "Preparando loader...",
        progress: 68,
        createdAt: new Date().toISOString(),
      });

      if (isFabricBasedLoader(instance.loader)) {
        await this.minecraftVersions.installFabricLoader(
          instance.minecraftVersion,
          instance.loaderVersion,
        );
      }
      if (instance.loader === "quilt") {
        await this.minecraftVersions.installQuiltLoader(
          instance.minecraftVersion,
          instance.loaderVersion,
        );
      }
      if (instance.loader === "forge") {
        await this.minecraftVersions.installForgeLoader(
          instance.minecraftVersion,
          instance.loaderVersion,
        );
      }
      if (instance.loader === "neoforge") {
        await this.minecraftVersions.installNeoForgeLoader(
          instance.minecraftVersion,
          instance.loaderVersion,
        );
      }
      this.assertLaunchNotCancelled(request.instanceId, launchState);
      const minecraftRoot = this.minecraftVersions.getMinecraftRoot();
      const nativesDir = path.join(instance.gameDir, ".natives", instance.minecraftVersion);

      mkdirSync(nativesDir, { recursive: true });
      extractNatives(versionJson.libraries, minecraftRoot, nativesDir);

    const fabricProfile =
      isFabricBasedLoader(instance.loader)
        ? await this.minecraftVersions.readInstalledFabricProfile(
            instance.minecraftVersion,
            instance.loaderVersion,
          )
        : null;
    const quiltProfile =
      instance.loader === "quilt"
        ? await this.minecraftVersions.readInstalledQuiltProfile(
            instance.minecraftVersion,
            instance.loaderVersion,
          )
        : null;
    const lightweightProfile = fabricProfile ?? quiltProfile;
    const forgeProfile =
      instance.loader === "forge"
        ? await this.minecraftVersions.readInstalledForgeProfile(
            instance.minecraftVersion,
            instance.loaderVersion,
          )
        : null;
    const neoForgeProfile =
      instance.loader === "neoforge"
        ? await this.minecraftVersions.readInstalledNeoForgeProfile(
            instance.minecraftVersion,
            instance.loaderVersion,
          )
        : null;
    const runtimeRepairs = repairLaunchCompatibility({
      instance,
      loaderVersion: instance.loaderVersion ?? forgeProfile?.id ?? neoForgeProfile?.id,
    });

    if (runtimeRepairs.length > 0) {
      this.emit({
        id: request.instanceId,
        type: "step",
        message: `Compatibilidade reparada antes do Play:\n${runtimeRepairs.slice(0, 6).join("\n")}`,
        progress: 55,
        createdAt: new Date().toISOString(),
      });
    }

    const vanillaLibraries = versionJson.libraries
        .filter((library) => rulesAllow(library.rules))
        .map((library) => library.downloads?.artifact?.path)
        .filter((libraryPath): libraryPath is string => Boolean(libraryPath))
        .map((libraryPath) => path.join(minecraftRoot, "libraries", libraryPath))
        .filter((libraryPath) => existsSync(libraryPath));
    const lightweightLibraries = lightweightProfile
      ? lightweightProfile.libraries
          .map((library) => path.join(minecraftRoot, "libraries", mavenPath(library.name)))
          .filter((libraryPath) => existsSync(libraryPath))
      : [];
    const loaderProfile = forgeProfile ?? neoForgeProfile;
    const loaderLibraries = loaderProfile
      ? loaderProfile.libraries
          .filter((library) => rulesAllow(library.rules))
          .filter((library) => library.clientreq !== false)
          .map((library) => library.downloads?.artifact?.path ?? safeMavenPath(library.name))
          .filter((libraryPath): libraryPath is string => Boolean(libraryPath))
          .map((libraryPath) => path.join(minecraftRoot, "libraries", libraryPath))
          .filter((libraryPath) => existsSync(libraryPath))
      : [];
    const classpath = uniquePaths([
      ...vanillaLibraries,
      ...lightweightLibraries,
      ...loaderLibraries,
      installedAfterDownload.jar_path,
    ]).join(path.delimiter);

    const selectedVersionName = getLaunchVersionName(
      instance,
      loaderProfile?.id ?? lightweightProfile?.id ?? versionJson.id ?? instance.minecraftVersion,
    );
    const libraryDirectory = path.join(minecraftRoot, "libraries");
    const replacements = {
      auth_player_name: session.name,
      version_name: selectedVersionName,
      game_directory: instance.gameDir,
      assets_root: path.join(minecraftRoot, "assets"),
      assets_index_name:
        versionJson.assetIndex?.id ?? versionJson.assets ?? instance.minecraftVersion,
      auth_uuid: session.uuid,
      auth_access_token: session.accessToken,
      clientid: session.clientId,
      auth_xuid: session.xuid,
      user_type: session.userType,
      user_properties: "{}",
      version_type: versionJson.type,
      natives_directory: nativesDir,
      library_directory: libraryDirectory,
      classpath_separator: path.delimiter,
      launcher_name: "MLUltimateLauncher",
      launcher_version: app.getVersion(),
      classpath,
    };

    const vanillaJvmArgs = versionJson.arguments?.jvm
      ? resolveArguments(versionJson.arguments.jvm, replacements)
      : [`-Djava.library.path=${nativesDir}`, "-cp", classpath];
    const lightweightJvmArgs = lightweightProfile?.arguments?.jvm
      ? resolveArguments(lightweightProfile.arguments.jvm, replacements)
      : [];
    const loaderProfileJvmArgs = loaderProfile?.arguments?.jvm
      ? ensureMinecraftJarIsIgnored(
          resolveArguments(loaderProfile.arguments.jvm, replacements),
          [selectedVersionName, `${selectedVersionName}.jar`, path.basename(installedAfterDownload.jar_path)],
        )
      : [];
    const loaderJvmArgs = stripMemoryJvmArgs([
      ...vanillaJvmArgs,
      ...lightweightJvmArgs,
      ...loaderProfileJvmArgs,
    ]);
    const customJvmArgs = readInstanceJvmArgs(instance.gameDir);
    const jvmArgs = [...buildMemoryJvmArgs(instance.ramMb), ...customJvmArgs, ...loaderJvmArgs];

    if (session.provider === "mlultimate") {
      const runtimesDir = path.join(minecraftRoot, "runtimes");
      const authlibInjectorPath = path.join(runtimesDir, "authlib-injector.jar");

      if (!existsSync(authlibInjectorPath)) {
        this.emit({
          id: request.instanceId,
          type: "step",
          message: "Baixando authlib-injector para Conta MLUltimate...",
          progress: 69,
          createdAt: new Date().toISOString(),
        });
        await this.ensureAuthlibInjector(authlibInjectorPath);
      }

      const bridgeUrl = await this.yggdrasilBridge.start();
      jvmArgs.push(
        `-javaagent:${authlibInjectorPath}=${bridgeUrl}`,
        `-Dauthlibinjector.side=client`,
      );
    }
    const vanillaGameArgs = versionJson.arguments?.game
      ? resolveArguments(versionJson.arguments.game, replacements)
      : splitMinecraftArguments(versionJson.minecraftArguments ?? "").map((argument) =>
          replacePlaceholders(argument, replacements),
        );
    const lightweightGameArgs = lightweightProfile?.arguments?.game
      ? resolveArguments(lightweightProfile.arguments.game, replacements)
      : [];
    const loaderProfileGameArgs = loaderProfile?.arguments?.game
      ? resolveArguments(loaderProfile.arguments.game, replacements)
      : [];
    const legacyLoaderGameArgs = loaderProfile?.minecraftArguments
      ? splitMinecraftArguments(loaderProfile.minecraftArguments).map((argument) =>
          replacePlaceholders(argument, replacements),
        )
      : null;
    let actualHost = request.server?.host?.trim();
    let actualPort = request.server?.port ?? 25565;

    if (actualHost && actualHost.includes(":")) {
      const hParts = actualHost.split(":");
      actualHost = hParts[0]?.trim() || actualHost;
      const parsedPort = hParts[1] ? parseInt(hParts[1], 10) : NaN;
      actualPort = !isNaN(parsedPort) ? parsedPort : actualPort;
    }

    const isModernVersion = parseFloat(instance.minecraftVersion.replace("1.", "")) >= 20;
    const fullServerHost = actualPort === 25565 ? (actualHost || "") : `${actualHost}:${actualPort}`;

    const serverArgs = request.server && actualHost
      ? (isModernVersion 
          ? ["--quickPlayMultiplayer", fullServerHost]
          : ["--server", actualHost, "--port", String(actualPort)])
      : [];

    if (request.server && actualHost) {
      try {
        const serverName = request.server.name?.trim() || actualHost || "Servidor do MLUltimate";
        await ServersDatService.addServer(instance.gameDir, serverName, fullServerHost);
      } catch (e) {
        console.warn("Falha ao adicionar o servidor no servers.dat:", e);
      }
    }

    const gameArgs = [
      ...(legacyLoaderGameArgs ?? [
        ...vanillaGameArgs,
        ...lightweightGameArgs,
        ...loaderProfileGameArgs,
      ]),
      ...serverArgs,
    ];
    this.emit({
      id: request.instanceId,
      type: "step",
      message: `Validando Java ${versionJson.javaVersion?.majorVersion ?? 8}...`,
      progress: 72,
      createdAt: new Date().toISOString(),
    });

    const javaBin = await this.javaRuntimes.resolveJava({
      javaPath: instance.javaPath,
      component: versionJson.javaVersion?.component,
      majorVersion: versionJson.javaVersion?.majorVersion,
    });
    this.emit({
      id: request.instanceId,
      type: "step",
      message: `Java selecionado: ${javaBin}`,
      progress: 74,
      createdAt: new Date().toISOString(),
    });
    const windowMode = this.getWindowMode ? this.getWindowMode() : "windowed";
    normalizeMinecraftWindowOptions(instance.gameDir, windowMode);

    if (windowMode === "fullscreen") {
      if (!gameArgs.includes("--fullscreen")) {
        gameArgs.push("--fullscreen");
      }
    } else {
      const fsIdx = gameArgs.indexOf("--fullscreen");
      if (fsIdx !== -1) {
        gameArgs.splice(fsIdx, 1);
      }
    }

    const mainClass =
      loaderProfile?.mainClass ?? lightweightProfile?.mainClass ?? versionJson.mainClass;
    const launchArgs = [...jvmArgs, mainClass, ...gameArgs];
    writeLaunchDiagnostics(instance.gameDir, javaBin, launchArgs);

    this.emit({
      id: request.instanceId,
      type: "step",
      message: request.server
        ? `Abrindo ${request.server.name ?? request.server.host} no Minecraft ${instance.minecraftVersion}...`
        : `Abrindo Minecraft ${instance.minecraftVersion}...`,
      progress: 100,
      createdAt: new Date().toISOString(),
    });

    await new Promise<void>((resolve, reject) => {
      let handedOff = false;
      let settled = false;
      const launchProcessStartedAt = Date.now();
      const child = spawn(javaBin, launchArgs, {
        cwd: instance.gameDir,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: false,
      });
      keepMinecraftWindowResizable(child.pid, windowMode);
      launchState.child = child;
      const output: string[] = [];
      const rememberOutput = (chunk: Buffer) => {
        const text = chunk.toString("utf8").trim();

        if (!text) {
          return;
        }

        output.push(text);
        if (output.length > 120) {
          output.shift();
        }

        if (!handedOff && isMinecraftStartupComplete(output)) {
          handoffLaunch("Minecraft carregado.");
        }

        this.emit({
          id: request.instanceId,
          type: "console",
          message: text,
          progress: 100,
          createdAt: new Date().toISOString(),
        });
      };

      const finishLaunch = () => {
        if (settled) {
          return;
        }

        settled = true;
        resolve();
      };

      const failLaunch = (error: Error) => {
        if (settled) {
          return;
        }

        settled = true;
        reject(error);
      };

      let handoffTimer: ReturnType<typeof setTimeout> | null = null;
      const handoffLaunch = (message: string) => {
        if (handedOff || settled) {
          return;
        }

        if (handoffTimer) {
          clearTimeout(handoffTimer);
          handoffTimer = null;
        }

        handedOff = true;
        launchState.running = true;
        launchState.playStartedAt = Date.now();
        launchState.playRecordedAt = launchState.playStartedAt;
        void this.instances.markLaunchStarted(
          request.instanceId,
          new Date(launchState.playStartedAt).toISOString(),
        );
        launchState.playTimer = setInterval(
          () => this.flushPlayTime(request.instanceId, launchState),
          60_000,
        );
        child.unref();
        this.emit({
          id: request.instanceId,
          type: "running",
          message,
          progress: 100,
          createdAt: new Date().toISOString(),
        });
        finishLaunch();
      };

      child.once("error", (error) => {
        if (handoffTimer) {
          clearTimeout(handoffTimer);
        }
        if (launchState.playTimer) {
          clearInterval(launchState.playTimer);
        }
        this.activeLaunches.delete(request.instanceId);
        failLaunch(error);
      });
      child.stdout?.on("data", rememberOutput);
      child.stderr?.on("data", rememberOutput);
      child.once("exit", (code) => {
        if (handoffTimer) {
          clearTimeout(handoffTimer);
        }
        if (launchState.playTimer) {
          clearInterval(launchState.playTimer);
        }
        this.flushPlayTime(request.instanceId, launchState);
        this.activeLaunches.delete(request.instanceId);

        // Analisar se houve crash (crash report em crash-reports/, hs_err ou exceção fatal)
        const crashAnalysis = analyzeInstanceCrash(
          instance.gameDir,
          launchProcessStartedAt,
          output,
        );

        if (crashAnalysis.hasCrash && crashAnalysis.crashReport) {
          const rep = crashAnalysis.crashReport;
          launchState.lastCrashReport = rep;
          const culpritInfo = rep.culpritModName ? ` (Mod: ${rep.culpritModName})` : "";
          const header = `Minecraft encerrou inesperadamente${culpritInfo}: ${rep.exceptionType || "Erro"}`;
          const messageWithRecommendation = rep.recommendation
            ? `${header}\n${rep.exceptionMessage ? rep.exceptionMessage + "\n\n" : ""}${rep.recommendation}`
            : `${header}\n${rep.exceptionMessage || rep.description || "Consulte os logs."}`;

          if (handedOff) {
            this.emit({
              id: request.instanceId,
              type: "error",
              message: messageWithRecommendation,
              progress: 0,
              createdAt: new Date().toISOString(),
              crashReport: rep,
            });
            return;
          }

          failLaunch(new Error(messageWithRecommendation));
          return;
        }

        if (handedOff) {
          const details = summarizeLaunchFailure(output, instance.gameDir, launchProcessStartedAt);
          this.emit({
            id: request.instanceId,
            type: code === 0 ? "closed" : "error",
            message:
              code === 0
                ? "Minecraft fechado."
                : details
                  ? `Minecraft fechou com erro ${code}.\n${details}`
                  : `Minecraft fechou com erro ${code}.`,
            progress: 0,
            createdAt: new Date().toISOString(),
          });
          return;
        }

        if (launchState.cancelled) {
          finishLaunch();
          return;
        }

        if (code !== null && code !== 0) {
          const details = summarizeLaunchFailure(output, instance.gameDir, launchProcessStartedAt);
          failLaunch(
            new Error(
              details
                ? `Minecraft fechou com erro ${code}.\n${details}`
                : `Minecraft fechou com erro ${code}.`,
            ),
          );
          return;
        }

        const details = summarizeLaunchFailure(output, instance.gameDir, launchProcessStartedAt);
        failLaunch(
          new Error(
            details
              ? `Minecraft fechou antes de confirmar que abriu.\n${details}`
              : "Minecraft fechou antes de confirmar que abriu.",
          ),
        );
      });
      handoffTimer = setTimeout(() => {
        handoffLaunch("Minecraft ainda carregando em segundo plano.");
      }, 180_000);
    });

    this.emit({
      id: request.instanceId,
      type: "complete",
      message: "Minecraft iniciado.",
      progress: 100,
      createdAt: new Date().toISOString(),
    });
    } catch (error) {
      if (!launchState.child || launchState.cancelled) {
        this.activeLaunches.delete(request.instanceId);
      }

      this.emit({
        id: request.instanceId,
        type: launchState.cancelled ? "cancelled" : "error",
        message: error instanceof Error ? error.message : "Não foi possível iniciar.",
        progress: launchState.cancelled ? 0 : undefined,
        createdAt: new Date().toISOString(),
        crashReport: launchState.lastCrashReport,
      });
      throw error;
    }
  }

  cancel(request?: { instanceId?: string }) {
    const entries = request?.instanceId
      ? ([[
          request.instanceId,
          this.activeLaunches.get(request.instanceId),
        ]] as Array<[string, { cancelled: boolean; child?: ChildProcess } | undefined]>)
      : [...this.activeLaunches.entries()];

    for (const [instanceId, state] of entries) {
      if (!state) {
        continue;
      }

      state.cancelled = true;
      if (state.child && !state.child.killed) {
        void killProcessTree(state.child);
      }

      this.activeLaunches.delete(instanceId);

      this.emit({
        id: instanceId,
        type: "cancelled",
        message: "Inicializacao cancelada.",
        progress: 0,
        createdAt: new Date().toISOString(),
      });
    }
  }

  async kill(request: { instanceId: string }) {
    const state = this.activeLaunches.get(request.instanceId);

    if (!state?.child || state.child.killed) {
      throw new Error("Essa instância não está aberta pelo launcher.");
    }

    state.cancelled = true;
    await killProcessTree(state.child);
    this.activeLaunches.delete(request.instanceId);
    this.emit({
      id: request.instanceId,
      type: "killed",
      message: "Minecraft encerrado pelo launcher.",
      progress: 0,
      createdAt: new Date().toISOString(),
    });
  }

  listRunningInstances() {
    return [...this.activeLaunches.entries()]
      .filter(([, state]) => state.running && state.child && !state.child.killed)
      .map(([instanceId]) => instanceId);
  }

  getActiveLaunch(instanceId: string): LaunchEvent | null {
    return this.activeLaunchEvents.get(instanceId) ?? null;
  }

  getAllActiveLaunches(): Record<string, LaunchEvent> {
    const result: Record<string, LaunchEvent> = {};
    for (const [id, event] of this.activeLaunchEvents.entries()) {
      result[id] = event;
    }
    return result;
  }

  private flushPlayTime(instanceId: string, state: LaunchState) {
    if (!state.playStartedAt || !state.playRecordedAt) {
      return;
    }

    const now = Date.now();
    const elapsedSeconds = Math.floor((now - state.playRecordedAt) / 1000);

    if (elapsedSeconds <= 0) {
      return;
    }

    state.playRecordedAt += elapsedSeconds * 1000;
    void this.instances.recordPlaySession(
      instanceId,
      elapsedSeconds,
      new Date(now).toISOString(),
    );
  }

  private assertLaunchNotCancelled(
    instanceId: string,
    state: LaunchState,
  ) {
    if (!state.cancelled) {
      return;
    }

    this.activeLaunches.delete(instanceId);
    this.emit({
      id: instanceId,
      type: "cancelled",
      message: "Inicializacao cancelada.",
      progress: 0,
      createdAt: new Date().toISOString(),
    });
    throw new Error("Inicializacao cancelada.");
  }

  private async ensureAuthlibInjector(targetPath: string): Promise<void> {
    const parentDir = path.dirname(targetPath);
    if (!existsSync(parentDir)) {
      mkdirSync(parentDir, { recursive: true });
    }
    if (existsSync(targetPath)) {
      return;
    }

    const downloadUrl =
      "https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.5/authlib-injector-1.2.5.jar";
    const fetchFn = typeof net !== "undefined" && net.fetch ? net.fetch.bind(net) : globalThis.fetch;
    const response = await fetchFn(downloadUrl);
    if (!response.ok) {
      throw new Error(
        `Falha ao baixar authlib-injector (${response.status}): ${response.statusText || "Erro no download"}`,
      );
    }
    const arrayBuffer = await response.arrayBuffer();
    writeFileSync(targetPath, Buffer.from(arrayBuffer));
  }

  private async getLaunchSession() {
    const mlultimateProfile = this.mlultimateAuth.getActiveProfile();
    const mlultimateSession = this.mlultimateAuth.getLastSession();

    if (mlultimateProfile && mlultimateSession && mlultimateSession.status === "signed-in") {
      return {
        provider: "mlultimate" as const,
        name: mlultimateProfile.username,
        uuid: mlultimateProfile.uuid,
        accessToken: mlultimateProfile.accessToken,
        userType: "mojang",
        clientId: mlultimateProfile.id,
        xuid: "mlultimate",
      };
    }

    const microsoftSession = this.microsoftAuth.getStoredSession();

    if (microsoftSession) {
      const secure = await this.microsoftAuth.requireLicensedSession();
      return {
        provider: "microsoft" as const,
        name: secure.minecraftName ?? secure.displayName,
        uuid: secure.minecraftUuid ?? secure.xuid,
        accessToken: secure.minecraftAccessToken,
        userType: "msa",
        clientId: secure.accountId,
        xuid: secure.xuid,
      };
    }

    const offlineSession = this.offlineAuth.getLastOfflineSession();

    if (!offlineSession || offlineSession.status !== "signed-in") {
      throw new Error(
        "Escolha um nick offline, entre com Conta MLUltimate ou com Microsoft antes de iniciar uma instância.",
      );
    }

    const offlineUuidBytes = createHash("md5")
      .update(`OfflinePlayer:${offlineSession.account.displayName}`)
      .digest();
    offlineUuidBytes[6] = ((offlineUuidBytes[6] ?? 0) & 0x0f) | 0x30; // Version 3
    offlineUuidBytes[8] = ((offlineUuidBytes[8] ?? 0) & 0x3f) | 0x80; // Variant RFC 4122
    const offlineUuid = offlineUuidBytes.toString("hex");

    return {
      provider: "offline" as const,
      name: offlineSession.account.displayName,
      uuid: offlineUuid,
      accessToken: "0",
      userType: "legacy",
      clientId: "offline",
      xuid: "offline",
    };
  }
}

type Library = Awaited<
  ReturnType<MinecraftVersionService["readInstalledVersionJson"]>
>["libraries"][number];

const extractNatives = (libraries: Library[], minecraftRoot: string, nativesDir: string) => {
  for (const library of libraries) {
    if (!rulesAllow(library.rules)) {
      continue;
    }

    const nativeKey = library.natives?.windows?.replace("${arch}", "64");
    const nativePath = nativeKey ? library.downloads?.classifiers?.[nativeKey]?.path : null;

    if (!nativePath) {
      continue;
    }

    const nativeJar = path.join(minecraftRoot, "libraries", nativePath);

    if (!existsSync(nativeJar)) {
      continue;
    }

    const zip = new AdmZip(nativeJar);

    for (const entry of zip.getEntries()) {
      if (entry.isDirectory || entry.entryName.startsWith("META-INF/")) {
        continue;
      }

      zip.extractEntryTo(entry, nativesDir, false, true);
    }
  }
};

const resolveArguments = (
  args: unknown[],
  replacements: Record<string, string>,
): string[] =>
  args.flatMap((argument) => {
    if (typeof argument === "string") {
      return [replacePlaceholders(argument, replacements)];
    }

    if (!argument || typeof argument !== "object") {
      return [];
    }

    const candidate = argument as {
      rules?: Array<{
        action: "allow" | "disallow";
        os?: { name?: string };
        features?: Record<string, boolean>;
      }>;
      value?: string | string[];
    };

    if (!rulesAllow(candidate.rules) || !candidate.value) {
      return [];
    }

    const values = Array.isArray(candidate.value) ? candidate.value : [candidate.value];
    return values.map((value) => replacePlaceholders(value, replacements));
  });

const replacePlaceholders = (value: string, replacements: Record<string, string>) =>
  value.replace(/\$\{([^}]+)\}/g, (_, key: string) => replacements[key] ?? "");

const splitMinecraftArguments = (input: string) =>
  input.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((part) => part.replace(/^"|"$/g, "")) ?? [];

const stripMemoryJvmArgs = (args: string[]) =>
  args.filter((argument) => !/^-Xm[sx]/i.test(argument));

const uniquePaths = (paths: string[]) => {
  const seen = new Set<string>();

  return paths.filter((candidate) => {
    const key = path.resolve(candidate).toLowerCase();

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
};

const summarizeLaunchFailure = (output: string[], gameDir?: string, startedAt?: number) => {
  const lines = [
    ...output.flatMap((entry) => entry.split(/\r?\n/)),
    ...(gameDir ? readInstanceLaunchLogLines(gameDir, startedAt) : []),
  ].filter(Boolean);
  const rootCause = lines.find((line) =>
    /exception in thread|caused by:|\[(?:fatal|error)\]|java\.[\w.]+(?:exception|error):/i.test(
      line,
    ),
  );
  const tail = lines.slice(-28);
  const selected = rootCause && !tail.includes(rootCause) ? [rootCause, ...tail] : tail;
  const silentForgeExit = !rootCause && looksLikeSilentForgeBootstrapExit(tail);

  if (silentForgeExit) {
    selected.unshift(
      "Forge fechou durante o bootstrap sem registrar uma causa clara. O launcher anexou o fim do debug.log para identificar o ultimo ponto antes da queda.",
    );
  }

  return selected.join("\n").slice(-3000);
};

const readInstanceLaunchLogLines = (gameDir: string, startedAt?: number) => {
  const logsDir = path.join(gameDir, "logs");
  const candidates = ["debug.log", "latest.log"]
    .map((name) => path.join(logsDir, name))
    .filter((filePath) => existsSync(filePath))
    .filter((filePath) => {
      if (!startedAt) {
        return true;
      }

      try {
        return statSync(filePath).mtimeMs >= startedAt - 5_000;
      } catch {
        return false;
      }
    });

  return uniqueLineList(
    candidates.flatMap((filePath) => {
      try {
        return readFileSync(filePath, "utf8").split(/\r?\n/).slice(-80);
      } catch {
        return [];
      }
    }),
  );
};

const uniqueLineList = (lines: string[]) => Array.from(new Set(lines.filter(Boolean)));

const isMinecraftStartupComplete = (output: string[]) => {
  const text = output.join("\n");

  return /Game took \d+(?:\.\d+)? seconds to start/i.test(text) ||
    /Created: .+textures\/atlas\/.+-atlas/i.test(text) ||
    /Loaded \d+ shader sources/i.test(text) ||
    /Connecting to .+, \d+/i.test(text) ||
    /Sound engine started/i.test(text) ||
    /OpenAL initialized/i.test(text);
};

const looksLikeSilentForgeBootstrapExit = (lines: string[]) => {
  if (lines.length === 0) {
    return false;
  }

  const joined = lines.join("\n");
  const lastMeaningful = [...lines].reverse().find((line) => line.trim());

  return Boolean(
    lastMeaningful &&
      /moddiscovery|ModFileParser|ModFileInfo|EARLYDISPLAY|MODLAUNCHER/i.test(joined) &&
      !/loading complete|minecraft client initialized|Stopping!/i.test(joined),
  );
};

const ensureMinecraftJarIsIgnored = (args: string[], ignoredNames: string | string[]) => {
  const requiredIgnored = (Array.isArray(ignoredNames) ? ignoredNames : [ignoredNames])
    .map((entry) => entry.trim())
    .filter(Boolean);

  return args.map((argument) => {
    if (!argument.startsWith("-DignoreList=")) {
      return argument;
    }

    const ignored = argument
      .slice("-DignoreList=".length)
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);

    for (const required of requiredIgnored) {
      if (!ignored.some((entry) => entry.toLowerCase() === required.toLowerCase())) {
        ignored.push(required);
      }
    }

    return `-DignoreList=${ignored.join(",")}`;
  });
};

const buildMemoryJvmArgs = (ramMb: number) => {
  const maxMemory = Math.min(65536, Math.max(1024, Math.round(ramMb)));
  const initialMemory = Math.min(512, maxMemory);

  return [`-Xms${initialMemory}M`, `-Xmx${maxMemory}M`];
};

const getLaunchVersionName = (instance: LauncherInstance, fallback: string) => {
  if (instance.loader === "forge" && instance.loaderVersion) {
    return `forge-${instance.loaderVersion}`;
  }

  if (instance.loader === "neoforge" && instance.loaderVersion) {
    return `neoforge-${instance.loaderVersion}`;
  }

  return fallback;
};

const readInstanceJvmArgs = (gameDir: string) => {
  const argsPath = path.join(gameDir, "config", "mlultimate-jvm.args");

  if (!existsSync(argsPath)) {
    return [];
  }

  try {
    return readFileSync(argsPath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .filter((line) => !/^-Xm[sx]/i.test(line));
  } catch {
    return [];
  }
};

const normalizeMinecraftWindowOptions = (gameDir: string, windowMode: MinecraftWindowMode = "windowed") => {
  const optionsPath = path.join(gameDir, "options.txt");

  try {
    const lines = existsSync(optionsPath)
      ? readFileSync(optionsPath, "utf8").split(/\r?\n/)
      : [];
    const isFullscreen = windowMode === "fullscreen";
    const targetValue = isFullscreen ? "fullscreen:true" : "fullscreen:false";
    let wroteFullscreen = false;
    let wroteTouchscreen = false;
    const nextLines = lines
      .filter((line, index) => line || index < lines.length - 1)
      .map((line) => {
        if (/^fullscreen:/i.test(line)) {
          wroteFullscreen = true;
          return targetValue;
        }

        if (/^touchscreen:/i.test(line)) {
          wroteTouchscreen = true;
          return "touchscreen:false";
        }

        return line;
      });

    if (!wroteFullscreen) {
      nextLines.push(targetValue);
    }
    if (!wroteTouchscreen) {
      nextLines.push("touchscreen:false");
    }

    writeFileSync(optionsPath, `${nextLines.join("\n")}\n`, "utf8");
  } catch {
    // Window state repair is best-effort; launch should continue if options.txt is locked.
  }
};

const keepMinecraftWindowResizable = (pid?: number, windowMode: MinecraftWindowMode = "windowed") => {
  if (process.platform !== "win32" || !pid || windowMode === "fullscreen") {
    return;
  }

  const helperDir = path.join(app.getPath("userData"), "helpers");
  const helperPath = path.join(helperDir, "minecraft-window-repair.ps1");
  const script = `
param([int]$TargetPid, [string]$TargetWindowMode = "windowed")

if ($TargetWindowMode -eq "fullscreen") {
  exit 0
}

$code = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;

public static class NativeWindow {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")]
  public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

  [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr")]
  public static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

  [DllImport("user32.dll")]
  public static extern bool DrawMenuBar(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern IntPtr GetSystemMenu(IntPtr hWnd, bool bRevert);

  [DllImport("user32.dll")]
  public static extern bool EnableMenuItem(IntPtr hMenu, uint uIDEnableItem, uint uEnable);

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, ref RECT lpRect);

  [DllImport("user32.dll")]
  public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint dwFlags);

  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  public static IntPtr[] FindMinecraftWindows(uint targetPid) {
    var handles = new List<IntPtr>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) {
        return true;
      }

      uint windowPid = 0;
      GetWindowThreadProcessId(hWnd, out windowPid);
      if (targetPid > 0 && windowPid != targetPid) {
        return true;
      }

      var className = new StringBuilder(256);
      GetClassName(hWnd, className, className.Capacity);
      var text = new StringBuilder(256);
      GetWindowText(hWnd, text, text.Capacity);
      var classStr = className.ToString();
      var titleStr = text.ToString();

      if (classStr.IndexOf("GLFW30", StringComparison.OrdinalIgnoreCase) >= 0 ||
          classStr.IndexOf("SunAwtFrame", StringComparison.OrdinalIgnoreCase) >= 0 ||
          titleStr.IndexOf("Minecraft", StringComparison.OrdinalIgnoreCase) >= 0) {
        handles.Add(hWnd);
      }

      return true;
    }, IntPtr.Zero);

    return handles.ToArray();
  }
}

[StructLayout(LayoutKind.Sequential)]
public struct RECT {
  public int Left;
  public int Top;
  public int Right;
  public int Bottom;
}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
public struct MONITORINFO {
  public int cbSize;
  public RECT rcMonitor;
  public RECT rcWork;
  public int dwFlags;
}
'@

try {
  Add-Type -TypeDefinition $code -ErrorAction Stop
} catch {}

$GWL_STYLE = -16
$WS_OVERLAPPED = 0x00000000L
$WS_CAPTION = 0x00C00000L
$WS_SYSMENU = 0x00080000L
$WS_THICKFRAME = 0x00040000L
$WS_MINIMIZEBOX = 0x00020000L
$WS_MAXIMIZEBOX = 0x00010000L
$WS_OVERLAPPEDWINDOW = ($WS_OVERLAPPED -bor $WS_CAPTION -bor $WS_SYSMENU -bor $WS_THICKFRAME -bor $WS_MINIMIZEBOX -bor $WS_MAXIMIZEBOX)
$WS_POPUP = 0x80000000L
$SWP_FRAMECHANGED = 0x0020
$SWP_NOMOVE = 0x0002
$SWP_NOSIZE = 0x0001
$SWP_NOZORDER = 0x0004
$SWP_NOACTIVATE = 0x0010
$SW_MAXIMIZE = 3
$flags = $SWP_FRAMECHANGED -bor $SWP_NOMOVE -bor $SWP_NOSIZE -bor $SWP_NOZORDER -bor $SWP_NOACTIVATE
$SC_SIZE = 0xF000
$SC_MOVE = 0xF010
$SC_MAXIMIZE = 0xF030
$MF_BYCOMMAND = 0x00000000
$MF_ENABLED = 0x00000000
$MONITOR_DEFAULTTONEAREST = 2
$configured = 0
$attempts = 0
$maxAttempts = 30

while ($attempts -lt $maxAttempts) {
  $attempts += 1
  $minecraftWindows = @()

  try {
    $minecraftWindows = @([NativeWindow]::FindMinecraftWindows([uint]$TargetPid))
  } catch {}

  if ($minecraftWindows.Count -gt 0) {
    foreach ($handle in $minecraftWindows) {
      if ($handle -ne [IntPtr]::Zero) {
        $style = [NativeWindow]::GetWindowLongPtr($handle, $GWL_STYLE).ToInt64()
        $menu = [NativeWindow]::GetSystemMenu($handle, $false)
        if ($menu -ne [IntPtr]::Zero) {
          [void][NativeWindow]::EnableMenuItem($menu, $SC_SIZE, $MF_BYCOMMAND -bor $MF_ENABLED)
          [void][NativeWindow]::EnableMenuItem($menu, $SC_MOVE, $MF_BYCOMMAND -bor $MF_ENABLED)
          [void][NativeWindow]::EnableMenuItem($menu, $SC_MAXIMIZE, $MF_BYCOMMAND -bor $MF_ENABLED)
        }
        $windowRect = New-Object RECT
        $monitorInfo = New-Object MONITORINFO
        $monitorInfo.cbSize = [Runtime.InteropServices.Marshal]::SizeOf([MONITORINFO])
        $monitor = [NativeWindow]::MonitorFromWindow($handle, $MONITOR_DEFAULTTONEAREST)
        $isFullscreen = $false

        if ([NativeWindow]::GetWindowRect($handle, [ref]$windowRect) -and
            $monitor -ne [IntPtr]::Zero -and
            [NativeWindow]::GetMonitorInfo($monitor, [ref]$monitorInfo)) {
          $tolerance = 3
          $isFullscreen =
            [Math]::Abs($windowRect.Left - $monitorInfo.rcMonitor.Left) -le $tolerance -and
            [Math]::Abs($windowRect.Top - $monitorInfo.rcMonitor.Top) -le $tolerance -and
            [Math]::Abs($windowRect.Right - $monitorInfo.rcMonitor.Right) -le $tolerance -and
            [Math]::Abs($windowRect.Bottom - $monitorInfo.rcMonitor.Bottom) -le $tolerance
        }

        if (-not $isFullscreen) {
          $nextStyle = $style -bor $WS_OVERLAPPEDWINDOW
          if ($nextStyle -ne $style) {
            [void][NativeWindow]::SetWindowLongPtr($handle, $GWL_STYLE, [IntPtr]::new($nextStyle))
            [void][NativeWindow]::SetWindowPos($handle, [IntPtr]::Zero, 0, 0, 0, 0, $flags)
            [void][NativeWindow]::DrawMenuBar($handle)
          }

          if ($TargetWindowMode -eq "borderless") {
            [void][NativeWindow]::ShowWindow($handle, $SW_MAXIMIZE)
          }
        }
        $configured += 1
      }
    }

    if ($configured -ge 2) {
      break
    }
  }

  try {
    [void](Get-Process -Id $TargetPid -ErrorAction Stop)
  } catch {
    break
  }

  Start-Sleep -Milliseconds 500
}
`;

  try {
    mkdirSync(helperDir, { recursive: true });
    writeFileSync(helperPath, script, "utf8");
    const helper = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-File",
        helperPath,
        String(pid),
        windowMode,
      ],
      {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      },
    );
    helper.unref();
  } catch {
    // The Minecraft process can still launch normally if the native window helper is unavailable.
  }
};

const isFabricBasedLoader = (loader: string) =>
  loader === "fabric" || loader === "iris" || loader === "iris-sodium";

const legacyPvpModPattern = /(basichud|oneconfig|togglesneak|betterhurtcam|essential|cpsdisplay|vanillahud|polysprint|betterfps|hitdelayfix|simpletimechanger).*\.jar$/i;
const legacyPvpFolders = ["OneConfig", "essential", ".mixin.out"];

const cleanupLegacyPvpKitArtifacts = (instance: LauncherInstance) => {
  if (
    instance.minecraftVersion !== "1.8.9" ||
    instance.loader !== "forge" ||
    !instance.name.toLowerCase().includes("pvp")
  ) {
    return [];
  }

  const removed: string[] = [];

  for (const folder of legacyPvpFolders) {
    if (removePathInsideGameDir(instance.gameDir, folder)) {
      removed.push(folder);
    }
  }

  const modsDir = path.join(instance.gameDir, "mods");

  if (!existsSync(modsDir)) {
    return removed;
  }

  for (const entry of readdirSync(modsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !legacyPvpModPattern.test(entry.name)) {
      continue;
    }

    if (removePathInsideGameDir(instance.gameDir, path.join("mods", entry.name))) {
      removed.push(entry.name);
    }
  }

  return removed;
};

const ensureOfficialPvpModInstalled = (instance: LauncherInstance): boolean => {
  if (
    instance.minecraftVersion !== "1.8.9" ||
    instance.loader !== "forge" ||
    !instance.name.toLowerCase().includes("pvp")
  ) {
    return false;
  }

  const modsDir = path.join(instance.gameDir, "mods");
  if (!existsSync(modsDir)) {
    mkdirSync(modsDir, { recursive: true });
  }

  const targetMod = path.join(modsDir, "MLUltimate-Client-1.8.9.jar");
  const legacyTargetMod = path.join(modsDir, "MLUltimate-PvP-1.8.9.jar");
  if (existsSync(legacyTargetMod)) {
    try {
      rmSync(legacyTargetMod, { force: true });
    } catch {
      // Ignore cleanup error if file cannot be removed
    }
  }

  const candidateSources = [
    path.join(process.cwd(), "dist-mod", "MLUltimate-Client-1.8.9.jar"),
    path.join(process.cwd(), "dist-mod", "MLUltimate-PvP-1.8.9.jar"),
    path.join(__dirname, "..", "..", "dist-mod", "MLUltimate-Client-1.8.9.jar"),
    path.join(__dirname, "..", "..", "dist-mod", "MLUltimate-PvP-1.8.9.jar"),
    path.join(getLauncherDataSubpath("Minecraft"), "libraries", "net", "mlultimate", "client", "1.8.9", "MLUltimate-Client-1.8.9.jar"),
    path.join(getLauncherDataSubpath("Minecraft"), "libraries", "dev", "mlultimate", "pvp", "1.8.9", "MLUltimate-PvP-1.8.9.jar"),
  ];

  if (existsSync(targetMod)) {
    const targetStat = statSync(targetMod);
    for (const src of candidateSources) {
      if (existsSync(src)) {
        const srcStat = statSync(src);
        if (srcStat.size !== targetStat.size || srcStat.mtimeMs > targetStat.mtimeMs) {
          try {
            copyFileSync(src, targetMod);
            return true;
          } catch (err) {
            console.warn("Falha ao atualizar mod oficial:", err);
          }
        }
        return false;
      }
    }
    return false;
  }

  for (const src of candidateSources) {
    if (existsSync(src)) {
      try {
        copyFileSync(src, targetMod);
        return true;
      } catch (err) {
        console.warn("Falha ao copiar mod PvP oficial:", err);
      }
    }
  }

  return false;
};

const removePathInsideGameDir = (gameDir: string, relativePath: string) => {
  const root = path.resolve(gameDir);
  const target = path.resolve(root, relativePath);
  const relative = path.relative(root, target);

  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return false;
  }

  if (!existsSync(target)) {
    return false;
  }

  rmSync(target, { recursive: true, force: true });
  return true;
};

const minecraftOperatingSystem = () => {
  if (process.platform === "win32") {
    return "windows";
  }

  if (process.platform === "darwin") {
    return "osx";
  }

  return "linux";
};

const killProcessTree = (child: ChildProcess) =>
  new Promise<void>((resolve) => {
    if (!child.pid || child.killed) {
      resolve();
      return;
    }

    if (process.platform !== "win32") {
      child.kill("SIGTERM");
      resolve();
      return;
    }

    const taskkill = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });

    taskkill.once("exit", () => resolve());
    taskkill.once("error", () => {
      child.kill();
      resolve();
    });
  });

const rulesAllow = (
  rules?: Array<{
    action: "allow" | "disallow";
    os?: { name?: string };
    features?: Record<string, boolean>;
  }>,
) => {
  if (!rules || rules.length === 0) {
    return true;
  }

  let allowed = false;

  for (const rule of rules) {
    const osMatches = !rule.os?.name || rule.os.name === minecraftOperatingSystem();
    const featureMatches = !rule.features;

    if (osMatches && featureMatches) {
      allowed = rule.action === "allow";
    }
  }

  return allowed;
};

const mavenPath = (coordinate: string) => {
  const [group, artifact, version, classifier] = coordinate.split(":");

  if (!group || !artifact || !version) {
    throw new Error(`Coordenada Maven invalida: ${coordinate}`);
  }

  const fileName = classifier
    ? `${artifact}-${version}-${classifier}.jar`
    : `${artifact}-${version}.jar`;

  return path.join(...group.split("."), artifact, version, fileName);
};

const safeMavenPath = (coordinate: string) => {
  try {
    return mavenPath(coordinate);
  } catch {
    return null;
  }
};

const writeLaunchDiagnostics = (gameDir: string, javaBin: string, args: string[]) => {
  try {
    const logsDir = path.join(gameDir, "logs");
    mkdirSync(logsDir, { recursive: true });
    const redactedArgs = args.map((argument, index) => {
      const previous = args[index - 1];

      if (previous === "--accessToken" || previous === "--clientId" || previous === "--xuid") {
        return "********";
      }

      return argument;
    });

    writeFileSync(
      path.join(logsDir, "mlultimate-launch-command.json"),
      JSON.stringify(
        {
          createdAt: new Date().toISOString(),
          cwd: gameDir,
          javaBin,
          args: redactedArgs,
          commandLine: [javaBin, ...redactedArgs].join(" "),
        },
        null,
        2,
      ),
      "utf8",
    );
  } catch {
    // Diagnostics should never block the game launch.
  }
};
