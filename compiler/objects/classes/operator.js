import Native from "../main/native.js";

class Operator extends Native {
  constructor(token) {
    super(token);

    this.operands = new Array();

    if (!this.token.value.startsWith("~")) {
      this.compiler.throw_error(`NotStatic operator`, this.token);
    }

    this.name = this.compiler.op_map[this.token.value.slice(1)];
  }

  config = async () => {
    return {
      type: "operator",
      value: this.value,
      left: await this.operands[0].config(),
      right: this.operands[1] && await this.operands[1].config(),
      location: this.abspath,
    };
  };

  to_sequence = (sequence) => {};
}

export default Operator;
