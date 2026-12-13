import type TypeScript from 'typescript';

/** One name the lint rule reports. */
export interface IZodNameFinding {
  file: string;
  /** Where the declaration's name starts. */
  position: number;
  oldName: string;
  /** Whether the name belongs to a type alias, not to a const. */
  isType: boolean;
  newName: string;
  /** A type's: the name of the schema it infers from. */
  schema?: string;
  /** A type's: the name it takes when `newName` is held by something else, `XType` for `TX`. */
  fallbackName?: string;
}

/** A symbol to rename: a const, a type, or both when they share one name. */
export interface IZodRenameUnit {
  file: string;
  line: number;
  oldName: string;
  /** The const's name after the run; `oldName` when it stays. */
  valueName: string;
  /** The type's name after the run; `oldName` when it stays. */
  typeName: string;
  /** One name holds both a value and a type, so a use takes the name of its side. */
  isShared: boolean;
  /** The module exports the symbol under `oldName`, so the rename changes what importers see. */
  isExposed: boolean;
  /** The symbol holds no value, so it is no key of its module at run time. */
  isTypeOnly: boolean;
  /** The schema the renamed type infers from. */
  typeSchema?: string;
  /** The type name still to try when `typeName` is held by something else. */
  typeFallback?: string;
  /** Where the symbol's declarations name it, as `file:position`. */
  declarations: Set<string>;
}

/** A place a rename touches. */
export interface IZodNameLocation {
  file: string;
  start: number;
  length: number;
  prefix: string;
  suffix: string;
  /** One of `ZodNameRoles`. */
  role: string;
  /** Whether the place is inside a string, which a rename never changes. */
  isString: boolean;
  /** Whether the name here is looked up in the scope around it. */
  isScoped: boolean;
  /** An import or export specifier that names another name (`a as b`). */
  isAliased: boolean;
  isTypeOnlyClause: boolean;
  isTypeOnlySpecifier: boolean;
  /** An `export { name }` without a module. */
  isLocalExport: boolean;
  line: number;
}

/** A unit with every place it is used. */
export interface IZodPlannedUnit extends IZodRenameUnit {
  locations: IZodNameLocation[];
}

export interface IZodListedName {
  file: string;
  line: number;
  name: string;
  reason: string;
}

export type TTypeScript = typeof TypeScript;
