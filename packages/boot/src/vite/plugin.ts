import { resolve } from 'node:path';
import { ArtifactScanner } from '../generator/index.ts';
import { IgnisArtifactsPlugin } from '../bun/plugin.ts';
import { ArtifactSources } from '../bun/sources.ts';

/** The slice of Vite's plugin contract this plugin uses - typed here so `@venizia/ignis-boot` does not depend on `vite`. */
export interface IIgnisVitePlugin {
  name: string;
  enforce: 'pre';
  config: () => { optimizeDeps: { exclude: string[] } };
  configResolved: (config: { root: string }) => void;
  resolveId: (id: string) => string | undefined;
  load: (id: string) => string | undefined;
  transform: (code: string, id: string) => string | undefined;
}

/** `IgnisArtifactsPlugin` for Vite: serves `ignis:artifacts`, replaces `@venizia/ignis-boot/auto` with an eager import of it (a browser bundle is tree-shaken only when eager), inlines every `ArtifactGroup.define` / `application` call, and pins the name of every scanned class - binding keys are built from `Class.name`, and a minifier renames classes. */
export class IgnisArtifactsVitePlugin {
  static readonly RESOLVED_VIRTUAL = `\0${IgnisArtifactsPlugin.VIRTUAL}`;

  static {
    ArtifactSources.useScanner({ scanner: ArtifactScanner.getInstance() });
  }

  /** `root`: the `src` to scan (default: the one beside the `package.json` of Vite's root). */
  /** The file a module id names: vite dev adds a query (`?v=<hash>`) to the id of a node_modules file. */
  static filePathOf(opts: { id: string }): string {
    const queryAt = opts.id.indexOf('?');

    return queryAt === -1 ? opts.id : opts.id.slice(0, queryAt);
  }

  static create(opts: { root?: string } = {}): IIgnisVitePlugin {
    let root = opts.root ? resolve(opts.root) : '';
    let groupFiles = new Set<string>();
    let classesByFile = new Map<string, Set<string>>();
    const autoModule = `import { ${IgnisArtifactsPlugin.EXPORT_NAME} } from '${IgnisArtifactsPlugin.VIRTUAL}';\nimport { AutoArtifactGroup } from './auto-group';\nexport default new AutoArtifactGroup({ content: ${IgnisArtifactsPlugin.EXPORT_NAME} });\n`;

    return {
      name: IgnisArtifactsPlugin.NAME,
      enforce: 'pre',
      // Pre-bundling would hide `auto` inside a dependency chunk, out of reach of `load`.
      config: () => {
        return { optimizeDeps: { exclude: ['@venizia/ignis-boot'] } };
      },
      configResolved: (config) => {
        root ||= ArtifactSources.packageSource({ from: config.root });
        groupFiles = new Set(IgnisArtifactsPlugin.groupDefinitionFiles({ root }));
        classesByFile = IgnisArtifactsPlugin.pinnedClasses({ root, groupFiles: [...groupFiles] });
      },
      resolveId: (id) => {
        return id === IgnisArtifactsPlugin.VIRTUAL
          ? IgnisArtifactsVitePlugin.RESOLVED_VIRTUAL
          : undefined;
      },
      load: (id) => {
        if (id === IgnisArtifactsVitePlugin.RESOLVED_VIRTUAL) {
          return IgnisArtifactsPlugin.render({ root });
        }

        return IgnisArtifactsPlugin.AUTO_MODULE.test(IgnisArtifactsVitePlugin.filePathOf({ id }))
          ? autoModule
          : undefined;
      },
      transform: (code, moduleId) => {
        const id = IgnisArtifactsVitePlugin.filePathOf({ id: moduleId });
        const classNames = classesByFile.get(id);

        if (!groupFiles.has(id) && !classNames) {
          return undefined;
        }

        const grouped = groupFiles.has(id)
          ? IgnisArtifactsPlugin.rewriteGroups({ filePath: id, source: code })
          : code;

        return classNames
          ? IgnisArtifactsPlugin.pinClassNames({ filePath: id, source: grouped, classNames })
          : grouped;
      },
    };
  }
}
