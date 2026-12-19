import type { BunPlugin } from 'bun';
import { getError } from '@venizia/ignis-helpers';
import { existsSync, globSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { Visitor, type CallExpression, type ObjectPropertyKind } from 'oxc-parser';
import { ArtifactIndexEmitter, ArtifactScanner, ArtifactStereotypes } from '../generator/index.ts';
import { SourceSyntax } from '../generator/syntax.ts';
import { ArtifactSources } from './sources.ts';

/** Serves `ignis:artifacts` - the application's generated index, rendered in memory from the scanner. At run time it is a virtual module (`build.module`); in `Bun.build` it is resolved and loaded (`onResolve`/`onLoad`), so a binary carries the list and never scans. */
export class IgnisArtifactsPlugin {
  static readonly NAME = 'ignis-artifacts';
  static readonly VIRTUAL = 'ignis:artifacts';

  private static readonly FILE_START = /^\u{FEFF}?(?:#![^\r\n]*(?:\r\n|[\r\n]))?/u;
  static readonly EXPORT_NAME = 'GeneratedArtifacts';

  /** `@venizia/ignis-boot/auto`, from source or from `dist/esm` - replaced at build time by a static re-export of the virtual module. */
  static readonly AUTO_MODULE =
    /[\\/](?:@venizia[\\/]ignis-boot|packages[\\/]boot)[\\/](?:dist[\\/]esm|src)[\\/]bun[\\/]auto\.(?:ts|js)$/;

  /** A text test for a file worth parsing: `ArtifactGroup.define(`, with any spacing or line break around the dot. */
  static readonly DEFINE_CALL = /ArtifactGroup\s*\.\s*(?:define|application)\s*\(/;

  private static readonly RUNTIME_KEY = Symbol.for('@venizia/ignis-boot:artifacts-runtime-plugin');

  static {
    ArtifactSources.useScanner({ scanner: ArtifactScanner.getInstance() });
  }

  /** The `src` beside the nearest `package.json` at or above `from` (default: the entry module's directory). */
  static defaultRoot(opts: { from?: string } = {}): string {
    return ArtifactSources.packageSource({
      from: opts.from ?? IgnisArtifactsPlugin.entryDirectory(),
    });
  }

  /** The entry module's directory (`Bun.main`), so the root never depends on where the process was started; the working directory only when there is no entry file (`bun -e`, a REPL). */
  static entryDirectory(): string {
    const entry = ArtifactSources.entry();

    return entry ? dirname(entry) : process.cwd();
  }

  /** The index as module source: every import absolute, since a virtual module has no directory to resolve from. With `entry` in a compiled tree, each class is imported from that tree (`ArtifactSources.runningArtifacts`). */
  static render(opts: { root: string; entry?: string }): string {
    const root = resolve(opts.root);

    if (!existsSync(root)) {
      throw getError({
        message: `[IgnisArtifactsPlugin] ${dirname(root)} has no src directory (${root}) | Auto artifacts scan the src beside the package.json of the entry module; pass IgnisArtifactsPlugin.create({ root }), or use ArtifactGroup.application() in the application's own source`,
      });
    }

    const outFile = join(root, '__ignis_artifacts__.ts');
    const artifacts = ArtifactSources.scan({ packageSource: root });

    return ArtifactIndexEmitter.render({
      artifacts: opts.entry
        ? ArtifactSources.runningArtifacts({ artifacts, from: opts.entry })
        : artifacts,
      outFile,
      exportName: IgnisArtifactsPlugin.EXPORT_NAME,
      command: { root, out: outFile },
      absoluteImports: true,
    });
  }

  /** Rewrites every `ArtifactGroup.define({ folder: '<literal>' })` and `ArtifactGroup.application()` in a source file to carry its classes as `content`, imported by absolute path - a binary then holds each group's list and never scans. A group with no decorated class, or a call the plugin cannot read (an aliased `ArtifactGroup`, a folder that is not a string literal), fails the build. */
  static rewriteGroups(opts: { filePath: string; source: string }): string {
    const { filePath, source } = opts;
    const { program } = SourceSyntax.parse({ filePath, text: source });
    const aliases = new Set<string>();

    const importedNames = SourceSyntax.namedImports({ program });

    for (const { imported, local } of importedNames) {
      if (imported === 'ArtifactGroup' && local !== 'ArtifactGroup') {
        aliases.add(local);
      }
    }

    const edits: Array<{ at: number; text: string }> = [];
    const imports: string[] = [];
    let counter = 0;

    // Annotated: only a declared `never` narrows the code after a call.
    const refuse: (node: CallExpression, reason: string) => never = (node, reason) => {
      const line = SourceSyntax.lineOf({ text: source, offset: node.start });
      throw getError({
        message: `[IgnisArtifactsPlugin] An ArtifactGroup call at ${filePath}:${line} cannot be rewritten | ${reason} - write ArtifactGroup.define({ folder: '<name>' }) or ArtifactGroup.application() with the class imported under its own name`,
      });
    };

    const isCompiled = !ArtifactStereotypes.SOURCE_EXTENSION.test(filePath);

    const contentLiteral = (folder: string | undefined, ignore?: string[]): string => {
      const artifacts = ArtifactSources.folderArtifacts({ folder, site: filePath, ignore });

      if (artifacts.length === 0) {
        throw getError({
          message: `[IgnisArtifactsPlugin] ArtifactGroup '${folder ?? '<application>'}' resolved to no class | ${filePath} - check the folder name and that its classes carry a stereotype decorator`,
        });
      }

      const fields: string[] = [];

      /** How the generated literal names one class: a `require` in a compiled file, else an import of its own. */
      const reference = (artifact: { filePath: string; className: string }): string => {
        if (isCompiled) {
          return `require(${JSON.stringify(artifact.filePath)}).${artifact.className}`;
        }

        counter += 1;
        const local = `__ignis_group_${counter}`;
        const path = artifact.filePath
          .split(sep)
          .join('/')
          .replace(ArtifactStereotypes.SOURCE_EXTENSION, '');
        imports.push(`import { ${artifact.className} as ${local} } from '${path}';`);

        return local;
      };

      for (const { type, field } of ArtifactStereotypes.EMIT_ORDER) {
        const locals = artifacts
          .filter((artifact) => {
            return artifact.type === type;
          })
          .map((artifact) => {
            return reference(artifact);
          });

        if (locals.length > 0) {
          fields.push(`${field}: [${locals.join(', ')}]`);
        }
      }

      const custom = ArtifactStereotypes.groupCustom({ artifacts }).map(
        ({ type, artifacts: group }) => {
          const locals = group.map((artifact) => {
            return reference(artifact);
          });

          return `${JSON.stringify(type)}: [${locals.join(', ')}]`;
        },
      );

      if (custom.length > 0) {
        fields.push(`${ArtifactStereotypes.CUSTOM_FIELD}: { ${custom.join(', ')} }`);
      }

      return `{ ${fields.join(', ')} }`;
    };

    // A call that was handled is not read again inside itself.
    let handledUntil = 0;

    const handle = (call: CallExpression): void => {
      const access = call.callee;

      if (
        access.type !== 'MemberExpression' ||
        access.computed ||
        access.property.type !== 'Identifier' ||
        !(access.property.name === 'define' || access.property.name === 'application')
      ) {
        return;
      }

      const target = access.object;

      if (target.type !== 'Identifier' && target.type !== 'MemberExpression') {
        return;
      }

      if (
        target.type === 'MemberExpression' &&
        (target.computed || target.property.type !== 'Identifier')
      ) {
        return;
      }

      const callee = target.type === 'Identifier' ? target.name : target.property.name;
      const isApplication = access.property.name === 'application';

      if (target.type === 'Identifier' && aliases.has(callee)) {
        refuse(call, `ArtifactGroup is imported as ${callee}`);
      }

      if (callee !== 'ArtifactGroup') {
        return;
      }

      handledUntil = call.end;
      const [argument] = call.arguments;

      if (isApplication && !argument) {
        edits.push({
          at: SourceSyntax.argumentsStart({ text: source, callEnd: call.end }),
          text: `{ content: ${contentLiteral(undefined)} }`,
        });

        return;
      }

      if (argument?.type !== 'ObjectExpression') {
        refuse(call, 'the argument is not an object literal');
      }

      const named = (name: string): ObjectPropertyKind | undefined => {
        return argument.properties.find((entry) => {
          return SourceSyntax.keyOf(entry) === name;
        });
      };

      if (named('content')) {
        return;
      }

      const folderProperty = named('folder');

      if (isApplication && folderProperty) {
        refuse(call, 'ArtifactGroup.application() takes no folder');
      }

      const folderLiteral = SourceSyntax.stringOf({
        node: SourceSyntax.assignmentOf({ object: argument, name: 'folder' }),
      });

      if (!isApplication && folderLiteral === undefined) {
        refuse(call, 'folder is not a string literal');
      }

      const ignored = SourceSyntax.assignmentOf({ object: argument, name: 'ignore' });
      const elements = ignored?.type === 'ArrayExpression' ? ignored.elements : undefined;
      const names = elements?.flatMap((element) => {
        const text = SourceSyntax.stringOf({ node: element });

        return text === undefined ? [] : [text];
      });
      const ignoreList = names?.length === elements?.length ? names : undefined;

      if (named('ignore') && ignoreList === undefined) {
        refuse(call, 'ignore is not an array of string literals');
      }

      const last = argument.properties[argument.properties.length - 1];
      edits.push({
        at: last ? last.end : argument.start + 1,
        text: `${last ? ', ' : ''}content: ${contentLiteral(folderLiteral, ignoreList)}`,
      });
    };

    new Visitor({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the parser names a visitor key after the node type
      CallExpression(call) {
        if (call.start >= handledUntil) {
          handle(call);
        }
      },
    }).visit(program);

    let rewritten = source;

    const orderedEdits = [...edits].sort((left, right) => {
      return right.at - left.at;
    });

    for (const edit of orderedEdits) {
      rewritten = rewritten.slice(0, edit.at) + edit.text + rewritten.slice(edit.at);
    }

    if (imports.length === 0) {
      return rewritten;
    }

    // Imports go after a byte order mark and a shebang line: both must stay first.
    const head = IgnisArtifactsPlugin.FILE_START.exec(rewritten)?.[0] ?? '';

    return `${head}${imports.join('\n')}\n${rewritten.slice(head.length)}`;
  }

  /** A text test for a file worth parsing for decorated classes: an IGNIS stereotype decorator call. */
  static readonly DECORATED =
    /@(?:configuration|component|controller|service|repository|datasource|model|injectable)\s*\(/;

  /** The classes of a source file that carry an IGNIS stereotype decorator (`@service()`, `@repository(...)`, `@injectable(...)`...). */
  static decoratedClasses(opts: { filePath: string; source: string }): string[] {
    const names = new Set([
      ...Object.keys(ArtifactStereotypes.BY_DECORATOR),
      ArtifactStereotypes.ROOT_DECORATOR,
    ]);
    const { program } = SourceSyntax.parse({ filePath: opts.filePath, text: opts.source });
    const found: string[] = [];

    new Visitor({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the parser names a visitor key after the node type
      ClassDeclaration(node) {
        const isDecorated = node.decorators.some((decorator) => {
          const expression =
            decorator.expression.type === 'CallExpression'
              ? decorator.expression.callee
              : decorator.expression;

          return expression.type === 'Identifier' && names.has(expression.name);
        });

        if (node.id && isDecorated) {
          found.push(node.id.name);
        }
      },
    }).visit(program);

    return found;
  }

  /** Opens each named class with `static { Object.defineProperty(this, 'name', ...) }`. Binding keys are built from `Class.name`, and a bundler renames classes - a minifier, or Bun's scope hoisting when a registered class shadows a same-name class it extends (`StockService` becomes `StockService2`). A string literal survives both, and a static block runs before the class's decorators. Only these classes are touched; the rest of the bundle is left alone. */
  static pinClassNames(opts: {
    filePath: string;
    source: string;
    classNames: ReadonlySet<string>;
  }): string {
    const { program } = SourceSyntax.parse({ filePath: opts.filePath, text: opts.source });
    const positions: Array<{ at: number; name: string }> = [];

    new Visitor({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the parser names a visitor key after the node type
      ClassDeclaration(node) {
        if (node.id && opts.classNames.has(node.id.name)) {
          positions.push({ at: node.body.start + 1, name: node.id.name });
        }
      },
    }).visit(program);

    let pinned = opts.source;

    const orderedPositions = positions.sort((left, right) => {
      return right.at - left.at;
    });

    for (const { at, name } of orderedPositions) {
      const block = ` static { Object.defineProperty(this, 'name', { value: ${JSON.stringify(name)} }); }`;
      pinned = pinned.slice(0, at) + block + pinned.slice(at);
    }

    return pinned;
  }

  /** The classes whose names a build must pin, by the file the build loads: the app's own (from the tree `entry` runs, see `runningArtifacts`) and those of every package that defines a group the app can borrow (from the tree the group file sits in). */
  static pinnedClasses(opts: {
    root: string;
    groupFiles?: ReadonlyArray<string>;
    entry?: string;
  }): Map<string, Set<string>> {
    const byFile = new Map<string, Set<string>>();

    const add = (artifacts: ReadonlyArray<{ filePath: string; className: string }>): void => {
      for (const { filePath, className } of artifacts) {
        byFile.set(filePath, (byFile.get(filePath) ?? new Set()).add(className));
      }
    };

    const own = ArtifactSources.scan({ packageSource: opts.root });
    add(opts.entry ? ArtifactSources.runningArtifacts({ artifacts: own, from: opts.entry }) : own);

    // Every class carrying an IGNIS decorator in the workspace sources: a class nothing scans (a library that defines no group) is still an injection target, and still renamed by a bundler when its name collides.
    const workspaceFiles = IgnisArtifactsPlugin.workspaceSourceFiles({ root: opts.root });

    for (const file of workspaceFiles) {
      if (!ArtifactStereotypes.SOURCE_EXTENSION.test(file)) {
        continue;
      }

      const source = readFileSync(file, 'utf8');

      if (!IgnisArtifactsPlugin.DECORATED.test(source)) {
        continue;
      }

      add(
        IgnisArtifactsPlugin.decoratedClasses({ filePath: file, source }).map((className) => {
          return {
            filePath: file,
            className,
          };
        }),
      );
    }

    for (const groupFile of opts.groupFiles ?? []) {
      const packageSource = ArtifactSources.packageSource({ from: dirname(groupFile) });

      if (packageSource === opts.root || !existsSync(packageSource)) {
        continue;
      }

      add(
        ArtifactSources.runningArtifacts({
          artifacts: ArtifactSources.scan({ packageSource }),
          from: groupFile,
        }),
      );
    }

    return byFile;
  }

  /** The source files that define groups: the application's own `src` and the `src` of each workspace dependency (a dependency whose real path is outside every `node_modules`), found by walking up the `node_modules` chain as Node resolution does. */
  static groupDefinitionFiles(opts: { root: string }): string[] {
    return IgnisArtifactsPlugin.workspaceSourceFiles(opts).filter((file) => {
      return IgnisArtifactsPlugin.DEFINE_CALL.test(readFileSync(file, 'utf8'));
    });
  }

  /** The `src` folder of the workspace dependency `name`, found by walking up the `node_modules` chain from `start`; undefined when the nearest copy is not a workspace link with a `src`. */
  private static findLinkedWorkspaceSource(opts: {
    start: string;
    name: string;
  }): string | undefined {
    let directory = opts.start;

    while (true) {
      const linked = join(directory, 'node_modules', opts.name);

      if (existsSync(linked)) {
        const real = realpathSync(linked);

        if (!real.split(sep).includes('node_modules') && existsSync(join(real, 'src'))) {
          return join(real, 'src');
        }

        return undefined;
      }

      const parent = dirname(directory);

      if (parent === directory) {
        return undefined;
      }

      directory = parent;
    }
  }

  /** The source files of the application and of each workspace dependency (a dependency whose real path is outside every `node_modules`), found by walking up the `node_modules` chain as Node resolution does - plus the compiled trees beside each `src`, for a package that runs from `dist`. Tests excluded. */
  static workspaceSourceFiles(opts: { root: string }): string[] {
    const root = resolve(opts.root);
    const packageDirectory = dirname(root);
    const manifestPath = join(packageDirectory, 'package.json');
    const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
    const names = Object.keys({
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.peerDependencies,
    });

    const sources = new Set<string>([root]);

    for (const name of names) {
      const linkedSource = IgnisArtifactsPlugin.findLinkedWorkspaceSource({
        start: packageDirectory,
        name,
      });

      if (linkedSource !== undefined) {
        sources.add(linkedSource);
      }
    }

    // A package that runs from its compiled tree (`main` in dist) defines its groups there too.
    const trees: Array<{ directory: string; pattern: string }> = [];

    for (const source of sources) {
      if (!existsSync(source)) {
        continue;
      }

      trees.push({ directory: source, pattern: ArtifactStereotypes.SOURCE_GLOB });

      const siblingEntries = readdirSync(dirname(source), { withFileTypes: true });

      for (const entry of siblingEntries) {
        if (
          entry.isDirectory() &&
          !['src', 'node_modules'].includes(entry.name) &&
          !entry.name.startsWith('.')
        ) {
          trees.push({ directory: join(dirname(source), entry.name), pattern: '**/*.js' });
        }
      }
    }

    const files: string[] = [];

    for (const { directory, pattern } of trees) {
      const globbedPaths = globSync(pattern, { cwd: directory });

      for (const relativePath of globbedPaths) {
        if (!relativePath.includes('__tests__')) {
          files.push(join(directory, relativePath));
        }
      }
    }

    return files;
  }

  /** For `Bun.build({ plugins: [IgnisArtifactsPlugin.create()] })`; `isRuntime` is set by `registerRuntime`, which serves a virtual module instead. `entry` (default: the build's first entrypoint, or `Bun.main` at run time) decides which tree the classes are imported from. */
  static create(
    opts: { root?: string; entry?: string; isRuntime?: boolean; lazyIndex?: boolean } = {},
  ): BunPlugin {
    const isRuntime = opts.isRuntime ?? false;

    return {
      name: IgnisArtifactsPlugin.NAME,
      setup(build) {
        const [entrypoint] = isRuntime ? [] : build.config.entrypoints;
        const entry = opts.entry ?? (entrypoint ? resolve(entrypoint) : ArtifactSources.entry());
        const root =
          opts.root ??
          ArtifactSources.packageSource({ from: entry ? dirname(entry) : process.cwd() });

        const contents = (): string => {
          return IgnisArtifactsPlugin.render({ root, entry });
        };

        if (isRuntime) {
          build.module(IgnisArtifactsPlugin.VIRTUAL, () => {
            return {
              contents: contents(),
              loader: 'ts',
            };
          });

          return;
        }

        const virtualPath = join(resolve(root), '__ignis_artifacts__.ts');
        build.onResolve({ filter: /^ignis:artifacts$/ }, () => {
          return { path: virtualPath };
        });
        build.onLoad({ filter: /__ignis_artifacts__\.ts$/ }, () => {
          return {
            contents: contents(),
            loader: 'ts',
          };
        });
        const groupFiles = IgnisArtifactsPlugin.groupDefinitionFiles({ root });
        const groupFileSet = new Set(groupFiles);
        const pinned = IgnisArtifactsPlugin.pinnedClasses({ root, groupFiles, entry });
        const loaded = [...new Set([...groupFiles, ...pinned.keys()])];

        if (loaded.length > 0) {
          const escaped = loaded.map((file) => {
            return file.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
          });
          build.onLoad({ filter: new RegExp(`^(?:${escaped.join('|')})$`) }, (args) => {
            const source = readFileSync(args.path, 'utf8');
            const grouped = groupFileSet.has(args.path)
              ? IgnisArtifactsPlugin.rewriteGroups({ filePath: args.path, source })
              : source;
            const classNames = pinned.get(args.path);

            return {
              contents: classNames
                ? IgnisArtifactsPlugin.pinClassNames({
                    filePath: args.path,
                    source: grouped,
                    classNames,
                  })
                : grouped,
              loader: args.path.endsWith('.tsx') ? 'tsx' : args.path.endsWith('.ts') ? 'ts' : 'js',
            };
          });
        }

        // Lazy (a dynamic import on the first resolve) for a server: a library importing this module must not evaluate the app's classes inside its own half-loaded graph. Eager for a browser bundle: a lazily evaluated graph is not tree-shaken, which doubled a measured frontend bundle.
        const isLazy = opts.lazyIndex ?? build.config.target !== 'browser';
        const autoModule = isLazy
          ? `import { AutoArtifactGroup } from './auto-group';\nexport default new AutoArtifactGroup({ resolve: async () => (await import('${IgnisArtifactsPlugin.VIRTUAL}')).${IgnisArtifactsPlugin.EXPORT_NAME} });\n`
          : `import { ${IgnisArtifactsPlugin.EXPORT_NAME} } from '${IgnisArtifactsPlugin.VIRTUAL}';\nimport { AutoArtifactGroup } from './auto-group';\nexport default new AutoArtifactGroup({ content: ${IgnisArtifactsPlugin.EXPORT_NAME} });\n`;
        build.onLoad({ filter: IgnisArtifactsPlugin.AUTO_MODULE }, () => {
          return {
            contents: autoModule,
            loader: 'ts',
          };
        });
      },
    };
  }

  /** Registers the run-time plugin once per process; a second call is a no-op. */
  static async registerRuntime(opts: { root?: string } = {}): Promise<void> {
    if (Reflect.get(globalThis, IgnisArtifactsPlugin.RUNTIME_KEY) === true) {
      return;
    }

    await Bun.plugin(IgnisArtifactsPlugin.create({ ...opts, isRuntime: true }));
    Reflect.set(globalThis, IgnisArtifactsPlugin.RUNTIME_KEY, true);
  }
}
