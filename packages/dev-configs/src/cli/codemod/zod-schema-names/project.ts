import { dirname, join, resolve } from 'node:path';
import type TypeScript from 'typescript';
import { CliOutput } from '../../../common/cli-output';

/** One tsconfig of the project, with the language service over the files it compiles. */
export interface IZodNamesService {
  options: TypeScript.CompilerOptions;
  files: ReadonlySet<string>;
  service: TypeScript.LanguageService;
}

/**
 * Every source file of a project, each in the language service of the tsconfig that compiles it: the nearest
 * `tsconfig.json`, or the one it references when it lists no file of its own. A file no tsconfig includes (a test the
 * build excludes) is read with the nearest one, so its references are renamed too. `write` changes what the services
 * read, not the disk.
 */
export class ZodNamesProject {
  /** "No inputs were found" and "the files list is empty": a solution-style tsconfig answers one. */
  private static readonly EMPTY_CONFIG_CODES = new Set([18002, 18003]);

  private readonly overlay = new Map<string, string>();
  private readonly versions = new Map<string, number>();
  private readonly owners = new Map<string, IZodNamesService>();

  readonly services: IZodNamesService[] = [];

  constructor(
    private readonly typescript: typeof TypeScript,
    files: ReadonlyArray<string>,
  ) {
    const ts = typescript;
    const configs = new Map<string, TypeScript.ParsedCommandLine>();
    const groups = new Map<string, { parsed?: TypeScript.ParsedCommandLine; files: string[] }>();

    const parse = (path: string): TypeScript.ParsedCommandLine => {
      const known = configs.get(path);

      if (known) {
        return known;
      }

      const read = ts.readConfigFile(path, (file) => {
        return ts.sys.readFile(file);
      });
      const parsed = ts.parseJsonConfigFileContent(
        read.config ?? {},
        ts.sys,
        dirname(path),
        undefined,
        path,
      );
      const broken = [read.error, ...parsed.errors].filter((error) => {
        return error !== undefined && !ZodNamesProject.EMPTY_CONFIG_CODES.has(error.code);
      });

      for (const error of broken) {
        const message = ts.flattenDiagnosticMessageText(error?.messageText, ' ');
        CliOutput.warn(`devz codemod zod-schema-names: ${path}: ${message}`);
      }

      configs.set(path, parsed);

      return parsed;
    };

    for (const file of files) {
      let config = ts.findConfigFile(dirname(file), (path) => {
        return ts.sys.fileExists(path);
      });
      const nearest = config === undefined ? undefined : parse(config);

      if (nearest && nearest.fileNames.length === 0 && nearest.projectReferences?.length) {
        const referenced = nearest.projectReferences.map(({ path }) => {
          return ts.sys.directoryExists(path) ? join(path, 'tsconfig.json') : path;
        });
        config =
          referenced.find((path) => {
            return parse(path).fileNames.some((name) => {
              return resolve(name) === file;
            });
          }) ?? referenced[0];
      }

      const key = config ?? '';
      const group = groups.get(key) ?? {
        parsed: config === undefined ? undefined : parse(config),
        files: [],
      };
      group.files.push(file);
      groups.set(key, group);
    }

    const registry = ts.createDocumentRegistry();

    for (const [config, group] of groups) {
      const options: TypeScript.CompilerOptions = {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        experimentalDecorators: true,
        ...group.parsed?.options,
        noEmit: true,
        incremental: false,
        composite: false,
        allowJs: false,
      };
      const directory = config === '' ? dirname(group.files[0] ?? '.') : dirname(config);
      const service = ts.createLanguageService(
        {
          getScriptFileNames: () => {
            return group.files;
          },
          getScriptVersion: (file) => {
            return String(this.versions.get(file) ?? 0);
          },
          getScriptSnapshot: (file) => {
            const text = this.read(file);

            return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
          },
          getCompilationSettings: () => {
            return options;
          },
          getCurrentDirectory: () => {
            return directory;
          },
          getDefaultLibFileName: (settings) => {
            return ts.getDefaultLibFilePath(settings);
          },
          fileExists: (file) => {
            return ts.sys.fileExists(file);
          },
          readFile: (file) => {
            return this.read(file);
          },
          readDirectory: ts.sys.readDirectory,
          directoryExists: (path) => {
            return ts.sys.directoryExists(path);
          },
          getDirectories: (path) => {
            return ts.sys.getDirectories(path);
          },
          realpath: ts.sys.realpath,
        },
        registry,
      );
      const entry = { options, files: new Set(group.files), service };
      this.services.push(entry);

      for (const file of group.files) {
        this.owners.set(file, entry);
      }
    }
  }

  /** The text the services read for `file`: what `write` gave it, or the disk's, without a byte order mark. */
  read(file: string): string | undefined {
    return this.overlay.get(file) ?? this.typescript.sys.readFile(file);
  }

  /** Replaces what the services read for `file`; `undefined` gives them the disk's text again. */
  write(opts: { file: string; text: string | undefined }): void {
    const { file, text } = opts;

    if (text === this.overlay.get(file)) {
      return;
    }

    if (text === undefined) {
      this.overlay.delete(file);
    } else {
      this.overlay.set(file, text);
    }

    this.versions.set(file, (this.versions.get(file) ?? 0) + 1);
  }

  /** The service of the tsconfig that owns `file`. */
  ownerOf(file: string): IZodNamesService | undefined {
    return this.owners.get(file);
  }

  /** The services whose program holds `file`, its own or one that imports it. */
  holding(file: string): Array<{ entry: IZodNamesService; source: TypeScript.SourceFile }> {
    return this.services.flatMap((entry) => {
      const source = entry.service.getProgram()?.getSourceFile(file);

      return source ? [{ entry, source }] : [];
    });
  }
}
