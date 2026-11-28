import type TypeScript from 'typescript';
import type { ZodNamesProject } from './project';
import type { IZodPlannedUnit, TTypeScript } from './types';

export interface IZodNewError {
  file: string;
  line: number;
  code: number;
  message: string;
}

/** The type errors a rewrite adds, over every file of the programs that hold a rewritten one. */
export class ZodNameVerifier {
  private baseline = new Map<string, Map<number, number>>();
  private services: ZodNamesProject['services'] = [];

  constructor(
    private readonly opts: {
      typescript: TTypeScript;
      project: ZodNamesProject;
      files: ReadonlySet<string>;
    },
  ) {}

  /** Records what is already wrong, before anything is rewritten. */
  record(opts: { files: ReadonlyArray<string> }): void {
    const { project } = this.opts;
    this.services = [
      ...new Set(opts.files.flatMap((file) => project.holding(file).map(({ entry }) => entry))),
    ];
    this.baseline = new Map(
      this.diagnostics().map(({ file, errors }) => [file, this.count(errors)]),
    );
  }

  /** The errors the files have now that they did not have when recorded. */
  added(): IZodNewError[] {
    return this.diagnostics().flatMap(({ file, errors }) => {
      const before = this.baseline.get(file);

      return [...this.count(errors)].flatMap(([code, total]) => {
        if (total <= (before?.get(code) ?? 0)) {
          return [];
        }

        return errors
          .filter((error) => error.code === code)
          .map((error) => ({
            file,
            line: (error.file?.getLineAndCharacterOfPosition(error.start ?? 0).line ?? 0) + 1,
            code,
            message: this.opts.typescript.flattenDiagnosticMessageText(error.messageText, ' '),
          }));
      });
    });
  }

  /** The units the errors point at: those named in a message of an erroring file, else those of the file, else those named, else all. */
  static blame(opts: {
    errors: ReadonlyArray<IZodNewError>;
    units: ReadonlyArray<IZodPlannedUnit>;
  }): Map<IZodPlannedUnit, IZodNewError> {
    const { errors, units } = opts;
    const blamed = new Map<IZodPlannedUnit, IZodNewError>();

    for (const error of errors) {
      const isNamed = (unit: IZodPlannedUnit) =>
        [unit.oldName, unit.valueName, unit.typeName].some(
          (name) => error.message.includes(`'${name}'`) || error.message.includes(` ${name}'`),
        );
      const here = units.filter((unit) => unit.locations.some(({ file }) => file === error.file));
      const candidates = [here.filter(isNamed), here, units.filter(isNamed), [...units]];

      for (const unit of candidates.find((found) => found.length > 0) ?? []) {
        blamed.set(unit, error);
      }
    }

    return blamed;
  }

  private diagnostics(): Array<{ file: string; errors: TypeScript.Diagnostic[] }> {
    return this.services.flatMap((entry) =>
      [...entry.files]
        .filter((file) => this.opts.files.has(file))
        .map((file) => ({
          file,
          errors: [
            ...entry.service.getSyntacticDiagnostics(file),
            ...entry.service.getSemanticDiagnostics(file),
          ],
        })),
    );
  }

  private count(errors: ReadonlyArray<TypeScript.Diagnostic>): Map<number, number> {
    const found = new Map<number, number>();

    for (const { code } of errors) {
      found.set(code, (found.get(code) ?? 0) + 1);
    }

    return found;
  }
}
