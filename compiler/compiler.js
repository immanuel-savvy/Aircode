import path from "node:path";
import Config from "./objects/code.js";
import Sequential from "./objects/sequential.js";
import { hash } from "./objects/parser/utils.js";
import { compile_airc, extract_type_declarations } from "./airc.js";

class Compiler extends Sequential {
  constructor(account) {
    super(account);

    this.account = account;
    this.config = new Config(this.account);
    this.hash = hash;
  }

  to_sequence = async(codes, path) => {
    let sequence;

    if (path.endsWith(".seq")) {
      sequence = await this.parse_sequence(codes, path);
    } else if (path.endsWith(".airc")) {
      const declarations = await this.load_airc_declarations(codes, path);
      const lowered = compile_airc(codes, path, {
        metadata: true,
        declarations,
      });
      sequence = await this.air_parser(lowered.source, path);
      this.attach_airc_types(
        sequence,
        lowered.functions,
        lowered.topLevelVariables,
        lowered.interfaces,
        lowered.declaredClasses,
        path,
      );
    } else {
      sequence = await this.air_parser(codes, path);
    }

    return sequence;
  };

  to_module = async (codes, path) => {
    if (path.endsWith(".airc")) {
      const declarations = await this.load_airc_declarations(codes, path);
      const lowered = compile_airc(codes, path, {
        metadata: true,
        declarations,
      });
      const module = await this.air_parser(lowered.source, path, {
        module: true,
      });
      this.attach_airc_types(
        module,
        lowered.functions,
        lowered.topLevelVariables,
        lowered.interfaces,
        lowered.declaredClasses,
        path,
      );
      return module;
    }
    return await this.air_parser(codes, path, { module: true });
  };

  load_airc_declarations = async (source, sourcePath) => {
    const root = extract_type_declarations(source, sourcePath);
    const declarationsByPath = new Map();
    const selectDeclarations = (declaration, names) => {
      const allNames = new Set([
        ...declaration.interfaces.map((item) => item.name),
        ...declaration.declaredFunctions.map((item) => item.name),
        ...declaration.declaredClasses.map((item) => item.name),
      ]);
      const selected = new Set(names);
      let changed = true;
      while (changed) {
        changed = false;
        const selectedSource = [
          ...declaration.interfaces
            .filter((item) => selected.has(item.name))
            .flatMap((item) => item.members.map((member) => member.source)),
          ...declaration.declaredFunctions
            .filter((item) => selected.has(item.name))
            .map((item) => `${item.rawParameters} ${item.rawReturnType}`),
          ...declaration.declaredClasses
            .filter((item) => selected.has(item.name))
            .map((item) => item.base || ""),
        ].join(" ");
        for (const identifier of selectedSource.match(/[A-Za-z_]\w*/g) || []) {
          if (allNames.has(identifier) && !selected.has(identifier)) {
            selected.add(identifier);
            changed = true;
          }
        }
      }
      return {
        ...declaration,
        interfaces: declaration.interfaces.filter((item) =>
          selected.has(item.name),
        ),
        declaredFunctions: declaration.declaredFunctions.filter((item) =>
          selected.has(item.name),
        ),
        declaredClasses: declaration.declaredClasses.filter((item) =>
          selected.has(item.name),
        ),
        classNames: (declaration.classNames || []).filter((name) =>
          selected.has(name),
        ),
      };
    };
    const visit = async (declaration, stack) => {
      for (const typeImport of declaration.typeImports) {
        const importPath = typeImport.path.startsWith("@/")
          ? path.posix.normalize(typeImport.path.slice(2))
          : path.posix.normalize(
              path.posix.join(path.posix.dirname(declaration.path), typeImport.path),
            );
        if (
          !importPath.endsWith(".d.airc") ||
          importPath === ".." ||
          importPath.startsWith("../") ||
          path.posix.isAbsolute(importPath)
        ) {
          throw new SyntaxError(
            `${declaration.path}:${typeImport.line}: Type-only imports must resolve to a safe .d.airc path`,
          );
        }
        if (stack.includes(importPath)) {
          throw new SyntaxError(
            `${declaration.path}:${typeImport.line}: Circular type-only import detected at "${importPath}"`,
          );
        }
        const importedSource =
          this.account?.module_sources?.[importPath] ??
          (typeof this.account?.source_loader === "function"
            ? await this.account.source_loader(importPath)
            : null);
        if (typeof importedSource !== "string") {
          throw new SyntaxError(
            `${declaration.path}:${typeImport.line}: Declaration file "${importPath}" is not available in this release`,
          );
        }
        const imported = {
          ...extract_type_declarations(importedSource, importPath, true),
          path: importPath,
        };
        const availableNames = new Set([
          ...imported.interfaces.map((item) => item.name),
          ...imported.declaredFunctions.map((item) => item.name),
          ...imported.declaredClasses.map((item) => item.name),
        ]);
        for (const name of typeImport.names) {
          if (!availableNames.has(name)) {
            throw new SyntaxError(
              `${declaration.path}:${typeImport.line}: "${name}" is not declared by "${importPath}"`,
            );
          }
        }
        const selected = selectDeclarations(imported, typeImport.names);
        const previous = declarationsByPath.get(importPath);
        const merge = (current = [], additions = []) => {
          const names = new Set(current.map((item) => item.name));
          const result = [...current];
          for (const item of additions) {
            if (!names.has(item.name)) {
              names.add(item.name);
              result.push(item);
            }
          }
          return result;
        };
        const merged = {
          ...selected,
          interfaces: merge(previous?.interfaces, selected.interfaces),
          declaredFunctions: merge(
            previous?.declaredFunctions,
            selected.declaredFunctions,
          ),
          declaredClasses: merge(
            previous?.declaredClasses,
            selected.declaredClasses,
          ),
          classNames: [
            ...new Set([
              ...(previous?.classNames || []),
              ...(selected.classNames || []),
            ]),
          ],
        };
        const added =
          merged.interfaces.length !== (previous?.interfaces.length || 0) ||
          merged.declaredFunctions.length !==
            (previous?.declaredFunctions.length || 0) ||
          merged.declaredClasses.length !==
            (previous?.declaredClasses.length || 0) ||
          merged.classNames.length !== (previous?.classNames.length || 0);
        declarationsByPath.set(importPath, merged);
        if (added) await visit(merged, [...stack, importPath]);
      }
    };
    await visit({ ...root, path: sourcePath }, [sourcePath]);
    return [...declarationsByPath.values()];
  };

  attach_airc_types = (
    parsed,
    declarations,
    topLevelVariables,
    interfaces,
    declaredClasses,
    path,
  ) => {
    const module = parsed?.find((statement) => statement.type === "module");
    const body = module?.body || parsed;
    if (!Array.isArray(body)) return;
    const class_configs = new Map(
      body
        .filter((statement) => statement.type === "class")
        .map((statement) => [statement.name, statement]),
    );
    const to_runtime_type = (type, resolving = new Set()) => {
      const members = [];
      let depth = 0;
      let start = 0;
      for (let index = 0; index < type.length; index += 1) {
        if (type[index] === "<") depth += 1;
        else if (type[index] === ">") depth -= 1;
        else if (type[index] === "|" && depth === 0) {
          members.push(type.slice(start, index).trim());
          start = index + 1;
        }
      }
      members.push(type.slice(start).trim());
      if (members.length > 1) {
        return {
          kind: "union",
          types: members.map((member) => to_runtime_type(member, resolving)),
        };
      }
      const array = /^(?:array|Array)\s*<([\s\S]+)>$/.exec(type);
      if (array) {
        return {
          kind: "array",
          elementType: to_runtime_type(array[1].trim(), resolving),
        };
      }
      const contract = interfaces?.[type];
      if (contract) {
        if (resolving.has(type)) return { kind: "interface", name: type };
        const nextResolving = new Set(resolving);
        nextResolving.add(type);
        return {
          kind: "interface",
          name: type,
          properties: Object.fromEntries(
            Object.entries(contract.properties).map(([name, memberType]) => [
              name,
              to_runtime_type(memberType, nextResolving),
            ]),
          ),
          methods: Object.fromEntries(
            Object.entries(contract.methods).map(([name, method]) => [
              name,
              {
                parameters: method.parameters.map((parameter) =>
                  to_runtime_type(parameter.type, nextResolving),
                ),
                returnType: to_runtime_type(method.returnType, nextResolving),
                ...(method.is_static ? { is_static: true } : {}),
                ...(method.is_internal ? { is_internal: true } : {}),
              },
            ]),
          ),
        };
      }
      const class_config = class_configs.get(type);
      if (class_config) {
        return {
          kind: "class",
          name: type,
          address: class_config.address,
        };
      }
      const declared_class = declaredClasses?.find(
        (declaration) => declaration.name === type,
      );
      if (declared_class) {
        return {
          kind: "class",
          name: type,
          baseNames: declared_class.base ? [declared_class.base] : [],
        };
      }
      return type;
    };
    for (const statement of body) {
      if (
        statement.type === "assignment" &&
        Object.hasOwn(topLevelVariables, statement.identifier)
      ) {
        statement.airc_type = to_runtime_type(
          topLevelVariables[statement.identifier],
        );
        statement.airc_interfaces = Object.fromEntries(
          Object.keys(interfaces || {}).map((name) => [
            name,
            to_runtime_type(name),
          ]),
        );
      }
    }

    const function_configs = (config) => {
      if (config.type === "function") return [config];
      if (config.type !== "class") return [];
      return [
        ...Object.values(config.methods || {}),
        ...Object.values(config.class_?.methods || {}),
      ];
    };

    const used = new Set();
    for (const declaration of declarations) {
      const owner = declaration.ownerClass
        ?         body.find(
            (statement) =>
              statement.type === "class" &&
              statement.name === declaration.ownerClass,
          )
        : null;
      const candidates = owner
        ? function_configs(owner).filter(
            (config) => config.name === declaration.name,
          )
        : body.filter(
            (config) =>
              config.type === "function" &&
              config.name === declaration.name,
          );
      const config = candidates.find((candidate) => !used.has(candidate));
      if (!config) {
        throw new Error(
          `Could not attach .airc runtime types for "${declaration.name}" in ${path}`,
        );
      }
      used.add(config);
      config.airc_types = {
        parameters: Object.fromEntries(
          Object.entries(declaration.parameters).map(([name, type]) => [
            name,
            to_runtime_type(type),
          ]),
        ),
        returnType: to_runtime_type(declaration.returnType),
        interfaces: Object.fromEntries(
          Object.keys(interfaces || {}).map((name) => [
            name,
            to_runtime_type(name),
          ]),
        ),
      };

      const annotate = (node) => {
        if (!node || typeof node !== "object") return;
        if (node.type === "return") {
          node.airc_type = to_runtime_type(declaration.returnType);
        }
        if (
          node.type === "assignment" &&
          Object.hasOwn(declaration.variables, node.identifier)
        ) {
          node.airc_type = to_runtime_type(
            declaration.variables[node.identifier],
          );
        }
        if (node.airc_type) {
          node.airc_interfaces = config.airc_types.interfaces;
        }
        if (node.type === "function" || node.type === "class") return;
        for (const child of Object.values(node)) {
          if (Array.isArray(child)) child.forEach(annotate);
          else annotate(child);
        }
      };
      config.body.forEach(annotate);
    }
  };

  compile = async ({ codes, path }) => {
    let sequence = await this.to_sequence(codes, path);

    // await this.account.manager.repository.write_file(`${this.account.path}/${path}`, codes)
    await this.account.load({
      sequence: sequence[0],
      physical_address: `${path}`,
    });
    return await this.account.run({physical_address: path})
  };
}

export default Compiler;
