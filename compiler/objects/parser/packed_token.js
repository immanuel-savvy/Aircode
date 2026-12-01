import { objectify } from "./utils.js";

const parse_packed_token = async (token, options) => {
  options = options || {};
  let obj;
  let resolve_expression = (await import("./handle_expression.js")).resolve_expression;

  if (token.reas === "call") {
    let Fn_call = (await import("../classes/fn.js")).Fn_call;
    obj = new Fn_call(token.tokens[0]);
    await obj.async_path()

    obj.declaration = await objectify(token.tokens[0], {
      expr: !options.no_expr,
      types: ["class", "fn"],
      keywords: ["variable"],
    });

    await obj.handle_arguments(token.tokens[1]);
  } else if (token.reas === "dotted") {
    let nest = options.nest;

    for (let t = 0; t < token.tokens.length; t++) {
      let tok = token.tokens[t];
      obj = await resolve_expression([tok], {
        expr: !t,
        no_expr: !!t,
      });
      if (!obj) {
        tok.compiler.throw_error(
          `Unexpected token ${JSON.stringify(tok.value)} in expression`,
          tok,
        );
      }
      if (!t) {
        if (!nest) {
          let Nested = (await import("../classes/nested.js")).default;
          nest = new Nested(obj);
          await nest.async_path()
          nest.indexer = `${tok.line}-${tok.col}-${tok.pos}`;
          await nest.set_path(null, null, true);
        }
      }
      nest.link(obj);
    }

    obj = nest;
  } else if (token.reas === "expr") {
    obj = await resolve_expression(token.tokens);
  }

  return obj;
};

export { parse_packed_token };
