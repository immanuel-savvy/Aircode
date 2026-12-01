import { hash, is_token_value, objectify } from "../parser/utils.js";

class Native {
  constructor(token, parent) {
    this.parent = parent;
    this.token = token;
    this.value = this.token.value;
    this.type = token.type;
    this.compiler = token.compiler;
    this.children = new Array();
    this.parents = new Array();
  }

  async_path = async () => {
    if (!this.abspath) {
      await this.set_path();
    }
    if (!this.identifier) {
      this.identifier = hash(this.path);
    }
  };

  config = async (options) => {
    if (this.arguments || this.base_classes) {
      return await this.to_sequence(null, { config: true, ...options });
    }

    if (
      this.reserved &&
      this.compiler.datatypes.includes(this.value.toLowerCase())
    )
      this.value = this.value.toLowerCase();

    return {
      type: this.type,
      value: this.value,
      location: this.abspath,
      module: this.compiler.running_module,
    };
  };

  set_path = async (token, hsh, force) => {
    let Fn = (await import("../classes/fn.js")).default;
    let { Fn_call } = await import("../classes/fn.js");
    let Class = (await import("../classes/_class.js")).default;
    let Global = (await import("./global.js")).default;
    let Nested = (await import("../classes/nested.js")).default;

    if (this.type === "globe") {
      this.path = this.compiler.paths.slice(-1)[0];
    } else {
      let namespace;
      for (let n = this.compiler.namespaces.length - 1; n >= 0; n--) {
        namespace = this.compiler.namespaces[n];
        if (
          !(namespace instanceof Fn) &&
          !(namespace instanceof Class) &&
          !(namespace instanceof Global)
        ) {
          namespace = null;
        }
        if (namespace) break;
      }

      if (
        ["variable"].includes(this.type) &&
        !(this instanceof Nested) &&
        !(this instanceof Fn_call)
      ) {
        this.path = `${namespace.path}/${this.value}`;
      } else if (
        this.type === "keyword" &&
        ["fn", "class"].includes(this.value)
      ) {
        this.path = `${namespace.path}/${this.identifier}`;
      } else {
        if (!this.path || force) {
          let tok = token || this.token;

          let curr = namespace;

          let name_hash = `${tok.value}:${tok.line}:${tok.col}`;
          if (this.indexer) name_hash = `${name_hash}:${this.indexer}`;
          name_hash = hash(name_hash);
          this.identifier = name_hash;
          this.path = `${curr.path}/${name_hash}`;
        }

        if (token) return hsh ? hash(this.path) : this.path;
      }
    }

    if (this.parent)
      this.abspath = `${this.parent.abspath
        .split("/")
        .slice(0, -1)
        .join("/")}/${this.identifier}`;
    else this.abspath = `${this.compiler.physical_address}/${this.path}`;
  };

  handle_expression = async (tokens, options) => {
    let { slice_expression, resolve_expression } =
      await import("../parser/handle_expression.js");
    options = options || {};

    let { expr: is_expr, no_assign, limit, literal } = options;

    let { expr, pos } = await slice_expression(tokens, { no_assign, limit });

    if (!expr.length) return { pos };
    if (literal && pos === 1) return { pos: 0 };

    let obj = await resolve_expression(expr, {
      ...options,
      expr: is_expr,
      args: options.args,
    });

    if (!obj) {
      this.compiler.throw_error("Invalid expression", expr[0]);
    }
    await obj.async_path();
    return { obj, pos };
  };

  handle_parameters = async (tokens, arr, options) => {
    options = options || {};

    let {
      stopper,
      allow_eof = false,
      closing_delimiter = ")",
      list_name = "parameter list",
    } = options;
    let pos = stopper ? 0 : 1;
    let closed = false;

    while (pos < tokens.length) {
      let { pos: pos_, obj } = await this.handle_expression(
        tokens.slice(pos),
        options,
      );

      pos += pos_;
      if (obj) (arr || this.parameters).push(obj);

      if (is_token_value(tokens[pos], ",", "separator")) {
        if (!obj) {
          this.compiler.throw_error(
            "Expected an item before ',' in parameter list",
            tokens[pos],
          );
        }
        pos++;
      } else if (
        stopper
          ? await stopper(tokens[pos])
          : is_token_value(tokens[pos], ")", "paren")
      ) {
        closed = true;
        break;
      } else if (pos >= tokens.length && allow_eof) {
        closed = true;
        break;
      } else if (pos >= tokens.length) {
        break;
      } else if (
        !obj && pos_ === 0
      ) {
        this.compiler.throw_error(
          `Unexpected token ${JSON.stringify(tokens[pos]?.value ?? "")} in ${list_name}`,
          tokens[pos] ?? tokens[0],
        );
      } else {
        this.compiler.throw_error(
          `Expected ',' or '${closing_delimiter}' in ${list_name}`,
          tokens[pos] ?? tokens[0],
        );
      }
    }
    if (!closed) {
      this.compiler.throw_error(
        `Unclosed ${list_name}: expected '${closing_delimiter}'`,
        tokens[0],
      );
    }
    pos++;

    return { pos };
  };

  handle_arguments = async (tokens) => {
    let pos = 0;

    let { resolve_expression } = await import("../parser/handle_expression.js");

    while (pos < tokens.length) {
      let tok = tokens[pos];
      let r_tok = Array.isArray(tok) ? tok : [tok];

      let res = await resolve_expression(r_tok, { expr: true, args: true });

      if (!res) {
        this.compiler.throw_error("Invalid function argument", tok);
      }
      res.expr = true;
      this.arguments.push(res);
      pos++;
    }

    return { pos };
  };

  handle_call = async (tokens) => {
    let pos = 0;
    let name = tokens[pos];

    let name_obj = await this.objectify(name, { expr: true });

    let { Fn_call } = await import("../classes/fn.js");

    let obj = new Fn_call(name);
    await obj.async_path();

    obj.declaration = name_obj;

    pos++;

    let res = await obj.handle_arguments(tokens.slice(pos));
    pos += res.pos;

    return { pos, obj };
  };

  greedy = async (tokens) => {
    let pos = 0;
    if (this.compiler.datatypes.includes(this.type)) {
      let { me, pos: pos_ } = await this.nesting(tokens, pos, this);
      pos += pos_;

      let res = await this.handle_expression([this.token, ...tokens], {
        literal: true,
      });

      if (res) return res;
    }
    return { pos };
  };

  nesting = async (tokens, pos, me) => {
    let { slice_expression, resolve_expression } =
      await import("../parser/handle_expression.js");

    let tok = tokens[pos];
    if (
      is_token_value(tok, "[", "paren") ||
      is_token_value(tok, ".", "separator")
    ) {
      let { expr, pos: pos_ } = await slice_expression(
        [this.token, ...tokens],
        {
          chaining: true,
        },
      );

      if (expr.length > 1) {
        expr = [
          {
            type: "packed_token",
            reas: "dotted",
            pos: expr[0].pos,
            pos: expr[0].pos,
            line: expr[0].line,
            tokens: expr,
            compiler: this.compiler,
          },
        ];
      }

      pos += pos_ - 1;

      let obj = await resolve_expression(expr);
      me = obj;
      obj.expr = expr;
    }

    return { me, pos };
  };

  push = (obj) => {
    obj.parents.push(this);
    this.children.push(obj);

    if (this.pending_static) {
      obj.is_static = true;
      this.pending_static = false;
    }
    if (this.pending_internal) {
      obj.is_internal = true;
      this.pending_internal = false;
    }
  };

  objectify = async (token, options) => await objectify(token, options);

  add_operand = async (token) => {
    if (!token.greedy) {
      token = await objectify(token, { expr: this.token.value !== "=" });
    }
    this.operands.push(token);
  };

  voided = async (token) => {
    let Void = await import("../datatypes/void.js");
    let voi = new Void(token);
    await voi.async_path();
    return voi;
  };

  lock_sequence = () => {
    this.serialised = true;
  };
}

export default Native;
