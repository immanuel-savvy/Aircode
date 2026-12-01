import Native from "../main/native.js";
import { hash, is_token_value } from "../parser/utils.js";

class Twain extends Native {
  constructor(token, options) {
    let { parent } = options || {};
    super(token, parent);

    this.entries = [];
  }

  greedy = async (tokens) => {
    let pos = 0;

    let entry = [];
    while (true) {
      let res = await this.handle_expression(tokens.slice(pos), {
        no_assign: true,
        expr: !!entry.length,
      });
      pos += res.pos;
      if (!res.obj) {
        if (!entry.length && is_token_value(tokens[pos], "}", "paren")) {
          pos++;
          break;
        }
        this.compiler.throw_error(
          entry.length === 1
            ? "Expected an object property value after ':'"
            : "Expected an object property or '}'",
          tokens[pos] ?? this.token,
        );
      }

      entry.push(res.obj);

      if (entry.length === 1) {
        if (
          !["string", "number", "boolean", "void", "variable"].includes(
            res.obj.type
          )
        ) {
          this.compiler.throw_error(
            `Key_error: Unhashable twain token`,
            res.obj.token
          );
        }

        if (is_token_value(tokens[pos], ":", "separator")) {
          pos++;
        } else if (
          is_token_value(tokens[pos], ",", "separator") ||
          is_token_value(tokens[pos], "}", "paren")
        ) {
          if (res.obj.type !== "variable")
            this.compiler.throw_error("Invalid syntax", res.obj.token);

          let obj = await this.objectify(res.obj.token, { expr: true });
          entry.push(obj.assignment || await this.voided(obj.token));
        } else {
          this.compiler.throw_error(
            "Expected ':' after object property name",
            tokens[pos] ?? res.obj.token,
          );
        }
        if (entry[0].type === "variable") {
          entry[0] = await this.objectify({ ...entry[0].token, type: "string" });
        }
      }

      if (entry.length === 2) {
        this.entries.push(entry);
        entry = [];
      }

      if (!entry.length) {
        if (is_token_value(tokens[pos], "}", "paren")) {
          pos++;
          break;
        } else if (is_token_value(tokens[pos], ",", "separator")) {
          pos++;
        } else {
          this.compiler.throw_error(
            "Expected ',' or '}' after object property",
            tokens[pos] ?? this.token,
          );
        }
      }
    }

    return { pos };
  };

  config = async () => {
    let obj = {
      type: this.type,
      value: {},
      location: this.abspath,
    };

    for (let e = 0; e < this.entries.length; e++) {
      let [prop, value] = this.entries[e];

      obj.value[hash(prop.value)] = [await prop.config(), await value.to_sequence()];
    }
    obj.module = this.compiler.running_module
    return obj;
  };

  to_sequence = async (sequence, options) => {
    if (this.serialised) return;
    options = options || {};

    if (!sequence) return await this.config();

    sequence.push(await this.config());
  };
}

export default Twain;
