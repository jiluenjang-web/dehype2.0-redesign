import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const repositoryRoot = import.meta.dirname;
const extensionRoot = resolve(repositoryRoot, "extension");
const outputRoot = resolve(repositoryRoot, "dist");

function copyExtensionMetadata(): Plugin {
  return {
    name: "copy-extension-metadata",
    apply: "build",
    async closeBundle() {
      await mkdir(resolve(outputRoot, "img"), { recursive: true });
      const manifest = JSON.parse(
        await readFile(resolve(extensionRoot, "manifest.json"), "utf8"),
      ) as {
        background?: { service_worker?: string };
        content_scripts?: Array<{
          matches: string[];
          js: string[];
        }>;
      };

      if (manifest.background) {
        manifest.background.service_worker = "assets/background.js";
      }

      manifest.content_scripts = (manifest.content_scripts ?? []).map(
        (entry: { matches: string[] }) => ({
          ...entry,
          js: ["assets/content.js"],
        }),
      );

      await Promise.all([
        writeFile(
          resolve(outputRoot, "manifest.json"),
          `${JSON.stringify(manifest, null, 2)}\n`,
        ),
        ...["Dehype.png", "icon-16.png", "icon-32.png", "icon-48.png", "icon-128.png"].map((name) =>
          copyFile(resolve(extensionRoot, "img", name), resolve(outputRoot, "img", name)),
        ),
        // Chrome reads manifest and UI strings from _locales at the extension root.
        cp(resolve(extensionRoot, "_locales"), resolve(outputRoot, "_locales"), { recursive: true }),
      ]);
    },
  };
}

export default defineConfig({
  root: extensionRoot,
  publicDir: false,
  plugins: [copyExtensionMetadata()],
  build: {
    outDir: outputRoot,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: resolve(extensionRoot, "src/sidepanel/index.html"),
        decisionReplay: resolve(extensionRoot, "src/sidepanel/decisionReplay.html"),
        background: resolve(extensionRoot, "src/background/background.ts"),
      },
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: "assets/[name].js",
      },
    },
  },
});
