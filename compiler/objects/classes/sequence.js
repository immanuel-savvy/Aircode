import Native from "../main/native.js";

class Sequence extends Native {
  constructor(token) {
    super(token);

    this.sequence = [];
    this.parse_sequence(token.value);
  }

  parse_sequence = (sequence) => {
    sequence = sequence.split("\n");

    let asm_spawn = this.compiler.account.assembler.spawn();
    sequence = sequence.map((seq, i) => {
      seq = seq.trim();

      if (!seq) return "\n";

      let first_char = "";
      if ([">"].includes(seq[0])) {
        first_char = seq[0];
      }

      let tokens = asm_spawn.parse_tokens(seq, { inline: true });
      tokens = tokens.map((t) => {
        if (t.type === "inline_address") {
          let tok = {
            type: "variable",
            value: t.value,
            line: this.token.line + i,
            col: t.pos,
            compiler: this.compiler,
          };

          let obj = this.objectify(tok, { expr: true });

          t.value = `@/${obj.path}`;
          t.type = "address";
        } else if (["twain", "array"].includes(t.type)) {
          this.compiler.throw_error("Under implementation...", this.token);
        }

        return t.value;
      });

      return `${first_char}${tokens.join(" ")}`;
    });

    this.sequence = sequence;
  };

  to_sequence = (sequence) => {
    sequence.push(...this.sequence);
  };
}

export default Sequence;
