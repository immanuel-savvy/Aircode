import Native from "../main/native.js";

class Number extends Native {
  constructor(token) {
    super(token);

  }

  to_sequence = async(sequence, options) => {
    if (this.serialised) return;
    options = options || {};

    if (!sequence) return await this.config();

    sequence.push(await this.config());
  };
}

export default Number;
