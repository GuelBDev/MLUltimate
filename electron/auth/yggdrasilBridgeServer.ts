import http from "node:http";
import type { AddressInfo } from "node:net";
import type { MlultimateAuthService } from "./mlultimateAuthService";

function cleanUuid(uuid: string): string {
  return (uuid || "").replace(/-/g, "").toLowerCase();
}

function formatGameProfile(user: {
  uuid?: string;
  username?: string;
  skinUrl?: string;
  skinModel?: string;
}) {
  const profileId = cleanUuid(user.uuid || "c178be68d18d45119be9f429bf7f8791");
  const profileName = user.username || "Player";
  const skinUrl =
    user.skinUrl ||
    "https://textures.minecraft.net/texture/dc8b091c6764553258525b42d76587399db27fd28a4746654e959648cf498";
  const skinModel = user.skinModel || "classic";

  const texturePayload = {
    timestamp: Date.now(),
    profileId,
    profileName,
    textures: {
      SKIN: {
        url: skinUrl,
        ...(skinModel === "slim" ? { metadata: { model: "slim" } } : {}),
      },
    },
  };

  const base64Textures = Buffer.from(JSON.stringify(texturePayload)).toString("base64");

  return {
    id: profileId,
    name: profileName,
    properties: [
      {
        name: "textures",
        value: base64Textures,
      },
    ],
  };
}

export class YggdrasilBridgeServer {
  private server: http.Server | null = null;
  private port = 0;
  private readonly remoteUrl: string;

  constructor(private readonly mlultimateAuth: MlultimateAuthService) {
    this.remoteUrl = this.mlultimateAuth.getYggdrasilUrl();
  }

  async start(): Promise<string> {
    if (this.server && this.port > 0) {
      return `http://127.0.0.1:${this.port}`;
    }

    return new Promise((resolve, reject) => {
      const s = http.createServer(async (req, res) => {
        try {
          await this.handleRequest(req, res);
        } catch (err) {
          console.error("[Yggdrasil Bridge] Error handling request:", err);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "InternalServerError", errorMessage: String(err) }));
        }
      });

      s.listen(0, "127.0.0.1", () => {
        const address = s.address() as AddressInfo;
        this.port = address.port;
        this.server = s;
        console.log(`[Yggdrasil Bridge] Started on http://127.0.0.1:${this.port}`);
        resolve(`http://127.0.0.1:${this.port}`);
      });

      s.on("error", (err) => {
        console.error("[Yggdrasil Bridge] Server error:", err);
        reject(err);
      });
    });
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    const rawUrl = req.url || "/";
    const [pathname, search] = rawUrl.split("?");
    const urlParams = new URLSearchParams(search || "");
    const method = req.method?.toUpperCase() || "GET";

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // 1. Root / Metadata Handshake
    if (pathname === "/" || pathname === "/yggdrasil" || pathname === "/api/yggdrasil") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          meta: {
            serverName: "MLUltimate Yggdrasil Auth",
            implementationName: "MLUltimate Skin Provider",
            implementationVersion: "1.0.0",
            feature: {
              non_email_login: true,
            },
          },
          skinDomains: [
            "textures.minecraft.net",
            "textures.namemc.com",
            "namemc.com",
            "minotar.net",
            "crafatar.com",
            "mc-heads.net",
            "mlultimate.com",
            "*.mlultimate.com",
            "*.supabase.co",
          ],
        }),
      );
      return;
    }

    // 2. Session Join (POST /sessionserver/session/minecraft/join)
    // Esse é o endpoint que o authlib chama quando o jogador entra em um mundo LAN ou servidor
    if (pathname?.endsWith("/sessionserver/session/minecraft/join") && method === "POST") {
      res.writeHead(204);
      res.end();
      return;
    }

    // 3. Session hasJoined (GET /sessionserver/session/minecraft/hasJoined)
    if (pathname?.endsWith("/sessionserver/session/minecraft/hasJoined") && method === "GET") {
      const username = urlParams.get("username") || "Player";
      const activeProfile = this.mlultimateAuth.getActiveProfile();
      const profile = formatGameProfile({
        uuid: activeProfile?.uuid || cleanUuid(username),
        username: activeProfile?.username || username,
      });

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(profile));
      return;
    }

    // 4. Session Profile (GET /sessionserver/session/minecraft/profile/:uuid)
    if (pathname?.includes("/sessionserver/session/minecraft/profile/")) {
      const parts = pathname.split("/");
      const targetUuid = cleanUuid(parts[parts.length - 1] || "");

      // Consulta no servidor remoto da MLUltimate
      try {
        const remoteRes = await fetch(
          `${this.remoteUrl}/sessionserver/session/minecraft/profile/${targetUuid}`,
          { headers: { Accept: "application/json" } },
        );
        if (remoteRes.ok) {
          const bodyText = await remoteRes.text();
          if (bodyText && bodyText.trim().length > 0) {
            res.writeHead(200, {
              "Content-Type": "application/json",
              "Cache-Control": "public, max-age=60",
            });
            res.end(bodyText);
            return;
          }
        }
      } catch (err) {
        console.warn("[Yggdrasil Bridge] Remote profile fetch failed:", err);
      }

      // Fallback para perfil local
      const activeProfile = this.mlultimateAuth.getActiveProfile();
      if (activeProfile) {
        const localProfile = formatGameProfile({
          uuid: activeProfile.uuid,
          username: activeProfile.username,
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(localProfile));
        return;
      }

      res.writeHead(204);
      res.end();
      return;
    }

    // 5. Auth Validate (POST /authserver/validate)
    if (pathname?.endsWith("/authserver/validate") && method === "POST") {
      res.writeHead(204);
      res.end();
      return;
    }

    // 6. Auth Invalidate / Signout
    if (
      (pathname?.endsWith("/authserver/invalidate") || pathname?.endsWith("/authserver/signout")) &&
      method === "POST"
    ) {
      res.writeHead(204);
      res.end();
      return;
    }

    // 7. Auth Refresh (POST /authserver/refresh)
    if (pathname?.endsWith("/authserver/refresh") && method === "POST") {
      const activeProfile = this.mlultimateAuth.getActiveProfile();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          accessToken: activeProfile?.accessToken || "refreshed_token",
          clientToken: "default_client",
          selectedProfile: {
            id: activeProfile?.uuid || "c178be68d18d45119be9f429bf7f8791",
            name: activeProfile?.username || "Player",
          },
        }),
      );
      return;
    }

    // 8. Encaminhar outras requisições para o Yggdrasil remoto
    try {
      const targetUrl = `${this.remoteUrl}${pathname}${search ? `?${search}` : ""}`;
      const forwardRes = await fetch(targetUrl, {
        method,
        headers: { "Content-Type": "application/json" },
      });
      res.writeHead(forwardRes.status, { "Content-Type": "application/json" });
      const text = await forwardRes.text();
      res.end(text);
    } catch {
      res.writeHead(204);
      res.end();
    }
  }

  stop() {
    if (this.server) {
      this.server.close();
      this.server = null;
      this.port = 0;
    }
  }
}
