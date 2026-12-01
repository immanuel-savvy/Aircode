import Native from "../main/native.js";

class Reserved_words extends Native {
  constructor(token) {
    super(token);

    this.arguments = new Array();
    this.config = this.compiler.reserved_word_configs()[this.value];
  }

  greedy = (tokens) => {
    let pos = 0;

    let res = this.handle_parameters(tokens, this.arguments);
    pos += res.pos;

    return { pos };
  };

  to_sequence = (sequence) => {
    let args = { argc: 0, argv: [] };
    let exec_obj = {
      executable: this.config.address,
      location: this.abspath,
      arguments: args,
    };

    for (let a = 0; a < this.arguments.length; a++) {
      let arg = this.arguments[a];
      arg.to_sequence(sequence, { bfrparam: true });
      let arg_obj = { position: a };

      if (arg_obj.assignment) {
        arg_obj.name = arg.identifier;
      } else arg_obj.address = arg.abspath;
      args.argv.push(arg_obj);
    }

    sequence.push(`exec ${JSON.stringify(exec_obj)}`);
  };
}

export default Reserved_words;
