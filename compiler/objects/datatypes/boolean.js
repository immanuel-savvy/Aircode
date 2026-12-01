import Native from "../main/native.js";

class Bool extends Native {
  constructor(token) {
    super(token);

    this.value = JSON.parse(this.token.value);
  }

  to_sequence = async(sequence, options) => {
    if (this.serialised) return;
    options = options || {};

    let obj = await this.config();

    if (!sequence) return obj;
    sequence.push(obj);

    this.serialised = true;
  };
}

export default Bool;
