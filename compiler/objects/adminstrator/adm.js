import Bool from "../datatypes/boolean.js";
import Native from "../main/native.js";
import { hash, is_token_value } from "../parser/utils.js";

class Adm extends Native {
  constructor(token) {
    super(token);

    this.type = "adm";
    this.props = [];
  }

  handle_props = async (tokens) => {
    let pos = 0;
    while (true) {
      let tok = tokens[pos];
      let obj = {};

      if (!tok) {
        this.compiler.throw_error(
          "Unclosed component tag: expected '>' or '/>'",
          tokens.at(-1) ?? this.token,
        );
      }
      if (is_token_value(tok, ["/", ">"], "operator")) {
        break;
      } else if (tok.type !== "variable") {
        this.compiler.throw_error("Expected a component property name", tok);
      }

      obj.name = tok;

      pos++;
      if (is_token_value(tokens[pos], "=", "operator")) {
        pos++;
        if (is_token_value(tokens[pos], "{", "paren")) {
          pos++;
          let res = await this.handle_expression(tokens.slice(pos), {
            expr: true,
          });
          pos += res.pos;
          if (!res.obj) {
            this.compiler.throw_error("Expected a component property value", tokens[pos] ?? tok);
          }
          if (!is_token_value(tokens[pos], "}", "paren")) {
            this.compiler.throw_error("Expected '}' after component property value", tokens[pos] ?? tok);
          }
          obj.value = res.obj;
          pos++;
        } else if (tokens[pos]?.type === "string") {
          obj.value = await this.objectify(tokens[pos]);
          pos++;
        } else {
          this.compiler.throw_error(
            "Expected a string or object value after '='",
            tokens[pos] ?? tok,
          );
        }
      } else obj.value = new Bool({ ...tok, type: "boolean", value: "true" });

      this.props.push(obj);

      if (is_token_value(tokens[pos], [">", "/"], "operator")) {
        break;
      }
    }

    return { pos };
  };

  stopper = async (tokens, pos) => {
    if (is_token_value(tokens[pos], "<", "operator")) {
      pos++;
      if (is_token_value(tokens[pos], "/", "operator")) {
        pos++;
        let nm = tokens[pos];
        if (nm?.type === "variable") {
          if (nm.value === this.object.value) {
            pos++;
            if (is_token_value(tokens[pos], ">", "operator")) {
              pos++;
              return { should_break: true, pos: 0 };
            }
          }
        }
      }
    }
  };

  parse_body = async (tokens) => {
    let pos = 0;
    let res = await this.compiler.parse(tokens, {
      stopper: this.stopper,
      namespace: this,
    });
    pos += res.pos;

    return { pos };
  };

  greedy = async (tokens) => {
    let pos = 0;

    let object = tokens[pos];
    if (object?.type !== "variable") {
      await this.compiler.throw_error("Invalid syntax", object);
    }
    this.object = await this.objectify(object, { expr: true });

    pos++;

    let res = await this.handle_props(tokens.slice(pos));
    pos += res.pos;

    let tok = tokens[pos];
    if (is_token_value(tok, "/", "operator")) {
      // Is single tag
      pos += 2;
    } else if (is_token_value(tok, ">", "operator")) {
      // is parent tag;
      pos++;

      let res = await this.parse_body(tokens.slice(pos));
      pos += res.pos;

      if (
        is_token_value(tokens[pos], "<", "operator") &&
        is_token_value(tokens[pos + 1], "/", "operator")
      ) {
        if (is_token_value(tokens[pos + 2], this.object.value, "variable")) {
          pos += 4;
        } else
          this.compiler.throw_error(
            `Expecting close tag - ${this.object.value}`,
            tokens[pos],
          );
      } else this.compiler.throw_error("Syntax error", tokens[pos]);
    }

    return { pos };
  };

  to_sequence = async (sequence) => {
    let props = {};
    for (let p = 0; p < this.props.length; p++) {
      let { name, value } = this.props[p];

      let prop = await this.objectify({ ...name, type: "string" });

      props[hash(name.value)] = [
        await prop.to_sequence(),
        await value.to_sequence(),
      ];
    }

    let obj = {
      type: "adm",
      name:
        this.object.type === "keyword" || this.object.where
          ? this.object.abspath
          : this.object.value,
      children: [],
      props: {
        type: "twain",
        value: props,
        location: `${this.abspath}/props`,
      },
      location: this.abspath,
    };
    for (let c = 0; c < this.children.length; c++) {
      obj.children.push(await this.children[c].to_sequence());
    }

    if (!sequence) return obj;

    sequence.push(obj);
  };
}

export default Adm;
