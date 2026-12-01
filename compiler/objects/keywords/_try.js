import Native from "../main/native.js";
import { is_token_value } from "../parser/utils.js";

class Try extends Native {
  constructor(token) {
    super(token);

    this.block = "try";
    this.error_objs = [];
  }

  flip_polarity = () => {
    this.block = "catch";

    this.try_children = [...this.children];
    this.children = [];
  };

  catch_greed = async(tokens) => {
    let pos = 0;

    if (is_token_value(tokens[pos], "*", "operator")) {
      this.error_objs.push("*");

      pos++;
    } else if (is_token_value(tokens[pos], "(", "paren")) {
      let { pos: pos_ } = await this.handle_parameters(
        tokens.slice(pos),
        this.error_objs,
        {
          no_assign: true,
          expr: true,
        }
      );
      pos += pos_;
    } else {
      let { obj, pos: pos_ } = await this.handle_expression(tokens.slice(pos), {
        no_assign: true,
        expr: true,
      });
      pos += pos_;
      this.error_objs = [obj];
    }

    if (is_token_value(tokens[pos], "as", "keyword")) {
      pos++;
      let alias = await this.handle_expression(tokens.slice(pos), { limit: 1 });
      pos += alias.pos;
      this.alias = alias.obj;
    }

    if (!is_token_value(tokens[pos], ":", "separator")) {
      await this.compiler.throw_error(`A colon : should be here.`, tokens[pos]);
    }

    pos++;

    return { pos };
  };

  greedy = async(tokens) => {
    if (this.block === "catch") return await this.catch_greed(tokens);

    let pos = 0;
    if (!is_token_value(tokens[pos], ":", "separator"))
      await this.compiler.throw_error(`Missing colon`, this.token);

    pos++;
    this.compiler.push_namespace(this);

    return { pos };
  };

  config = async () => {
    let obj = {
      type: "trycatch",
      objects: this.error_objs.filter(o=>!!o).map((o) => {
        if (o === "*") return { address: o };

        return o.value;
      }),
      try_body: [],
      catch_body: [],
      alias: this.alias && await this.alias.config(),
      location: this.abspath,
    };

    for (let t = 0; t< this.try_children.length; t++){
      await this.try_children[t].to_sequence(obj.try_body)
    }
    for (let t = 0; t< this.children.length; t++){
      await this.children[t].to_sequence(obj.catch_body)
    }
    
    return obj;
  };

  to_sequence = async(sequence) => {
    let obj = await this.config();

    if (!sequence) return obj;

    sequence.push(obj);
  };
}

export default Try;
