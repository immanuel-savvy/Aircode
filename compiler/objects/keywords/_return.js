import Native from "../main/native.js";

class Return extends Native {
  constructor(token) {
    super(token);
  }

  set_func = (func) => {
    if (func.name.value === "__init__") {
      this.compiler.throw_error(
        "Initiator function cannot have a `return` statement",
        this.token,
      );
    }
    this.func = func;
  };

  greedy = async (tokens) => {
    let pos = 0;
    let res = await this.handle_expression(tokens, pos + 1, { expr: true });
    pos += res.pos;

    if (res.obj) res.obj.expr = true;

    this.output = res.obj;

    return { pos };
  };

  to_sequence = async (sequence) => {
    let output = [];

    if (this.output){
      await this.output.to_sequence(output);
    } else output.push({ type: "void", value: "void", location: this.abspath + '/voi' })

    sequence.push({
      type: "return",
      output: output[0],
    });
  };
}

export default Return;
