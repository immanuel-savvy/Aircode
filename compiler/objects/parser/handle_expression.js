import Operator from "../classes/operator.js";
import { is_token_value, objectify } from "./utils.js";
import Overload from "../classes/Overload.js";

const pack_token = (tokens, reas) => {
  let initial_tok = tokens[0];
  return {
    tokens,
    reas,
    value: `${Math.random().toString().slice(2)}${Date.now().toString()}`,
    type: "packed_token",
    compiler: initial_tok.compiler,
    pos: initial_tok.pos,
    col: initial_tok.col,
    line: initial_tok.line,
  };
};

const handle_call = async (tokens) => {
  let pos = 0;
  let toks = [tokens[pos]];

  pos++;
  if (!is_token_value(tokens[pos], "(", "paren")) {
    toks[0].compiler.throw_error(
      "Expected '(' after function name",
      tokens[pos] ?? toks[0],
    );
  }

  pos++;
  let args = [];
  while (pos < tokens.length && !is_token_value(tokens[pos], ")", "paren")) {
    let { expr, pos: pos_ } = await slice_expression(tokens.slice(pos));
    if (!expr.length) {
      toks[0].compiler.throw_error(
        "Expected an argument or ')' in function call",
        tokens[pos],
      );
    }
    pos += pos_;
    args.push(expr);

    if (is_token_value(tokens[pos], ",", "separator")) {
      pos++;
    } else if (!is_token_value(tokens[pos], ")", "paren")) {
      if (!tokens[pos]) {
        toks[0].compiler.throw_error(
          "Unclosed function call: expected ')'",
          toks[0],
        );
      }
      toks[0].compiler.throw_error(
        "Expected ',' or ')' after function argument",
        tokens[pos],
      );
    }
  }
  if (!is_token_value(tokens[pos], ")", "paren")) {
    toks[0].compiler.throw_error(
      "Unclosed function call: expected ')'",
      toks[0],
    );
  }

  pos++;
  // process.exit()
  return {
    packed: pack_token([toks[0], args], "call"),
    pos,
  };
};

const is_valid_equation = (expr) => {
  let curr = expr[0];
  let compiler = curr.compiler;

  for (let e = 1; e < expr.length; e++) {
    let ex = expr[e];
    let prev = expr[e - 1];

    if (
      compiler.expr_types.includes(ex.type) &&
      compiler.expr_types.includes(prev.type)
    ) {
      return "dotted";
    }
  }

  return "expr";
};

const determine_type = (expr) => {
  if (expr.length <= 0) return "expr";

  return is_valid_equation(expr);
};

const handle_square = async (tokens, options) => {
  options = options || {};
  let pos = 1;

  let { expr, pos: pos_ } = await slice_expression(tokens.slice(pos));
  pos += pos_;

  if (!is_token_value(tokens[pos], "]", "paren")) {
    tokens[0].compiler.throw_error(
      "Unclosed array: expected ']'",
      tokens[0],
    );
  }
  pos++;

  return { packed: pack_token(expr, determine_type(expr)), pos };
};

const handle_dot = async(tokens) => {
  let pos = 0;
  let toks = [tokens[pos]];
  let compiler = toks[0].compiler,
    prev_dot;

  pos++;
  while (pos < tokens.length) {
    let tok = tokens[pos],
      recent_tok = toks.slice(-1)[0];

    let is_dot = is_token_value(tok, ".", "separator");
    if (is_dot && prev_dot) break;

    if (is_dot) {
      prev_dot = true;
      pos++;
    } else if (is_token_value(tok, "[", "paren")) {
      let { packed, pos: pos_ } = await handle_square(tokens.slice(pos));
      pos += pos_;
      toks.push(packed);
      prev_dot = false;
    } else if (is_token_value(tok, "(", "paren")) {
      let { packed, pos: pos_ } = await handle_call([
        recent_tok,
        ...tokens.slice(pos),
      ]);
      pos += pos_ - 1;

      toks.splice(-1, 1, packed);
      prev_dot = false;
    } else if (compiler.expr_types.includes(tok.type) && prev_dot) {
      toks.push(tok);
      pos++;
      prev_dot = false;
    } else break;
  }

  return { packed: pack_token(toks, "dotted"), pos };
};

const parse_composite_datatype = async (tokens) => {
  let object = await objectify(tokens[0]);

  let res = await object.greedy(tokens.slice(1));

  return { pos: res.pos, object };
};

const slice_expression = async(tokens, options) => {
  options = options || {};
  let { limit, no_assign } = options;
  limit = Number(limit);

  let expr = [],
    pos = 0;

  let { chaining } = options;

  if (
    tokens.length &&
    (tokens[pos].compiler.expr_types.includes(tokens[pos].type) ||
      is_token_value(tokens[pos], "[", "paren") ||
      is_token_value(tokens[pos], "{", "paren") ||
      is_token_value(tokens[pos], "<", "operator") ||
      is_token_value(tokens[pos], "(", "paren"))
  ) {
    let tok = tokens[pos];
    if (is_token_value(tok, "<", "operator")) {
      if (is_token_value(tokens[pos + 1], "/", "operator")) {
        return { expr, pos: 0 };
      }
      tok = await objectify(tok);
      pos++;
      let res = await tok.greedy(tokens.slice(pos));
      pos += res.pos - 1;
    } else if (
      is_token_value(tok, "[", "paren") ||
      is_token_value(tok, "{", "paren")
    ) {
      tok = await parse_composite_datatype(tokens);
      pos += tok.pos;
      tok = tok.object;
    } else if (is_token_value(tok, "(", "paren")) {
      pos++;
      let res = await slice_expression(tokens.slice(pos));
      pos += res.pos;
      if (!is_token_value(tokens[pos], ")", "paren")) {
        tok.compiler.throw_error(`Unpaired parenthesis`, tok);
      }
      tok = pack_token(res.expr, "expr");
    } else {
      if (tok.compiler.datatypes.includes(tok.type) && !chaining) {
        let nx_tok = tokens[pos + 1];

        if (is_token_value(nx_tok, "[", "paren")) {
          let { packed, pos: pos_ } = await handle_square([...tokens.slice(pos + 1)]);
          tok = pack_token([tok, packed], "dotted");

          pos += pos_;
        }
      }
    }
    expr.push(tok);
  } else {
    return { expr, pos };
  }

  let compiler = tokens[0].compiler;
  pos++;

  while (true) {
    let token = tokens[pos],
      recent_tok = expr.slice(-1)[0];

    if (!token) break;

    if (token.type === "operator") {
      if (!isNaN(limit)) {
        if (expr.length >= limit) {
          break;
        }
      }

      if (is_token_value(token, "<", "operator")) {
        if (is_token_value(tokens[pos + 1], "/", "operator")) {
          if (compiler.datatypes.includes(recent_tok.type)) pos--;

          break;
        } else {
          let next = tokens[pos + 1];
          if (next && next.type === "variable") {
            // enforcing titlecase component names.
            if (next.value[0] === next.value[0].toUpperCase()) {
              // meaning, its jsx syntax maybe close together, and not with space.
              if (next.col - 1 === token.col) {
                if (compiler.datatypes.includes(recent_tok.type)) pos--;
                break;
              }
            }
          }
        }
      }
      if (compiler.expr_types.includes(recent_tok.type) && !chaining) {
        if (no_assign && is_token_value(token, "=", "operator")) break;

        expr.push(token);
        pos++;
      } else break;
    } else {
      if (token.type === "paren") {
        if (token.value === "{" && recent_tok.type === "operator") {
          let res = await parse_composite_datatype(tokens.slice(pos));
          pos += res.pos;
          expr.push(res.object);
        } else if (token.value === "[") {
          if (recent_tok.type === "operator") {
            let { pos: pos_, object } = await parse_composite_datatype(
              tokens.slice(pos)
            );
            expr.push(object);
            pos += pos_;
          } else {
            let { packed, pos: pos_ } = await handle_square(tokens.slice(pos));

            if (compiler.expr_types.includes(recent_tok.type)) {
              expr.splice(-1, 1, pack_token([recent_tok, packed], "dotted"));
            } else expr.push(packed);
            pos += pos_;
          }
        } else if (token.value === "(") {
          if (recent_tok.type === "operator") {
            let res = await slice_expression(tokens.slice(pos + 1));
            pos += res.pos + 1;
            if (!is_token_value(tokens[pos], ")", "paren"))
              compiler.throw_error(`Unpaired parenthesis`, token);
            pos++;
            expr.push(pack_token(res.expr, "expr"));
          } else {
            let { packed, pos: pos_ } = await handle_call([
              recent_tok,
              ...tokens.slice(pos),
            ]);
            expr.splice(-1, 1, packed);
            pos += pos_  - 1;
            if (is_token_value(tokens[pos-1], '}', 'paren')){
              pos += 1
            }
          }
        } else break;
      } else if (is_token_value(token, ".", "separator")) {
        let pck =
          recent_tok.type === "packed_token" && recent_tok.reas !== "call";
        let { packed, pos: pos_ } = await handle_dot(
          pck ? tokens.slice(pos + 1) : [recent_tok, ...tokens.slice(pos)]
        );
        if (pck) {
          recent_tok.tokens.push(...packed.tokens);
        } else expr.splice(-1, 1, packed);

        pos += pos_ - (pck ? -1 : 1);
      } else if (compiler.expr_types.includes(token.type)) {
        if (recent_tok.type === "operator") {
          let { expr: expr_, pos: pos_ } = await slice_expression(tokens.slice(pos), {
            chaining: true,
          });

          if (expr_.length > 1) {
            compiler.throw_error("Expected an operator between expressions", token);
          }
          expr.push(...expr_);

          pos += pos_;
        } else break;
      } else break;
    }
  }

  if (is_valid_equation(expr) !== "expr") {
    expr = [pack_token(expr, "dotted")];
  }

  return { expr, pos };
};

const has_op = (tokens, op) => {
  let e = false;
  
  for (let t = 0; t < tokens.length; t++) {
    let tok = tokens[t];
    if (!tok.greedy && is_token_value(tok, op, "operator")) {
      e = t;
      return e;
    }
  }
  return e;
};

const resolve_expression = async (tokens, options) => {
  options = options || {};
  let opcode;

  if (!tokens) return;
  if (!tokens.length) return;

  if (tokens.length === 1) {
    opcode = await objectify(tokens[0], { ...options });
  } else {
    if (is_token_value(tokens[1], "=", "operator")) {
      opcode = await objectify(tokens[0]);
      if (options.args) opcode.args = true;

      opcode.assignment = await resolve_expression(tokens.slice(2), { expr: true });
    } else {
      let op_precedence = tokens[0].compiler.op_precedence;
      
      while (tokens.length > 1) {
        const previous_length = tokens.length;
        for (let i = 0; i < op_precedence.length; i++) {
          let op = op_precedence[i];
          let e = has_op(tokens, op);

          while (e !== false) {
            let op_tok = tokens[e];
            if (!tokens[e - 1] || !tokens[e + 1]) {
              tokens[0].compiler.throw_error(
                `Operator ${JSON.stringify(op_tok.value)} requires an operand on both sides`,
                op_tok,
              );
            }
            if (!op_tok.value.startsWith("~")) {
              opcode = new Overload(op_tok);
            } else opcode = new Operator(op_tok);
            await opcode.async_path()
            await opcode.add_operand(tokens[e - 1]);
            await opcode.add_operand(tokens[e + 1]);

            tokens.splice(e - 1, e + 2, opcode);

            e = has_op(tokens, op);
          }
        }
        if (tokens.length === previous_length) {
          tokens[0].compiler.throw_error(
            `Unexpected token ${JSON.stringify(tokens[1].value)} in expression`,
            tokens[1],
          );
        }
      }
    }
  }

  return opcode;
};

export {
  slice_expression,
  resolve_expression,
  handle_call,
  handle_dot,
  handle_square,
};
