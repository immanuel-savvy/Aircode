import assert from "node:assert/strict";
import test from "node:test";
import Compiler from "../compiler/compiler.js";

const compile = async (source) => {
  const compiler = new Compiler({ vm: { ops: [] } });
  compiler.physical_address = "services/example/revision";

  return await compiler.to_sequence(source, "handlers/v1/routes.air");
};

test("compiles an import with a source path", async () => {
  const [module] = await compile('import handler from "./handler.air"');

  assert.equal(module.body[0].type, "import");
  assert.equal(module.body[0].address, "handlers/v1/handler.air");
  assert.deepEqual(module.body[0].identifiers, ["handler"]);
  assert.equal(
    module.body[0].identifier_locations.handler,
    "services/example/revision/handlers/v1/routes.air/handler",
  );
});

test("resolves release-root imports and rejects paths outside the release", async () => {
  const [module] = await compile('import handler from "@/handlers/v1/handler.air"');

  assert.equal(module.body[0].address, "handlers/v1/handler.air");

  const compiler = new Compiler({ vm: { ops: [] } });
  await assert.rejects(
    compiler.to_sequence(
      'import handler from "../../../outside.air"',
      "handlers/v1/routes.air",
    ),
    /Import path must stay within the service release/,
  );
});

test("keeps relative and release-root imports pinned to the current release", async () => {
  const revision = "a".repeat(40);
  const compiler = new Compiler({ vm: { ops: [] } });
  const source_path = `.releases/${revision}/datastructures/Calculation.air`;
  const [relative_module] = await compiler.to_sequence(
    'import add from "../libs/math.air"',
    source_path,
  );
  const [root_module] = await compiler.to_sequence(
    'import add from "@/libs/math.air"',
    source_path,
  );

  assert.equal(
    relative_module.body[0].address,
    `.releases/${revision}/libs/math.air`,
  );
  assert.equal(
    root_module.body[0].address,
    `.releases/${revision}/libs/math.air`,
  );
});

test("compiles a single-name import without a source path", async () => {
  const [module] = await compile("import handler");

  assert.equal(module.body[0].type, "import");
  assert.equal(module.body[0].address, "handler");
  assert.deepEqual(module.body[0].identifiers, ["handler"]);
});
