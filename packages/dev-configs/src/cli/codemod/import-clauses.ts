import type ts from 'typescript';

/** What a codemod reads off an import clause or an export declaration across the TypeScript versions it supports. */
export class ImportClauses {
  /** Whether the clause is `import type ...` (or the declaration `export type ...`); an absent clause (a bare `import 'x'`) is not. */
  static isTypeOnly(clause: ts.ImportClause | ts.ExportDeclaration | undefined): boolean {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- TypeScript 6 deprecates it for `phaseModifier`, which TypeScript 5 (a supported peer) does not have
    return clause?.isTypeOnly === true;
  }
}
