import type TypeScript from 'typescript';
import type { TTypeScript } from './types';

/** How a place uses a name: as a value, as a type, or both (an import or export specifier). */
export class ZodNameRoles {
  static readonly VALUE = 'value';
  static readonly TYPE = 'type';
  static readonly IMPORT = 'import';
  static readonly EXPORT = 'export';
}

/** Reads of the syntax tree the codemod shares. */
export class ZodNameSyntax {
  /** The deepest node that starts at `position`. */
  static nodeAt(opts: {
    typescript: TTypeScript;
    source: TypeScript.SourceFile;
    position: number;
  }): TypeScript.Node {
    const { typescript: ts, source, position } = opts;
    let found: TypeScript.Node = source;

    const visit = (node: TypeScript.Node): void => {
      if (position < node.getFullStart() || position >= node.getEnd()) {
        return;
      }

      if (node.getStart(source) === position) {
        found = node;
      }

      const children = node.getChildren(source);

      for (const child of children) {
        visit(child);
      }
    };

    ts.forEachChild(source, visit);

    return found;
  }

  static roleOf(opts: { typescript: TTypeScript; node: TypeScript.Node }): string {
    const { typescript: ts, node } = opts;
    const { parent } = node;

    if (ts.isImportSpecifier(parent)) {
      return ZodNameRoles.IMPORT;
    }

    if (ts.isExportSpecifier(parent)) {
      return ZodNameRoles.EXPORT;
    }

    if (ts.isTypeAliasDeclaration(parent) && parent.name === node) {
      return ZodNameRoles.TYPE;
    }

    let outer: TypeScript.Node = node;

    while (ts.isQualifiedName(outer.parent) && outer.parent.right === outer) {
      outer = outer.parent;
    }

    return ts.isTypeReferenceNode(outer.parent) || ts.isExpressionWithTypeArguments(outer.parent)
      ? ZodNameRoles.TYPE
      : ZodNameRoles.VALUE;
  }

  /** Whether a name at `node` is looked up in the scope around it, so another one there would take its place. */
  static isScoped(opts: { typescript: TTypeScript; node: TypeScript.Node }): boolean {
    const { typescript: ts, node } = opts;
    const { parent } = node;

    if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
      return false;
    }

    if (ts.isQualifiedName(parent) && parent.right === node) {
      return false;
    }

    if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
      return parent.propertyName !== node;
    }

    return !(ts.isBindingElement(parent) && parent.propertyName === node);
  }

  /** What `z.infer<typeof X>` and its kin read: the side (`infer`, `input`, `output`) and the schema's name. */
  static inferenceOf(opts: {
    typescript: TTypeScript;
    node: TypeScript.Node;
  }): { side: string; schema: string } | undefined {
    const { typescript: ts, node } = opts;

    if (!ts.isTypeAliasDeclaration(node) || !ts.isTypeReferenceNode(node.type)) {
      return undefined;
    }

    const { typeName, typeArguments } = node.type;
    const query = typeArguments?.[0];

    if (!ts.isQualifiedName(typeName) || !query || !ts.isTypeQueryNode(query)) {
      return undefined;
    }

    const target = query.exprName;

    return {
      side: typeName.right.text,
      schema: ts.isIdentifier(target) ? target.text : target.right.text,
    };
  }

  /** `path:line` of a place, for a message. */
  static placeOf(opts: { source: TypeScript.SourceFile; position: number; shown: string }): string {
    const { line } = opts.source.getLineAndCharacterOfPosition(opts.position);

    return `${opts.shown}:${line + 1}`;
  }
}
