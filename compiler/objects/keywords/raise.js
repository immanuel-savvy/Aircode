import Native from "../main/native.js";

class Raise extends Native {
  constructor(token) {
    super(token);
  }

  greedy = async (tokens) => {
    let pos = 0;
    let res = await this.handle_expression(tokens, pos + 1, { expr: true });
    pos += res.pos;

    if (res.obj) res.obj.expr = true;

    this.err = res.obj;

    return { pos };
  };

  to_sequence = async (sequence) => {
    let err = [];

    this.err && await this.err.to_sequence(err);

    let obj = {
      type: "raise",
      object: err[0],
      location: this.abspath
    };
    if (!sequence) return obj;

    sequence.push(obj);
  };
}

export default Raise;
