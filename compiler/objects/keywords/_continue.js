import Native from "../main/native.js";

class Continue extends Native {
  constructor(token) {
    super(token);
  }

  to_sequence = (sequence) => {
    let obj = {
      type: this.value,
    };
    if (!sequence) return obj;

    sequence.push(obj);
  };
}

export default Continue;
