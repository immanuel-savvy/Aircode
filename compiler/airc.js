const PRIMITIVE_TYPES = new Set([
  "number",
  "string",
  "boolean",
  "void",
  "array",
  "twain",
  "any",
]);

const BUILTIN_TYPES = new Set([
  "number",
  "string",
  "boolean",
  "void",
  "array",
  "twain",
  "any",
  "Array",
  "String",
  "Number",
  "Boolean",
  "Twain",
]);

const FUNCTION_PATTERN =
  /^(\s*(?:(?:static|internal)\s+)*fn\s+([A-Za-z_]\w*)\s*)\((.*)\)\s*:\s*([^:]+)\s*:(.*)$/;
const VARIABLE_PATTERN =
  /^(\s*)([A-Za-z_]\w*)\s*:\s*([^=]+?)\s*=\s*(.+)$/;
const DECLARATION_PATTERN =
  /^(\s*(?:(?:static|internal)\s+)*fn\s+([A-Za-z_]\w*)\s*)\((.*)\)\s*:\s*([^:]+)\s*:(.*)$/;
const TYPE_ONLY_IMPORT_PATTERN =
  /^\s*import\s+type\s+(.+?)\s+from\s+(["'])([^"']+)\2\s*(?:\/\/.*)?$/;

const fail = (message, line, column = 1, path = "source.airc") => {
  const error = new SyntaxError(`${path}:${line}:${column}: ${message}`);
  error.name = "AircTypeError";
  error.line = line;
  error.column = column;
  error.fileName = path;
  throw error;
};

const splitTopLevel = (source, separator = ",", trackGenerics = false) => {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote;
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = undefined;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
    } else if (
      "([{".includes(character) ||
      (trackGenerics && character === "<")
    ) {
      depth += 1;
    } else if (
      ")]}".includes(character) ||
      (trackGenerics && character === ">")
    ) {
      depth -= 1;
    } else if (character === separator && depth === 0) {
      parts.push(source.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(source.slice(start).trim());
  return parts.filter(Boolean);
};

const strip_line_comment = (line) => {
  let quote;
  let escaped = false;
  for (let index = 0; index < line.length - 1; index += 1) {
    const character = line[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = undefined;
    } else if (character === "'" || character === '"') {
      quote = character;
    } else if (character === "/" && line[index + 1] === "/") {
      return line.slice(0, index);
    }
  }
  return line;
};

const parse_type = (source, line, path, knownTypes) => {
  const text = source.trim();
  if (!text) fail("Expected a type annotation", line, 1, path);

  const union = splitTopLevel(text, "|", true);
  if (union.length > 1) {
    const members = union.map((member) =>
      parse_type(member, line, path, knownTypes),
    );
    return [...new Set(members.flatMap((member) => member.split(" | ")))].join(
      " | ",
    );
  }

  const arraySuffix = text.endsWith("[]");
  const genericArray = /^(?:Array|array)\s*<(.+)>$/.exec(text);
  if (arraySuffix || genericArray) {
    const itemType = parse_type(
      arraySuffix ? text.slice(0, -2) : genericArray[1],
      line,
      path,
      knownTypes,
    );
    return `array<${itemType}>`;
  }

  const normalized = text[0]?.toLowerCase() + text.slice(1);
  if (PRIMITIVE_TYPES.has(normalized)) return normalized;
  if (knownTypes.has(text)) return text;
  fail(`Unknown type "${text}"`, line, 1, path);
};

const type_members = (type) => splitTopLevel(type, "|", true);

const is_compatible = (actual, expected) => {
  if (!actual || !expected || actual === "unknown" || expected === "any") {
    return true;
  }
  const actualMembers = type_members(actual);
  const expectedMembers = type_members(expected);
  return actualMembers.every((actualMember) =>
    expectedMembers.some(
      (expectedMember) =>
        actualMember === expectedMember ||
        actualMember === "any" ||
        (expectedMember === "array" && actualMember.startsWith("array<")) ||
        (actualMember === "array" && expectedMember.startsWith("array<")) ||
        (expectedMember.startsWith("array<") &&
          actualMember.startsWith("array<") &&
          is_compatible(
            actualMember.slice(6, -1),
            expectedMember.slice(6, -1),
          )),
    ),
  );
};

const find_top_level_operator = (source, operators) => {
  let quote;
  let escaped = false;
  let depth = 0;
  for (let index = source.length - 1; index >= 0; index -= 1) {
    const character = source[index];
    if (quote) {
      if (!escaped && character === quote) quote = undefined;
      escaped = character === "\\" && !escaped;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      continue;
    }
    if (")]}".includes(character)) depth += 1;
    else if ("([{".includes(character)) depth -= 1;
    if (depth !== 0) continue;

    for (const operator of operators) {
      const start = index - operator.length + 1;
      if (start < 0 || source.slice(start, index + 1) !== operator) continue;
      if (
        (operator === "+" || operator === "-") &&
        (start === 0 || /[=<>!+*/%&|,(]/.test(source[start - 1]))
      ) {
        continue;
      }
      return { index: start, operator };
    }
  }
};

const infer_expression = (
  source,
  symbols,
  functions,
  line,
  path,
  typeEnv = {},
) => {
  let expression = source.trim();
  while (expression.startsWith("(") && expression.endsWith(")")) {
    expression = expression.slice(1, -1).trim();
  }

  if (/^(?:true|false)$/.test(expression)) return "boolean";
  if (/^(?:void|null)$/.test(expression)) return "void";
  if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(expression)) return "number";
  if (/^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')$/.test(expression)) {
    return "string";
  }
  if (/^\[[\s\S]*\]$/.test(expression)) {
    const items = splitTopLevel(expression.slice(1, -1)).map((item) =>
      infer_expression(item, symbols, functions, line, path, typeEnv),
    );
    const itemTypes = [...new Set(items.filter((type) => type !== "unknown"))];
    return itemTypes.length > 1
      ? "array<any>"
      : `array<${itemTypes[0] || "any"}>`;
  }
  if (/^\{[\s\S]*\}$/.test(expression)) return "twain";

  const unaryMinus = /^-\s*(.+)$/.exec(expression);
  if (unaryMinus) {
    const operand = infer_expression(
      unaryMinus[1],
      symbols,
      functions,
      line,
      path,
      typeEnv,
    );
    if (operand !== "unknown" && operand !== "number") {
      fail(`Unary "-" requires a number, received ${operand}`, line, 1, path);
    }
    return operand;
  }

  for (const operators of [
    ["||"],
    ["&&"],
    ["==", "!=", "<=", ">=", "<", ">"],
    ["+", "-"],
    ["**", "*", "/", "%", "#"],
  ]) {
    const binary = find_top_level_operator(expression, operators);
    if (!binary) continue;
    const left = infer_expression(
      expression.slice(0, binary.index),
      symbols,
      functions,
      line,
      path,
      typeEnv,
    );
    const right = infer_expression(
      expression.slice(binary.index + binary.operator.length),
      symbols,
      functions,
      line,
      path,
      typeEnv,
    );
    if (left !== "unknown" && right !== "unknown") {
      const compatible = is_compatible(left, right) || is_compatible(right, left);
      if (["||", "&&"].includes(binary.operator)) {
        if (left !== "boolean" || right !== "boolean") {
          fail(
            `Operator "${binary.operator}" requires boolean operands`,
            line,
            binary.index + 1,
            path,
          );
        }
      } else if (
        ["==", "!=", "<=", ">=", "<", ">"].includes(binary.operator) &&
        !compatible
      ) {
        fail(
          `Operator "${binary.operator}" cannot compare ${left} and ${right}`,
          line,
          binary.index + 1,
          path,
        );
      }
    }
    if (["||", "&&", "==", "!=", "<=", ">=", "<", ">"].includes(binary.operator)) {
      return "boolean";
    }
    if (binary.operator === "+" && left === "string" && right === "string") {
      return "string";
    }
    if (left === "unknown" || right === "unknown") return "unknown";
    if (left === "number" && right === "number") return "number";
    fail(
      `Operator "${binary.operator}" cannot be applied to ${left} and ${right}`,
      line,
      binary.index + 1,
      path,
    );
  }

  const call = /^([A-Za-z_]\w*)\s*\(([\s\S]*)\)$/.exec(expression);
  if (call) {
    const signature = functions.get(call[1]);
    if (!signature) return "unknown";
    const args = splitTopLevel(call[2]);
    if (signature.classType) return signature.classType;
    if (args.length !== signature.parameters.length) {
      fail(
        `Function "${call[1]}" expects ${signature.parameters.length} argument(s), received ${args.length}`,
        line,
        Math.max(1, source.indexOf(call[1]) + 1),
        path,
      );
    }
    args.forEach((argument, index) => {
      const actual = infer_expression(argument, symbols, functions, line, path, typeEnv);
      const parameter = signature.parameters[index];
      if (
        !is_compatible_with_types(
          actual,
          parameter.type,
          typeEnv.interfaces || new Map(),
          typeEnv.classShapes || new Map(),
        )
      ) {
        fail(
          `Argument "${parameter.name}" of "${call[1]}" expects ${parameter.type}, received ${actual}`,
          line,
          Math.max(1, source.indexOf(argument) + 1),
          path,
        );
      }
    });
    return signature.returnType;
  }

  if (/^[A-Za-z_]\w*$/.test(expression)) {
    return symbols.get(expression) || "unknown";
  }

  const method = /\.([A-Za-z_]\w*)\s*\(/.exec(expression);
  if (method) {
    const methodTypes = {
      abs: "number",
      ceil: "number",
      floor: "number",
      factorial: "number",
      inc: "number",
      dec: "number",
      len: "number",
      is_empty: "boolean",
      is_even: "boolean",
      is_odd: "boolean",
      upper: "string",
      lower: "string",
      reverse: "string",
      trim: "string",
      to_string: "string",
      split: "array<string>",
      keys: "array<string>",
      values: "array<any>",
      push: "number",
      get: "any",
      set: "void",
    };
    return methodTypes[method[1]] || "unknown";
  }

  return "unknown";
};

const parse_parameters = (raw, line, path, knownTypes) =>
  splitTopLevel(raw, ",", true).map((parameter) => {
    const match = /^([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(parameter);
    if (!match) {
      fail(
        `Parameters in .airc functions require a type annotation: "${parameter}"`,
        line,
        1,
        path,
      );
    }
    return {
      name: match[1],
      type: parse_type(match[2], line, path, knownTypes),
    };
  });

const extract_type_declarations = (source, path, declarationFile = false) => {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const runtimeLines = [...lines];
  const interfaces = [];
  const declaredFunctions = [];
  const declaredClasses = [];
  const typeImports = [];

  const declaredTypeNames = lines.flatMap((line) => {
    const match =
      /^\s*(?:interface|declare\s+class)\s+([A-Za-z_]\w*)/.exec(line);
    return match ? [match[1]] : [];
  });
  const sourceClassNames = lines.flatMap((line) => {
    const match = /^\s*class\s+([A-Za-z_]\w*)/.exec(line);
    return match ? [match[1]] : [];
  });
  const knownTypes = new Set([
    ...BUILTIN_TYPES,
    ...declaredTypeNames,
    ...sourceClassNames,
  ]);

  for (let index = 0; index < lines.length; index += 1) {
    const code = strip_line_comment(lines[index]).trim();
    const importMatch = TYPE_ONLY_IMPORT_PATTERN.exec(lines[index]);
    if (importMatch) {
      const imported = importMatch[1]
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      if (imported.some((item) => !/^[A-Za-z_]\w*$/.test(item))) {
        fail("Type-only imports accept comma-separated names", index + 1, 1, path);
      }
      typeImports.push({ names: imported, path: importMatch[3], line: index + 1 });
      runtimeLines[index] = "";
      continue;
    }

    const interfaceMatch = /^interface\s+([A-Za-z_]\w*)\s*:\s*$/.exec(code);
    if (interfaceMatch) {
      const members = [];
      const start = index;
      runtimeLines[index] = "";
      let closed = false;
      for (index += 1; index < lines.length; index += 1) {
        const member = strip_line_comment(lines[index]).trim();
        runtimeLines[index] = "";
        if (!member || member.startsWith("//")) continue;
        if (member === ";") {
          closed = true;
          break;
        }
        members.push({ source: member, line: index + 1 });
      }
      if (!closed) {
        fail(`Interface "${interfaceMatch[1]}" is missing its ";" terminator`, start + 1, 1, path);
      }
      interfaces.push({ name: interfaceMatch[1], members, line: start + 1 });
      continue;
    }

    const declareFunction = /^declare\s+fn\s+([A-Za-z_]\w*)\s*\((.*)\)\s*:\s*(.+?)\s*;?$/.exec(code);
    if (declareFunction) {
      declaredFunctions.push({
        name: declareFunction[1],
        rawParameters: declareFunction[2],
        rawReturnType: declareFunction[3].replace(/;$/, "").trim(),
        line: index + 1,
      });
      runtimeLines[index] = "";
      continue;
    }

    const declareClass = /^declare\s+class\s+([A-Za-z_]\w*)(?:\s+extends\s+([A-Za-z_]\w*))?\s*;?$/.exec(code);
    if (declareClass) {
      declaredClasses.push({
        name: declareClass[1],
        base: declareClass[2],
        line: index + 1,
      });
      runtimeLines[index] = "";
      continue;
    }

    if (declarationFile && code) {
      fail(
        "Declaration files may contain only interface, declare fn, declare class, and type-only import declarations",
        index + 1,
        1,
        path,
      );
    }
  }

  return {
    runtimeSource: runtimeLines.join("\n"),
    interfaces,
    declaredFunctions,
    declaredClasses,
    typeImports,
    classNames: sourceClassNames,
  };
};

const collect_signatures = (lines, path, declarations = []) => {
  const declaredTypes = new Map();
  const declaredFunctionNames = new Map();
  for (const declaration of declarations) {
    for (const item of [
      ...declaration.interfaces,
      ...declaration.declaredClasses,
    ]) {
      if (declaredTypes.has(item.name)) {
        fail(
          `Duplicate type declaration "${item.name}"`,
          item.line,
          1,
          declaration.path || path,
        );
      }
      declaredTypes.set(item.name, item);
    }
    for (const item of declaration.declaredFunctions) {
      if (declaredFunctionNames.has(item.name)) {
        fail(
          `Duplicate function declaration "${item.name}"`,
          item.line,
          1,
          declaration.path || path,
        );
      }
      declaredFunctionNames.set(item.name, item);
    }
  }
  const knownTypes = new Set([
    ...BUILTIN_TYPES,
    ...declarations.flatMap((declaration) => [
      ...declaration.interfaces.map((item) => item.name),
      ...declaration.declaredClasses.map((item) => item.name),
      ...(declaration.classNames || []),
      ...(declaration.unresolvedTypeNames || []),
    ]),
  ]);
  const interfaces = new Map();
  for (const declaration of declarations) {
    for (const item of declaration.interfaces) {
      if (interfaces.has(item.name)) {
        fail(`Duplicate interface "${item.name}"`, item.line, 1, declaration.path || path);
      }
      const properties = {};
      const methods = {};
      for (const member of item.members) {
        const property = /^([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(member.source);
        const method =
          /^(?:(?:static|internal)\s+)*fn\s+([A-Za-z_]\w*)\s*\((.*)\)\s*:\s*(.+)$/.exec(
            member.source,
          );
        if (property) {
          if (Object.hasOwn(properties, property[1]) || Object.hasOwn(methods, property[1])) {
            fail(`Duplicate interface member "${property[1]}"`, member.line, 1, declaration.path || path);
          }
          properties[property[1]] = parse_type(
            property[2],
            member.line,
            declaration.path || path,
            knownTypes,
          );
        } else if (method) {
          const modifiers =
            member.source.match(/\b(?:static|internal)\b/g) || [];
          if (new Set(modifiers).size !== modifiers.length) {
            fail(
              "Method modifiers cannot be repeated",
              member.line,
              1,
              declaration.path || path,
            );
          }
          if (Object.hasOwn(properties, method[1]) || Object.hasOwn(methods, method[1])) {
            fail(`Duplicate interface member "${method[1]}"`, member.line, 1, declaration.path || path);
          }
          methods[method[1]] = {
            parameters: parse_parameters(
              method[2],
              member.line,
              declaration.path || path,
              knownTypes,
            ),
            returnType: parse_type(
              method[3],
              member.line,
              declaration.path || path,
              knownTypes,
            ),
            is_static: /^\s*static\b|\bstatic\b/.test(member.source),
            is_internal: /\binternal\b/.test(member.source),
          };
        } else {
          fail(`Invalid member declaration in interface "${item.name}"`, member.line, 1, declaration.path || path);
        }
      }
      interfaces.set(item.name, { name: item.name, properties, methods });
    }
  }

  const functions = new Map();
  const signaturesByLine = new Map();
  const ambiguousFunctions = new Set();
  const scopes = [];
  const classNames = new Set(knownTypes);
  const classShapes = new Map();
  let inBlockComment = false;
  const visibleLines = lines.map((sourceLine) => {
    const trimmed = sourceLine.trim();
    if (inBlockComment) {
      if (trimmed.includes("###")) inBlockComment = false;
      return "";
    }
    if (trimmed.startsWith("###")) {
      if ((trimmed.match(/###/g) || []).length === 1) inBlockComment = true;
      return "";
    }
    return strip_line_comment(sourceLine);
  });
  for (const sourceLine of visibleLines) {
    const classMatch = /^\s*class\s+([A-Za-z_]\w*)/.exec(sourceLine);
    if (classMatch) {
      knownTypes.add(classMatch[1]);
      classNames.add(classMatch[1]);
    }
  }
  for (const declaration of declarations) {
    for (const item of declaration.declaredClasses) classNames.add(item.name);
  }

  for (const declaration of declarations) {
    for (const item of declaration.declaredFunctions) {
      const parameters = parse_parameters(
        item.rawParameters,
        item.line,
        declaration.path || path,
        knownTypes,
      );
      const returnType = parse_type(
        item.rawReturnType,
        item.line,
        declaration.path || path,
        knownTypes,
      );
      functions.set(item.name, { name: item.name, parameters, returnType });
    }
    for (const item of declaration.declaredClasses) {
      functions.set(item.name, {
        name: item.name,
        parameters: [],
        returnType: item.name,
        classType: item.name,
      });
    }
  }
  for (let index = 0; index < visibleLines.length; index += 1) {
    const code = visibleLines[index].trim();
    const line = index + 1;
    if (/^;/.test(code)) {
      scopes.pop();
      continue;
    }

    const ownerClass = [...scopes].reverse().find((scope) => scope.kind === "class")?.name;
    if (ownerClass) {
      classShapes.set(
        ownerClass,
        classShapes.get(ownerClass) || { properties: {}, methods: {} },
      );
    }
    const match = DECLARATION_PATTERN.exec(code);
    if (/^(?:(?:static|internal)\s+)*fn\b/.test(code) && !match) {
      fail("Functions in .airc require typed parameters and a return type", line, 1, path);
    }
    if (match) {
      const modifiers = match[1].match(/\b(?:static|internal)\b/g) || [];
      if (new Set(modifiers).size !== modifiers.length) {
        fail("Method modifiers cannot be repeated", line, 1, path);
      }
      const parameters = parse_parameters(match[3], line, path, knownTypes);
      const returnType = parse_type(match[4], line, path, knownTypes);
      const signature = {
        name: match[2],
        parameters,
        returnType,
        is_static: /\bstatic\b/.test(match[1]),
        is_internal: /\binternal\b/.test(match[1]),
        line,
        ownerClass,
        variables: Object.fromEntries(
          parameters.map((parameter) => [parameter.name, parameter.type]),
        ),
        returns: 0,
      };
      signaturesByLine.set(line, signature);
      if (ownerClass) {
        classShapes.get(ownerClass).methods[match[2]] = signature;
      }
      if (!ambiguousFunctions.has(match[2]) && functions.has(match[2])) {
        functions.delete(match[2]);
        ambiguousFunctions.add(match[2]);
      } else if (!ambiguousFunctions.has(match[2])) {
        functions.set(match[2], signature);
      }
    }

    const block = /^(class\s+([A-Za-z_]\w*)|fn\s+([A-Za-z_]\w*)|if\b|else(?:\s+if)?\b|for\b|while\b|try\b|catch\b).*:\s*$/.exec(code);
    if (/^class\s+[A-Za-z_]\w*/.test(code)) {
      const className = /^class\s+([A-Za-z_]\w*)/.exec(code)[1];
      const baseMatch = /^class\s+[A-Za-z_]\w*\s*\(([^)]*)\)/.exec(code);
      if (!functions.has(className)) {
        functions.set(className, {
          name: className,
          parameters: [],
          returnType: className,
          classType: className,
        });
      }
      classShapes.set(
        className,
        {
          ...(classShapes.get(className) || { properties: {}, methods: {} }),
          bases: splitTopLevel(baseMatch?.[1] || ""),
        },
      );
    } else if (ownerClass) {
      const property = /^([A-Za-z_]\w*)\s*:\s*([^=]+?)(?:\s*=\s*(.+))?$/.exec(
        code,
      );
      if (property) {
        classShapes.get(ownerClass).properties[property[1]] = parse_type(
          property[2],
          line,
          path,
          knownTypes,
        );
      }
    }
    if (match && !/^fn\b/.test(code) && match[5].trim()) {
      scopes.push({ kind: "inline-function", name: match[2] });
    }
    if (block) {
      scopes.push({
        kind: block[2] ? "class" : block[3] ? "function" : "block",
        name: block[2] || block[3],
      });
    }
  }
  return { functions, knownTypes, signaturesByLine, interfaces, classShapes };
};

const is_compatible_with_types = (
  actual,
  expected,
  interfaces,
  classShapes,
) => {
  if (is_compatible(actual, expected)) return true;
  const actualMembers = type_members(actual);
  const expectedMembers = type_members(expected);
  if (actualMembers.length > 1) {
    return actualMembers.every((member) =>
      expectedMembers.some((expectedMember) =>
        is_compatible_with_types(
          member,
          expectedMember,
          interfaces,
          classShapes,
        ),
      ),
    );
  }
  if (expectedMembers.length > 1) {
    return expectedMembers.some((member) =>
      is_compatible_with_types(actual, member, interfaces, classShapes),
    );
  }
  if (actual.startsWith("array<") && expected.startsWith("array<")) {
    return is_compatible_with_types(
      actual.slice(6, -1),
      expected.slice(6, -1),
      interfaces,
      classShapes,
    );
  }
  const expectedInterface = interfaces.get(expected);
  if (!expectedInterface) return false;
  const getShape = (name, visited = new Set()) => {
    if (visited.has(name)) return null;
    visited.add(name);
    const shape = classShapes.get(name);
    if (!shape) return null;
    const properties = { ...shape.properties };
    const methods = { ...shape.methods };
    for (const base of shape.bases || []) {
      const inherited = getShape(base, visited);
      if (!inherited) continue;
      for (const [member, type] of Object.entries(inherited.properties)) {
        properties[member] ??= type;
      }
      for (const [member, signature] of Object.entries(inherited.methods)) {
        methods[member] ??= signature;
      }
    }
    return { properties, methods };
  };
  const actualShape = interfaces.get(actual) || getShape(actual);
  if (!actualShape) return actual === "twain" || actual === "unknown";
  for (const [name, type] of Object.entries(expectedInterface.properties)) {
    if (!Object.hasOwn(actualShape.properties, name)) return false;
    if (
      !is_compatible_with_types(
        actualShape.properties[name],
        type,
        interfaces,
        classShapes,
      )
    ) {
      return false;
    }
  }
  for (const [name, expectedMethod] of Object.entries(expectedInterface.methods)) {
    const actualMethod = actualShape.methods[name];
    if (!actualMethod || actualMethod.parameters.length !== expectedMethod.parameters.length) {
      return false;
    }
    if (
      Boolean(actualMethod.is_static) !== Boolean(expectedMethod.is_static) ||
      Boolean(actualMethod.is_internal) !== Boolean(expectedMethod.is_internal)
    ) {
      return false;
    }
    if (
      !is_compatible_with_types(
        actualMethod.returnType,
        expectedMethod.returnType,
        interfaces,
        classShapes,
      )
    ) {
      return false;
    }
    for (let index = 0; index < actualMethod.parameters.length; index += 1) {
      if (
        !is_compatible_with_types(
          expectedMethod.parameters[index].type,
          actualMethod.parameters[index].type,
          interfaces,
          classShapes,
        )
      ) {
        return false;
      }
    }
  }
  return true;
};

const check_compatible = (
  actual,
  expected,
  name,
  line,
  path,
  interfaces,
  classShapes,
) => {
  if (!is_compatible_with_types(actual, expected, interfaces, classShapes)) {
    fail(`${name} expects ${expected}, received ${actual}`, line, 1, path);
  }
};

const compile_airc = (
  source,
  path = "source.airc",
  {
    metadata = false,
    declarations = [],
    allow_unresolved_type_imports = false,
  } = {},
) => {
  const main_declaration = {
    ...extract_type_declarations(source, path),
    path,
  };
  if (allow_unresolved_type_imports) {
    main_declaration.unresolvedTypeNames =
      main_declaration.typeImports.flatMap(({ names }) => names);
  }
  declarations = [...declarations, main_declaration];
  const lines = main_declaration.runtimeSource.split("\n");
  const {
    functions,
    knownTypes,
    signaturesByLine,
    interfaces,
    classShapes,
  } = collect_signatures(lines, path, declarations);
  let symbols = new Map();
  const scopes = [];
  const output = [];
  const topLevelVariables = {};
  let inBlockComment = false;

  const currentFunction = () =>
    [...scopes].reverse().find((scope) => scope.kind === "function");
  const infer = (expression, line) =>
    infer_expression(expression, symbols, functions, line, path, {
      interfaces,
      classShapes,
    });

  for (let index = 0; index < lines.length; index += 1) {
    const original = lines[index];
    const trimmed = original.trim();
    const lineNumber = index + 1;

    if (inBlockComment) {
      output.push(original);
      if (trimmed.includes("###")) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith("###")) {
      output.push(original);
      if ((trimmed.match(/###/g) || []).length === 1) inBlockComment = true;
      continue;
    }
    if (!trimmed || trimmed.startsWith("//")) {
      output.push(original);
      continue;
    }

    let code = strip_line_comment(original);
    let outputLine = original;
    const updateAssignment =
      /^(\s*)([A-Za-z_]\w*)\s*(\+=|-=|\*=|\/=|%=|#=|\*\*=)\s*(.+)$/.exec(code);
    const increment =
      /^(\s*)(?:([A-Za-z_]\w*)\s*\+\+|\+\+\s*([A-Za-z_]\w*))\s*$/.exec(code);
    if (updateAssignment) {
      const [, indent, identifier, assignmentOperator, expression] =
        updateAssignment;
      const operator = assignmentOperator.slice(0, -1);
      code = `${indent}${identifier} = ${identifier} ${operator} ${expression}`;
      outputLine = `${code}${original.slice(
        strip_line_comment(original).length,
      )}`;
    } else if (increment) {
      const [, indent, postfixIdentifier, prefixIdentifier] = increment;
      const identifier = postfixIdentifier || prefixIdentifier;
      code = `${indent}${identifier} = ${identifier} + 1`;
      outputLine = `${code}${original.slice(
        strip_line_comment(original).length,
      )}`;
    }
    const functionMatch = FUNCTION_PATTERN.exec(code);
    if (functionMatch) {
      const signature = signaturesByLine.get(lineNumber);
      const loweredParameters = signature.parameters.map(
        (parameter) => parameter.name,
      );
      const outerSymbols = symbols;
      symbols = new Map(outerSymbols);
      for (const parameter of signature.parameters) {
        symbols.set(parameter.name, parameter.type);
      }
      scopes.push({
        kind: "function",
        name: functionMatch[2],
        signature,
        outerSymbols,
      });
      const loweredLine = `${functionMatch[1]}(${loweredParameters.join(",")}):${functionMatch[5]}`;
      output.push(`${loweredLine}${original.slice(code.length)}`);
      const inlineReturn = /^\s*return(?:\s+([\s\S]*?))?\s*$/.exec(
        functionMatch[5],
      );
      if (inlineReturn) {
        const actualType = inlineReturn[1]
          ? infer(inlineReturn[1], lineNumber)
          : "void";
        check_compatible(
          actualType,
          signature.returnType,
          `Return value of "${functionMatch[2]}"`,
          lineNumber,
          path,
          interfaces,
          classShapes,
        );
        signature.returns += 1;
        scopes.push({ kind: "inline-function", name: functionMatch[2] });
      } else if (functionMatch[5].trim()) {
        fail("Typed function bodies must use a block or a return statement", lineNumber, 1, path);
      }
      continue;
    }

    const variableMatch = VARIABLE_PATTERN.exec(code);
    if (variableMatch) {
      const declaredType = parse_type(
        variableMatch[3],
        lineNumber,
        path,
        knownTypes,
      );
      const expression = variableMatch[4].trim();
      const actualType = infer(expression, lineNumber);
      check_compatible(
        actualType,
        declaredType,
        `Variable "${variableMatch[2]}"`,
        lineNumber,
        path,
        interfaces,
        classShapes,
      );
      symbols.set(variableMatch[2], declaredType);
      const fn = currentFunction();
      if (fn) fn.signature.variables[variableMatch[2]] = declaredType;
      else topLevelVariables[variableMatch[2]] = declaredType;
      output.push(`${variableMatch[1]}${variableMatch[2]} = ${expression}${original.slice(code.length)}`);
      continue;
    }

    const returnMatch = /^\s*return(?:\s+([\s\S]*?))?\s*$/.exec(code);
    if (returnMatch) {
      const fn = currentFunction();
      if (fn) {
        const actualType = returnMatch[1]
          ? infer(returnMatch[1], lineNumber)
          : "void";
        check_compatible(
          actualType,
          fn.signature.returnType,
          `Return value of "${fn.name}"`,
          lineNumber,
          path,
          interfaces,
          classShapes,
        );
        fn.signature.returns += 1;
      }
    }

    const assignment = /^\s*([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(code);
    if (assignment) {
      const actualType = infer(assignment[2], lineNumber);
      const declaredType = symbols.get(assignment[1]);
      if (declaredType) {
        check_compatible(
          actualType,
          declaredType,
          `Variable "${assignment[1]}"`,
          lineNumber,
          path,
          interfaces,
          classShapes,
        );
      } else if (actualType !== "unknown") {
        symbols.set(assignment[1], actualType);
      }
    }

    const condition = /^\s*(?:if|else\s+if|while)\s*\(([\s\S]*)\)\s*:\s*$/.exec(
      code,
    );
    if (condition) {
      const conditionType = infer(condition[1], lineNumber);
      check_compatible(
        conditionType,
        "boolean",
        "Condition",
        lineNumber,
        path,
        interfaces,
        classShapes,
      );
    }

    const forLoop = /^\s*for\s*\(([\s\S]*)\)\s*:\s*$/.exec(code);
    if (forLoop) {
      const parts = splitTopLevel(forLoop[1], ";");
      if (parts.length === 3 && parts[1]) {
        const conditionType = infer(parts[1], lineNumber);
        check_compatible(
          conditionType,
          "boolean",
          "Loop condition",
          lineNumber,
          path,
          interfaces,
          classShapes,
        );
      }
    }

    output.push(outputLine);
    if (/^\s*(?:class|fn|if|else(?:\s+if)?|for|while|try|catch)\b.*:\s*$/.test(code)) {
      const head = code.trim().split(/[\s(:]/, 1)[0];
      if (head === "fn") {
        const match = /^fn\s+([A-Za-z_]\w*)/.exec(code.trim());
        const signature = match && functions.get(match[1]);
        if (signature) scopes.push({ kind: "function", name: match[1], signature });
      } else {
        scopes.push({ kind: head, name: head });
      }
    }
    if (/^\s*;(?:\s*\/\/.*)?$/.test(code)) {
      const closed = scopes.pop();
      if (closed?.kind === "function") {
        symbols = closed.outerSymbols;
        if (closed.signature.returnType !== "void" && !closed.signature.returns) {
          fail(`Function "${closed.name}" must return ${closed.signature.returnType}`, lineNumber, 1, path);
        }
      }
    }
  }

  for (const declaration of declarations) {
    for (const declaredClass of declaration.declaredClasses) {
      if (declaredClass.base && classShapes.has(declaredClass.name)) {
        check_compatible(
          declaredClass.name,
          declaredClass.base,
          `Class "${declaredClass.name}"`,
          declaredClass.line,
          path,
          interfaces,
          classShapes,
        );
      }
    }
  }

  const lowered = output.join("\n");
  if (!metadata) return lowered;

  return {
    source: lowered,
    functions: [...signaturesByLine.values()].map((signature) => ({
      name: signature.name,
      ownerClass: signature.ownerClass,
      parameters: Object.fromEntries(
        signature.parameters.map((parameter) => [
          parameter.name,
          parameter.type,
        ]),
      ),
      returnType: signature.returnType,
      variables: { ...signature.variables },
    })),
    topLevelVariables,
    interfaces: Object.fromEntries(interfaces),
    classShapes: Object.fromEntries(classShapes),
    declaredClasses: declarations.flatMap((declaration) =>
      declaration.declaredClasses.map(({ name, base }) => ({ name, base })),
    ),
  };
};

export { compile_airc, extract_type_declarations };
