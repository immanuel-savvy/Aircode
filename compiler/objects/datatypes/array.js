import Native from "../main/native.js";
import { hash, is_token_value } from "../parser/utils.js";

class Arr extends Native {
  constructor(token, options) {
    let { parent } = options || {};
    super(token, parent);

    this.items = [];
  }

  greedy = async (tokens) => {
    let pos = 0;

    let res = await this.handle_parameters(tokens, this.items, {
      stopper: (tok) => is_token_value(tok, "]", "paren"),
      no_assign: true,
      expr: true,
      closing_delimiter: "]",
      list_name: "array",
    });
    pos += res.pos;

    return { pos };
  };

  config = async() => {
    let obj = {
      type: this.type,
      value: [],
      location: this.abspath,
    };
    for (let i = 0; i < this.items.length; i++){
      await this.items[i].to_sequence(obj.value)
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

export default Arr;
