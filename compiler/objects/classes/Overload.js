import Native from "../main/native.js";

class Overload extends Native {
  constructor(token) {
    super(token);

    this.name = this.compiler.op_map[this.token.value];
    this.op_name = `__${this.name}__`;
    this.operands = new Array();

    this.get_ = this.compiler.reserved_word_configs().get;
    this.call_ = this.compiler.reserved_word_configs().call;
  }

  greedy = () => {};

  config = async () => {
    return {
      type: "call",
      identifier: {
        type: 'nest',
        nests: [
          await this.operands[0].to_sequence(),
          {
            type: 'string',
            value: this.op_name,
            location: `${this.abspath}-${this.op_name}`
          }
        ],
        location: `${this.abspath}/op_id_${this.op_name}`
      },
      arguments: [await this.operands[1].to_sequence()],
      location: this.abspath,
    };
  };

  to_sequence = async(sequence) => {
    let obj = await this.config();

    if (!sequence) return obj;

    sequence.push(obj);
  };
}

export default Overload;
