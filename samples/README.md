# Aircode samples

These `.air` and `.airc` files are examples for the Aircode compiler and
GodProtocol virtual machine. They are source programs, not standalone
JavaScript.

- `01-values-and-expressions.air` covers primitive literals, arrays, twains,
  assignment, member/index access, calls, and common operators.
- `02-functions-and-control-flow.air` covers functions, parameters, returns,
  conditional branches, and `while` and `for` loops.
- `03-classes-and-inheritance.air` covers class and instance properties,
  methods, static properties and methods, internal methods, inheritance,
  `this`, and `super`.
- `04-errors-and-imports.air` covers imports, `try`/`catch`, aliases, and
  VM error handling for division by zero.
- `06-typed-aircode.airc` demonstrates typed function signatures, typed
  variables, primitive types, and compile-time checks before lowering to
  regular Aircode.
- `07-interfaces.airc` demonstrates structural interface checks against class
  properties and typed methods.
- `07-declaration-types.d.airc` and `08-type-imports.airc` demonstrate
  type-only imports from declaration files. `07-runtime.air` provides the
  separate runtime module for the declared function.

`.airc` functions require typed parameters and return types. The type checker
supports `number`, `string`, `boolean`, `void`, `array`, `twain`, `any`, named
classes, unions, and array forms such as `number[]` and `Array<number>`.
Interfaces use `interface Name:` blocks with typed properties and method
signatures, terminated by `;`. `static` marks class methods and `internal`
marks implementation-only methods; both modifiers are preserved in compiled
method metadata and checked between declarations and implementations.
Implementations are checked structurally, and the VM checks interface
arguments, assignments, and returns at runtime.

Declaration files use the `.d.airc` suffix and can contain interfaces,
`declare fn`, `declare class`, and type-only imports. Import their names with
`import type Name, OtherName from "./types.d.airc"`. These imports are removed
before runtime compilation and never execute; functions called at runtime
still need a regular Aircode import. Declaration files are resolved through
the Account's release-scoped source loader, and invalid, missing, or cyclic
imports are rejected.

Class annotations resolve against class declarations without requiring
capitalization; runtime checks accept subclasses where a base class is
declared. `.air` programs do not receive `.airc` runtime annotations.

Both `.air` and `.airc` accept prefix/postfix `++` and compound assignments
(`+=`, `-=`, `*=`, `/=`, `%=`, `#=`, and `**=`) for variable updates. The
compiler lowers these forms to ordinary assignments and existing binary
operator calls; they do not add VM instructions.

The VM represents loops as jump instructions and implements `break` and
`continue`; they work in the functions shown here. It resolves imported
identifiers through the Account's release source loader. `assert(...)` is a
registered VM callable and can be used as an expression statement.

The samples demonstrate the language and VM paths, but they are not a complete
integration test for services that require a configured account, datastore, or
release source loader.

The compiler's `else if` token path is currently unreliable; the clamp example
uses a nested `if` in its `else` branch instead.
