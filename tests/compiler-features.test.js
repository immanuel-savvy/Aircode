import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import Compiler from "../compiler/compiler.js";
import { compile_airc as lower_airc } from "../compiler/airc.js";
import { ops } from "../compiler/ops.js";

const compile = async (source) => {
  const compiler = new Compiler({ vm: { ops } });
  compiler.physical_address = "services/example/revision";
  return await compiler.to_module(source, "handlers/v1/main.air");
};

const compile_airc = async (source, method = "to_module") => {
  const compiler = new Compiler({ vm: { ops } });
  compiler.physical_address = "services/example/revision";
  return await compiler[method](source, "handlers/v1/main.airc");
};

test("type-checks and lowers typed Aircode through the module compiler", async () => {
  const [module] = await compile_airc(`fn add(left: number, right: number): number:
  return left + right
;
result: number = add(1, 2)`);

  assert.equal(module.type, "module");
  assert.equal(module.body[0].type, "function");
  assert.deepEqual(
    module.body[0].parameters.map((parameter) => parameter.identifier),
    ["left", "right"],
  );
  assert.equal(module.body[0].body[0].type, "return");
  assert.deepEqual(module.body[0].airc_types, {
    parameters: { left: "number", right: "number" },
    returnType: "number",
    interfaces: {},
  });
  assert.equal(module.body[0].body[0].airc_type, "number");
  assert.equal(module.body[1].type, "assignment");
  assert.equal(module.body[1].identifier, "result");
  assert.equal(module.body[1].airc_type, "number");
});

test("compiles with Aircode-owned operators without a VM configuration", async () => {
  const compiler = new Compiler();
  const [module] = await compiler.to_module("result = 1 + 2", "main.air");

  assert.equal(module.type, "module");
  assert.ok(module.body.length > 0);
});

test("reports an extra semicolon instead of crashing during sequence serialization", async () => {
  const compiler = new Compiler();
  const source = `// Market
class Market:
  fn __init__(name):
    this.name = name
    this.total_stores = 0
  ;

  fn add_store(store):
    this.folder('stores').write(store)
    this.total_stores = this.total_stores + 1
;;
;
`;

  await assert.rejects(
    compiler.to_sequence(source, "handlers/v1/market"),
    (error) => {
      assert.ok(error instanceof SyntaxError);
      assert.match(error.message, /unexpected extra semicolon/i);
      assert.equal(error.line, 12);
      assert.equal(error.column, 1);
      return true;
    },
  );
});

test("reports an unclosed class when its final semicolon is missing", async () => {
  const compiler = new Compiler();
  const source = `// Market
class Market:
  fn __init__(name):
    this.name = name
    this.total_stores = 0
  ;

  fn add_store(store):
    this.folder('stores').write(store)
    this.total_stores = this.total_stores + 1
  ;
`;

  await assert.rejects(
    compiler.to_sequence(source, "handlers/v1/market"),
    (error) => {
      assert.ok(error instanceof SyntaxError);
      assert.match(error.message, /unclosed class 'Market'.*expected ';'/i);
      assert.equal(error.line, 11);
      return true;
    },
  );
});

test("reports useful diagnostics instead of runtime errors for malformed tokens", async () => {
  const cases = [
    {
      source: ".",
      message: /unexpected token "\."?/i,
    },
    {
      source: "result = 1 @ 2",
      message: /unexpected character "@"/i,
    },
    {
      source: "result = this.value",
      message: /`this` variable must be used in a class scope/i,
    },
    {
      source: "fn broken(value",
      message: /unclosed parameter list.*expected '\)'/i,
    },
    {
      source: "### unterminated comment",
      message: /unterminated block comment/i,
    },
    {
      source: "value = 1 +",
      message: /operator "\+".*requires an operand on both sides/i,
    },
    {
      source: "value = [1",
      message: /unclosed array.*expected '\]'/i,
    },
    {
      source: "value = call(1",
      message: /unclosed function call.*expected '\)'/i,
    },
    {
      source: "fn broken(first,, second):\n  return first\n;",
      message: /expected an item before ','/i,
    },
    {
      source: "value = {name:}",
      message: /expected an object property value/i,
    },
  ];

  for (const { source, message } of cases) {
    await assert.rejects(
      compile(source),
      (error) => {
        assert.ok(error instanceof SyntaxError, source);
        assert.match(error.message, message, source);
        assert.equal(error.code, "AIRCODE_COMPILATION_ERROR", source);
        return true;
      },
      source,
    );
  }
});

test("routes .airc through the sequence compiler", async () => {
  const sequence = await compile_airc(
    `fn answer(): number:
  return 42
;`,
    "to_sequence",
  );

  assert.ok(sequence.length > 0);
  assert.deepEqual(sequence[0].body[0].airc_types, {
    parameters: {},
    returnType: "number",
    interfaces: {},
  });
});

test("supports generic arrays and unions in typed signatures", async () => {
  const [module] = await compile_airc(`fn echo(values: Array<number | string>): array<number | string>:
  return values
;`);

  assert.equal(module.body[0].name, "echo");
});

test("supports duplicate method names in separate typed classes", async () => {
  const [module] = await compile_airc(`class First():
  fn value(): number:
    return 1
  ;
;
class Second():
  fn value(): string:
    return "two"
  ;
;`);

  assert.deepEqual(
    module.body.filter((statement) => statement.type === "class")
      .map((cls) => cls.name),
    ["First", "Second"],
  );
  assert.equal(module.body[0].methods.value.airc_types.returnType, "number");
  assert.equal(module.body[1].methods.value.airc_types.returnType, "string");
});

test("preserves internal and static method visibility in compiled classes", async () => {
  const [module] = await compile(`class Example():
  fn public_method():
    return true
  ;
  internal fn validate():
    return true
  ;
  static internal fn reset():
    return void
  ;
  static fn create():
    return void
  ;
;
`);
  const example = module.body.find(
    (statement) => statement.type === "class" && statement.name === "Example",
  );

  assert.equal(example.methods.public_method.api_exposed, true);
  assert.equal(example.methods.validate.internal, true);
  assert.equal(example.methods.validate.api_exposed, false);
  assert.equal(example.class_.methods.reset.static, true);
  assert.equal(example.class_.methods.reset.internal, true);
  assert.equal(example.class_.methods.reset.api_exposed, false);
  assert.equal(example.class_.methods.create.api_exposed, true);
});

test("accepts type-only class fields when compiling Aircode modules", async () => {
  const [module] = await compile(`class Example():
  value: string
  fn read():
    return true
  ;
;
`);
  const example = module.body.find(
    (statement) => statement.type === "class" && statement.name === "Example",
  );

  assert.deepEqual(example.properties, {});
  assert.equal(example.methods.read.api_exposed, true);
});

test("checks Aircode implementations against declared method modifiers", async () => {
  const source = `interface RecordShape:
id: string
internal fn validate(): boolean
static fn create(): Record
;
declare class Record extends RecordShape;
class Record():
  id: string = ""
  internal fn validate(): boolean: return true
  ;
  static fn create(): Record: return Record()
  ;
;
`;
  await compile_airc(source);

  await assert.rejects(
    compile_airc(source.replace("internal fn validate", "fn validate")),
    /Class "Record" expects RecordShape, received Record/,
  );
});

test("checks classes structurally against typed interfaces", async () => {
  const [module] = await compile_airc(`interface Describable:
name: string
fn describe(): string
;
class Person():
  name: string = "Ada"
  fn describe(): string: return "person"
  ;
;
fn accept(value: Describable): Describable: return value
;
result: Describable = accept(Person())`);

  assert.equal(module.body.at(-1).identifier, "result");
  assert.deepEqual(
    module.body.find((statement) => statement.type === "function").airc_types
      .parameters.value,
    {
      kind: "interface",
      name: "Describable",
      properties: { name: "string" },
      methods: { describe: { parameters: [], returnType: "string" } },
    },
  );
  await assert.rejects(
    compile_airc(`interface Named:
name: string
;
class MissingName():
;
;
fn accept(value: Named): void: return void
;
result: void = accept(MissingName())`),
    /Argument "value" of "accept" expects Named, received MissingName/,
  );
});

test("includes inherited class members in interface compatibility checks", async () => {
  await compile_airc(`interface Named:
name: string
;
class Base():
  name: string = "Ada"
;
class Derived(Base):
;
fn accept(value: Named): boolean: return true
;
result: boolean = accept(Derived())`);
});

test("compiles the interface and declaration-import samples", async () => {
  const interfaceSource = await readFile(
    new URL("../samples/07-interfaces.airc", import.meta.url),
    "utf8",
  );
  const [interfaceModule] = await compile_airc(interfaceSource);
  assert.ok(interfaceModule.body.some((statement) => statement.type === "class"));

  const [declarationSource, runtimeSource] = await Promise.all([
    readFile(new URL("../samples/07-declaration-types.d.airc", import.meta.url), "utf8"),
    readFile(new URL("../samples/08-type-imports.airc", import.meta.url), "utf8"),
  ]);
  const compiler = new Compiler({
    vm: { ops },
    source_loader: async (sourcePath) => {
      if (sourcePath === "handlers/v1/07-declaration-types.d.airc") {
        return declarationSource;
      }
      if (sourcePath === "handlers/v1/07-runtime.air") {
        return "fn normalize(value): return value";
      }
      return null;
    },
  });
  const [runtimeModule] = await compiler.to_module(
    runtimeSource,
    "handlers/v1/08-type-imports.airc",
  );
  assert.equal(
    runtimeModule.body.filter((statement) => statement.type === "import").length,
    1,
  );
});

test("loads type-only declarations without compiling them as runtime imports", async () => {
        const compiler = new Compiler({
          vm: { ops },
          source_loader: async (sourcePath) => {
            assert.equal(sourcePath, "handlers/v1/math.d.airc");
            return `interface Named:
      name: string
      ;
      interface Counted:
      count: number
      ;`;
          },
        });
        const [module] = await compiler.to_module(
          `import type Named from "./math.d.airc"
      import type Counted from "./math.d.airc"
      fn inspect(name: Named, count: Counted): boolean: return true`,
          "handlers/v1/main.airc",
        );

        assert.equal(module.body.filter((statement) => statement.type === "import").length, 0);
        assert.equal(module.body[0].airc_types.parameters.name.kind, "interface");
        assert.equal(module.body[0].airc_types.parameters.count.kind, "interface");
});

test("compiles type-only imports as opaque types without resolving declarations", async () => {
  const compiler = new Compiler();
  const lowered = lower_airc(
    `import type Named from "@/datastructures/v1/Named.d.airc"
fn inspect(value: Named): string:
  return value.name
;`,
    "datastructures/v1/main.air",
    { metadata: true, allow_unresolved_type_imports: true },
  );
  const [module] = await compiler.air_parser(
    lowered.source,
    "datastructures/v1/main.air",
    { module: true },
  );
  compiler.attach_airc_types(
    [module],
    lowered.functions,
    lowered.topLevelVariables,
    lowered.interfaces,
    lowered.declaredClasses,
    "datastructures/v1/main.air",
  );

  assert.equal(module.type, "module");
  assert.equal(module.body[0].name, "inspect");
  assert.equal(module.body[0].airc_types.parameters.value, "Named");
});

test("does not expose declaration names omitted from a type-only import", async () => {
  const compiler = new Compiler({
    vm: { ops },
    source_loader: async () => `interface Public:
value: string
;
interface Private:
secret: string
;`,
  });
  await assert.rejects(
    compiler.to_module(
      `import type Public from "./types.d.airc"
value: Private = void`,
      "main.airc",
    ),
    /Unknown type "Private"/,
  );
});

test("preserves imported declared classes as runtime nominal types", async () => {
  const compiler = new Compiler({
    vm: { ops },
    source_loader: async () => "declare class ExternalRecord;",
  });
  const [module] = await compiler.to_module(
    `import type ExternalRecord from "./types.d.airc"
fn accepts(value: ExternalRecord): boolean: return true`,
    "main.airc",
  );
  assert.deepEqual(module.body[0].airc_types.parameters.value, {
    kind: "class",
    name: "ExternalRecord",
    baseNames: [],
  });
});

test("rejects unavailable and cyclic type-only declaration imports", async () => {
  const missingCompiler = new Compiler({ vm: { ops } });
  await assert.rejects(
    missingCompiler.to_module(
      'import type Missing from "./missing.d.airc"',
      "main.airc",
    ),
    /Declaration file "missing.d.airc" is not available/,
  );

  const sources = {
    "a.d.airc": 'import type B from "./b.d.airc"\ndeclare class A;',
    "b.d.airc": 'import type A from "./a.d.airc"\ndeclare class B;',
  };
  const cyclicCompiler = new Compiler({
    vm: { ops },
    source_loader: async (sourcePath) => sources[sourcePath] || null,
  });
  await assert.rejects(
    cyclicCompiler.to_module(
      'import type A from "./a.d.airc"',
      "main.airc",
    ),
    /Circular type-only import detected/,
  );
});

test("resolves custom class types without requiring capitalized names", async () => {
  const [module] = await compile_airc(`class lower():
;
fn accepts(value: lower): boolean: return true`);

  assert.deepEqual(module.body[1].airc_types.parameters.value, {
    kind: "class",
    name: "lower",
    address: module.body[0].address,
  });
});

test("compiles the typed Aircode sample", async () => {
  const source = await readFile(
    new URL("../samples/06-typed-aircode.airc", import.meta.url),
    "utf8",
  );
  const [module] = await compile_airc(source);

  assert.deepEqual(
    module.body.filter((statement) => statement.type === "function")
      .map((fn) => fn.name),
    ["normalize_count", "count_label"],
  );
  assert.deepEqual(
    module.body.filter((statement) => statement.type === "assignment")
      .map((assignment) => assignment.identifier),
    ["normalized", "label"],
  );
});

test("rejects typed function argument and return mismatches", async () => {
  await assert.rejects(
    compile_airc(`fn add(left: number): number:
  return left
;
result: number = add("one")`),
    /expects number, received string/,
  );

  await assert.rejects(
    compile_airc(`fn answer(): number:
  return "not a number"
;`),
    /expects number, received string/,
  );
});

test("rejects incompatible typed operators, conditions, and reassignment", async () => {
  await assert.rejects(
    compile_airc(`fn add(left: number, right: string): number:
  return left + right
;`),
    /cannot be applied to number and string/,
  );

  await assert.rejects(
    compile_airc(`fn answer(): number:
  if ("not boolean"):
    return 42
  ;
  return 0
;`),
    /Condition expects boolean, received string/,
  );

  await assert.rejects(
    compile_airc(`count: number = 1
count = "two"`),
    /Variable "count" expects number, received string/,
  );
});

test("requires typed function signatures and non-void returns", async () => {
  await assert.rejects(
    compile_airc(`fn answer():
  return 42
;`),
    /require typed parameters and a return type/,
  );

  await assert.rejects(
    compile_airc(`fn answer(): number:
  display("not returned")
;`),
    /must return number/,
  );
});

test("compiles loop control inside a function", async () => {
  const [module] = await compile(`fn first_match(limit):
  for (index = 0; index < limit; index = index + 1):
    if (index == 2):
      continue
    ;
    if (index == 4):
      break
    ;
  ;
  return limit
;`);

  const loop = module.body[0].body[0];
  assert.equal(loop.type, "loop");
  assert.deepEqual(
    loop.body.map((statement) => statement.blocks[0].body[0].type),
    ["continue", "break"],
  );
});

test("parses increment and compound assignment syntax in Aircode", async () => {
  const [module] = await compile(`fn update(value):
  value += 2
  value++
  ++value
  value -= 1
  value *= 2
  value /= 2
  value %= 2
  value #= 2
  value **= 2
  return value
;`);
  const updates = module.body[0].body.slice(0, 9);

  assert.ok(updates.every((statement) => statement.type === "assignment"));
  assert.ok(
    updates.every((statement) => statement.value.type === "call"),
  );
  assert.equal(module.body[0].body.at(-1).type, "return");
});

test("serializes compound assignments to nested properties without recursion", async () => {
  const [module] = await compile(`fn update(record):
  record.value += 2
  record.value++
  ++record.value
  return record.value
;`);
  const updates = module.body[0].body.slice(0, 3);

  assert.ok(updates.every((statement) => statement.type === "nest"));
  assert.ok(updates.every((statement) => statement.assignment.type === "call"));
  assert.ok(
    updates.every(
      (statement) =>
        statement.assignment.identifier.type === "nest" &&
        statement.assignment.identifier.nests.length > 0 &&
        !Object.hasOwn(
          statement.assignment.identifier.nests[0].nests[0],
          "assignment",
        ),
    ),
  );
});

test("parses increment and compound assignment in for-loop update clauses", async () => {
  const [module] = await compile(`fn count(limit):
  for (index = 0; index < limit; index += 1):
    display(index)
  ;
  return limit
;`);
  const loop = module.body[0].body[0];

  assert.equal(loop.type, "loop");
  assert.equal(loop.update.identifier, "index");
  assert.equal(loop.update.value.type, "call");

  const [prefixModule] = await compile(`fn count(limit):
  for (index = 0; index < limit; ++index):
    display(index)
  ;
  return limit
;`);
  assert.equal(prefixModule.body[0].body[0].update.identifier, "index");
});

test("lowers typed compound assignments and increments before compilation", async () => {
  const [module] = await compile_airc(`fn update(value: number): number:
  value += 2
  value++
  ++value
  value -= 1
  value **= 2
  return value
;`);
  const updates = module.body[0].body.filter(
    (statement) => statement.type === "assignment",
  );

  assert.equal(updates.length, 5);
  assert.ok(updates.every((statement) => statement.value.type === "call"));
  await assert.rejects(
    compile_airc(`fn update(value: number): number:
  value += "wrong"
  return value
;`),
    /cannot be applied to number and string/,
  );
});

test("serializes return statements inside try and catch blocks", async () => {
  const [module] = await compile(`fn value_or_default():
  try:
    return 1
  catch *:
    return 0
  ;
;`);

  const trycatch = module.body[0].body[0];
  assert.equal(trycatch.type, "trycatch");
  assert.equal(trycatch.try_body[0].type, "return");
  assert.equal(trycatch.catch_body[0].type, "return");
});

test("rejects loop control outside a loop", async () => {
  await assert.rejects(
    compile(`fn invalid():
  break
;`),
    /Control statement outside of a loop/,
  );
});

test("compiles JSON strings containing escaped characters", async () => {
  const expected = 'a "quoted" value with a \\ slash\nand another line';
  const [module] = await compile(
    JSON.stringify({
      body: { message: expected, nullable: null },
      headers: { "content-type": "application/json" },
    }),
  );
  const values = [];
  const types = [];
  const collect_strings = (value) => {
    if (!value || typeof value !== "object") return;
    if (value.type) types.push(value.type);
    if (value.type === "string") values.push(value.value);
    for (const child of Object.values(value)) {
      if (Array.isArray(child)) child.forEach(collect_strings);
      else collect_strings(child);
    }
  };
  collect_strings(module);

  assert.ok(values.includes(expected));
  assert.ok(values.includes("content-type"));
  assert.ok(types.includes("void"));
});

test("keeps sample functions as module exports", async () => {
  const source = await readFile(
    new URL("../samples/02-functions-and-control-flow.air", import.meta.url),
    "utf8",
  );
  const [module] = await compile(source);

  assert.deepEqual(
    module.body.filter((statement) => statement.type === "function")
      .map((fn) => fn.name),
    ["at_least", "sum_below", "first_even", "sum_without_two"],
  );
});
