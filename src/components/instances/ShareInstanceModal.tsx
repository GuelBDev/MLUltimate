import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { X, Share2, Loader2 } from "lucide-react";
import { Button } from "../ui/button";
import { useAppDialog } from "../ui/appDialogContext";
import { launcherApi } from "../../services/launcherApi";
import type {
  LauncherInstance,
  ExportInstanceFolder,
  ExportInstanceFormat,
} from "../../types/launcher";

const defaultExportFolders: ExportInstanceFolder[] = [
  "config",
  "datapacks",
  "mods",
  "resourcepacks",
  "shaderpacks",
];

const exportFolderLabels: Record<ExportInstanceFolder, string> = {
  config: "configurações (config)",
  datapacks: "data packs (datapacks)",
  mods: "mods (mods)",
  resourcepacks: "texturas (resourcepacks)",
  shaderpacks: "shaders (shaderpacks)",
};

interface ShareInstanceModalProps {
  instance: LauncherInstance;
  isOpen: boolean;
  onClose: () => void;
}

export const ShareInstanceModal = ({
  instance,
  isOpen,
  onClose,
}: ShareInstanceModalProps) => {
  const dialog = useAppDialog();
  const [exportFormat, setExportFormat] = useState<ExportInstanceFormat>("zip");
  const [exportFolders, setExportFolders] = useState<ExportInstanceFolder[]>(defaultExportFolders);

  const exportMutation = useMutation({
    mutationFn: () =>
      launcherApi.exportInstance({
        instanceId: instance.id,
        format: exportFormat,
        folders: exportFolders,
      }),
    onSuccess: async (result) => {
      if (!result) return;
      onClose();
      await dialog.alert({
        title: "Perfil exportado com sucesso",
        description: `Pacote salvo em ${result.filePath}.${
          result.manifestFiles > 0
            ? ` O pacote possui ${result.manifestFiles} arquivo(s) em manifesto e ${result.overrideFiles} arquivo(s) incluídos.`
            : ` O pacote contém ${result.overrideFiles} arquivo(s) incluídos.`
        }`,
        confirmLabel: "Concluir",
        tone: "success",
      });
    },
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm">
      <section className="my-4 w-full max-w-xl overflow-hidden rounded-2xl border border-white/12 bg-[#1f1f1f] shadow-2xl shadow-black/50">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#60A5FA]">
              {exportFormat === "mrpack"
                ? "Modpack Modrinth (.mrpack)"
                : exportFormat === "mlultimate"
                  ? "Pacote MLUltimate (.mlultimate)"
                  : "Pacote CurseForge (.zip)"}
            </p>
            <h2 className="mt-2 text-xl font-semibold text-white">
              Compartilhar {instance.name}
            </h2>
            <p className="mt-2 text-sm leading-6 text-[#94A3B8]">
              {exportFormat === "mrpack"
                ? "Cria um arquivo .mrpack compatível com o Modrinth com índice e pasta overrides."
                : exportFormat === "mlultimate"
                  ? "Cria um pacote nativo .mlultimate com configuração completa para restauração direta."
                  : "Cria um arquivo .zip com manifest.json e overrides, compatível com CurseForge e MLUltimate."}
            </p>
          </div>
          <button
            type="button"
            className="rounded-xl p-2 text-[#94A3B8] hover:bg-white/8 hover:text-white"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Escolha o formato do arquivo
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "zip" as const, label: ".zip", desc: "CurseForge / Geral" },
                { id: "mrpack" as const, label: ".mrpack", desc: "Modrinth" },
                { id: "mlultimate" as const, label: ".mlultimate", desc: "Nativo MLUltimate" },
              ].map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setExportFormat(fmt.id)}
                  className={`flex flex-col items-center rounded-xl border p-3 text-center transition ${
                    exportFormat === fmt.id
                      ? "border-[#3B82F6] bg-[#3B82F6]/15 text-white shadow-md shadow-blue-500/10"
                      : "border-white/10 bg-[#161B22] text-[#94A3B8] hover:border-white/20 hover:text-white"
                  }`}
                >
                  <span className="font-mono text-sm font-bold text-white">{fmt.label}</span>
                  <span className="mt-1 text-[11px] text-[#94A3B8]">{fmt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-3 text-sm font-semibold text-white">
              Selecione os arquivos e pastas do pacote
            </p>
            <div className="overflow-hidden rounded-xl border border-white/10 bg-[#161B22]">
              {defaultExportFolders.map((folder) => {
                const checked = exportFolders.includes(folder);
                return (
                  <label
                    key={folder}
                    className="flex cursor-pointer items-center gap-3 border-b border-white/8 px-4 py-3 text-sm text-[#D8DEE9] last:border-0 hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setExportFolders((current) =>
                          checked
                            ? current.filter((item) => item !== folder)
                            : [...current, folder],
                        )
                      }
                      className="h-5 w-5 accent-[#3B82F6]"
                    />
                    <span className="font-medium">{exportFolderLabels[folder]}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {exportMutation.error instanceof Error ? (
            <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-sm text-red-100">
              {exportMutation.error.message}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-3 border-t border-white/10 px-5 py-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={exportMutation.isPending}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={() => exportMutation.mutate()}
            disabled={exportFolders.length === 0 || exportMutation.isPending}
            className="bg-[#3B82F6] hover:bg-[#60A5FA]"
          >
            {exportMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Exportando...
              </>
            ) : (
              <>
                <Share2 className="h-4 w-4" />
                Exportar e Salvar
              </>
            )}
          </Button>
        </div>
      </section>
    </div>
  );
};
