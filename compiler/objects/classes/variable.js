import Native from "../main/native.js";
import { is_token_value } from "../parser/utils.js";
import Overload from "./Overload.js";

class Variable extends Native {
  constructor(token) {
    super(token);

    this.identifier = this.token.value;
  }

  greedy = async(tokens, options = {}) => {
    let { pos, me } = await this.nesting(tokens, 0, this),
      is_assign,
      is_update;

    const prefixIncrement = options.prefixIncrement;
    if (!prefixIncrement && is_token_value(tokens[pos], "=", "operator")) {
      pos++;
      is_assign = true;
    } else {
      const updates = {
        "++": { operator: "+", value: "1" },
        "+=": { operator: "+" },
        "-=": { operator: "-" },
        "*=": { operator: "*" },
        "/=": { operator: "/" },
        "%=": { operator: "%" },
        "#=": { operator: "#" },
        "**=": { operator: "**" },
      };
      const updateToken = prefixIncrement || tokens[pos];
      const update = updates[updateToken?.value];
      if (update) {
        const clone_token = (token) => {
          if (Array.isArray(token)) return token.map(clone_token);
          if (!token || typeof token !== "object") return token;
          return Object.fromEntries(
            Object.entries(token).map(([key, value]) => [
              key,
              key === "compiler" ? value : clone_token(value),
            ]),
          );
        };
        let readTarget;
        if (me.expr) {
          const { resolve_expression } = await import("../parser/handle_expression.js");
          readTarget = await resolve_expression(
            me.expr.map(clone_token),
            { expr: true },
          );
        } else {
          readTarget = new Variable(clone_token(me.token));
        }
        await readTarget.async_path();
        let right;
        if (update.value) {
          const number = {
            ...updateToken,
            type: "number",
            value: update.value,
          };
          const parsed = await me.handle_expression([number], { expr: true });
          right = parsed.obj;
          if (!prefixIncrement) pos++;
        } else {
          const parsed = await me.handle_expression(tokens.slice(pos + 1), {
            expr: true,
          });
          if (!parsed.obj) {
            this.compiler.throw_error(
              `Expected a value after "${updateToken.value}"`,
              updateToken,
            );
          }
          right = parsed.obj;
          pos += parsed.pos + (prefixIncrement ? 0 : 1);
        }

        const operator = new Overload({
          ...updateToken,
          value: update.operator,
        });
        await operator.async_path();
        operator.operands = [readTarget, right];
        me.assignment = operator;
        is_update = true;
      }
    }
    if (is_update) return { pos, obj: me };

    let res;
    if (is_assign || !me.expr) {
      res = await me.handle_expression(
        is_assign ? tokens.slice(pos) : [me.token, ...tokens],
        { expr: true }
      );
    }

    if (res) {
      pos += res.pos;
      if (is_assign) {
        if (!res.obj)
          this.compiler.throw_error(`Invalid assignment operation`, this.token);

        me.assignment = res.obj;
      } else {
        me = res.obj || me;
        pos--;
      }
    }

    return { pos, obj: me };
  };

  to_sequence = async (sequence, options) => {
    options = options || {};

    if (!this.assignment) {
      if (sequence) return sequence.push(await this.config());
      return await this.config();
    }
    if (this.serialised) return await this.config();

    this.serialised = true;

    if (this.assignment) {
      let obj = {
        type: "assignment",
        identifier: this.value,
        location: this.abspath,
        value: this.assignment.parameters
          ? { type: "variable", value: this.assignment.identifier, location: this.assignment.abspath, callable: true}
          : await this.assignment.to_sequence(),
      };
      if (!sequence) return obj;
      sequence.push(obj);
    }
  };
}

export default Variable;
