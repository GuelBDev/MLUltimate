import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, existsSync, statSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { net } from "electron";
import type { DownloadItem } from "../../src/types/launcher";

type DownloadOptions = {
  label: string;
  url: string;
  destination: string;
  sha1?: string;
  visible?: boolean;
  onProgress?: (progress: { deltaBytes: number; bytesReceived: number; totalBytes?: number }) => void;
  groupId?: string;
  groupTitle?: string;
  contentType?: DownloadItem["contentType"];
  contentVersion?: string;
  contentName?: string;
};

type EmitDownloads = (items: DownloadItem[]) => void;

export class DownloadManager {
  private downloads = new Map<string, DownloadItem>();
  private hiddenTasks = new Set<string>();
  private inFlightByDestination = new Map<string, Promise<string>>();
  private controllers = new Map<string, AbortController>();
  private flushTimer: NodeJS.Timeout | null = null;
  private pendingFlush = false;

  constructor(private readonly emit: EmitDownloads) {}

  list() {
    return [...this.downloads.values()]
      .filter((item) => !this.hiddenTasks.has(item.id) && !isInternalMinecraftTask(item))
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  }

  async download(options: DownloadOptions) {
    const normalizedDestination = path.resolve(options.destination).toLowerCase();
    const running = this.inFlightByDestination.get(normalizedDestination);

    if (running) {
      return running;
    }

    const downloadPromise = this.downloadOnce(options).finally(() => {
      this.inFlightByDestination.delete(normalizedDestination);
    });

    this.inFlightByDestination.set(normalizedDestination, downloadPromise);
    return downloadPromise;
  }

  cancel(downloadId: string) {
    const item = this.downloads.get(downloadId);

    if (!item || !["queued", "running"].includes(item.status)) {
      return;
    }

    item.status = "cancelled";
    item.completedAt = new Date().toISOString();
    item.speedBytesPerSecond = 0;
    this.controllers.get(downloadId)?.abort();
    this.flush();
  }

  throwIfCancelled(taskId: string) {
    if (this.downloads.get(taskId)?.status === "cancelled") {
      throw new DownloadCancelledError();
    }
  }

  private async downloadOnce(options: DownloadOptions) {
    const {
      label,
      url,
      destination,
      sha1,
      visible = true,
      onProgress,
      groupId,
      groupTitle,
      contentType,
      contentVersion,
      contentName,
    } = options;

    if (existsSync(destination) && sha1) {
      const currentSha1 = await hashFile(destination);

      if (currentSha1 === sha1) {
        return destination;
      }
    }

    if (existsSync(destination) && !sha1) {
      try {
        const stats = statSync(destination);
        if (stats.size > 0) {
          return destination;
        }
        await rm(destination, { force: true });
      } catch {
        // Se falhar ao ler stats, continua para download
      }
    }

    const id = randomUUID();
    const controller = new AbortController();
    const startedAt = new Date().toISOString();
    const item: DownloadItem = {
      id,
      label,
      sourceUrl: url,
      destination,
      status: "running",
      progress: 0,
      bytesReceived: 0,
      speedBytesPerSecond: 0,
      startedAt,
      groupId,
      groupTitle,
      contentType,
      contentVersion,
      contentName,
    };

    if (visible) {
      this.downloads.set(id, item);
      this.controllers.set(id, controller);
      this.flush();
    }

    const tempDestination = `${destination}.${id}.part`;
    const maxAttempts = 3;
    let attempt = 0;

    while (attempt < maxAttempts) {
      attempt += 1;

      try {
        await mkdir(path.dirname(destination), { recursive: true });
        await rm(tempDestination, { force: true });

        const response = await fetchWithElectronNet(url, `Download ${label}`, controller.signal);

        if (!response.ok || !response.body) {
          const message = `Download falhou (${response.status}) para ${label}`;
          if ([400, 401, 403, 404, 410].includes(response.status)) {
            throw new NonRetryableDownloadError(message);
          }
          throw new Error(message);
        }

        const totalBytes = Number(response.headers.get("content-length") ?? 0) || undefined;
        const reader = response.body.getReader();
        const file = createWriteStream(tempDestination);
        const hash = createHash("sha1");
        const startTime = Date.now();

        item.totalBytes = totalBytes;
        if (visible) this.flush();

        while (true) {
          if (item.status === "cancelled") {
            throw new DownloadCancelledError();
          }

          const { done, value } = await reader.read();

          if (done) {
            break;
          }

          const chunk = Buffer.from(value);
          hash.update(chunk);
          item.bytesReceived += chunk.byteLength;
          item.progress = totalBytes
            ? Math.min(100, Math.round((item.bytesReceived / totalBytes) * 100))
            : 0;
          item.speedBytesPerSecond =
            item.bytesReceived / Math.max(1, (Date.now() - startTime) / 1000);
          onProgress?.({
            deltaBytes: chunk.byteLength,
            bytesReceived: item.bytesReceived,
            totalBytes,
          });

          if (!file.write(chunk)) {
            await new Promise<void>((resolve) => file.once("drain", resolve));
          }

          if (visible) this.flush();
        }

        await new Promise<void>((resolve, reject) => {
          file.end((error?: Error | null) => {
            if (error) reject(error);
            else resolve();
          });
        });

        const actualSha1 = hash.digest("hex");

        if (sha1 && actualSha1 !== sha1) {
          throw new Error(`SHA-1 invalido para ${label}. Esperado ${sha1}, obtido ${actualSha1}.`);
        }

        if (existsSync(destination)) {
          if (!sha1 || (await hashFile(destination)) === sha1) {
            await rm(tempDestination, { force: true });
          } else {
            await rm(destination, { force: true });
            await rename(tempDestination, destination);
          }
        } else {
          await rename(tempDestination, destination);
        }

        item.status = "completed";
        item.progress = 100;
        item.completedAt = new Date().toISOString();
        item.speedBytesPerSecond = 0;
        if (visible) this.flush();

        return destination;
      } catch (error) {
        await rm(tempDestination, { force: true });
        if (item.status === "cancelled" || error instanceof DownloadCancelledError) {
          item.status = "cancelled";
          item.error = undefined;
          item.completedAt = new Date().toISOString();
          if (visible) this.flush();
          throw error;
        }

        if (attempt < maxAttempts && !(error instanceof NonRetryableDownloadError)) {
          item.bytesReceived = 0;
          item.totalBytes = undefined;
          item.speedBytesPerSecond = 0;
          item.progress = 0;
          if (visible) this.flush();
          await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
          continue;
        }

        item.status = "failed";
        item.error = error instanceof Error ? error.message : "Download falhou.";
        item.completedAt = new Date().toISOString();
        if (visible) this.flush();
        throw error;
      } finally {
        if (attempt >= maxAttempts || item.status === "completed" || item.status === "cancelled") {
          this.controllers.delete(id);
        }
      }
    }

    throw new Error(`Download falhou para ${label} após ${maxAttempts} tentativas.`);
  }

  createTask(label: string, destination: string, sourceUrl = "internal://task", visible = true) {
    const id = randomUUID();
    const item: DownloadItem = {
      id,
      label,
      sourceUrl,
      destination,
      status: "running",
      progress: 0,
      bytesReceived: 0,
      speedBytesPerSecond: 0,
      startedAt: new Date().toISOString(),
    };

    this.downloads.set(id, item);
    if (!visible) {
      this.hiddenTasks.add(id);
    }
    if (visible) this.flush();
    return id;
  }

  updateTask(
    id: string,
    patch: Partial<
      Pick<
        DownloadItem,
        | "label"
        | "destination"
        | "currentStep"
        | "progress"
        | "bytesReceived"
        | "totalBytes"
        | "speedBytesPerSecond"
      >
    >,
  ) {
    const item = this.downloads.get(id);

    if (!item || item.status === "cancelled") {
      return;
    }

    Object.assign(item, patch);
    if (typeof patch.bytesReceived === "number" && typeof patch.speedBytesPerSecond !== "number") {
      const elapsedSeconds = Math.max(1, (Date.now() - Date.parse(item.startedAt)) / 1000);
      item.speedBytesPerSecond = item.bytesReceived / elapsedSeconds;
    }
    if (!this.hiddenTasks.has(id)) this.flush();
  }

  completeTask(id: string) {
    const item = this.downloads.get(id);

    if (!item || item.status === "cancelled") {
      return;
    }

    item.status = "completed";
    item.progress = 100;
    item.speedBytesPerSecond = 0;
    item.completedAt = new Date().toISOString();
    if (!this.hiddenTasks.has(id)) this.flush();
  }

  failTask(id: string, error: unknown) {
    const item = this.downloads.get(id);

    if (!item || item.status === "cancelled") {
      return;
    }

    item.status = "failed";
    item.error = error instanceof Error ? error.message : "Download falhou.";
    item.completedAt = new Date().toISOString();
    if (!this.hiddenTasks.has(id)) this.flush();
  }

  private flush() {
    this.pendingFlush = true;
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        if (this.pendingFlush) {
          this.pendingFlush = false;
          this.emit(this.list());
        }
      }, 150);
    }
  }
}

const isInternalMinecraftTask = (item: DownloadItem) => {
  const destination = path.normalize(item.destination);

  return (
    item.sourceUrl.startsWith("minecraft://") ||
    (/^Minecraft .+ - assets(?:\s|$)/i.test(item.label) &&
      /[\\/]Minecraft[\\/]assets$/i.test(destination)) ||
    (/^(Minecraft|Forge|NeoForge|Fabric|Quilt) .+ - bibliotecas(?:\s|$)/i.test(item.label) &&
      /[\\/]Minecraft[\\/]libraries$/i.test(destination))
  );
};

const hashFile = async (filePath: string) => {
  const { createReadStream } = await import("node:fs");
  const hash = createHash("sha1");
  const stream = createReadStream(filePath);

  for await (const chunk of stream) {
    hash.update(chunk);
  }

  return hash.digest("hex");
};

export class DownloadCancelledError extends Error {
  constructor() {
    super("Download cancelado.");
    this.name = "DownloadCancelledError";
  }
}

export class NonRetryableDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableDownloadError";
  }
}

const fetchWithElectronNet = async (url: string, context: string, signal?: AbortSignal) => {
  try {
    return await net.fetch(url, {
      signal,
      headers: {
        "User-Agent": "MLUltimateLauncher/0.1 (+https://local)",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${context} falhou: ${message}`, { cause: error });
  }
};
