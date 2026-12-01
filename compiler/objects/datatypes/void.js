import Native from "../main/native.js";

class Void extends Native {
  constructor(token, options) {
    let { parent } = options || {};
    super(token, parent);
  }

  greedy = ()=>{
    return { pos: 0}
  }

  to_sequence = async (sequence, options) => {
    if (this.serialised) return;
    options = options || {};

    if (!sequence) return await this.config();

    sequence.push(await this.config());
  };
}

export default Void;
