import Native from "../main/native.js";

class While extends Native {
  constructor(token) {
    super(token);
  }

  greedy = async(tokens) => {
    let pos = 0;

    pos++;
    let condition = await this.handle_expression(tokens.slice(pos), pos + 1);
    pos += condition.pos;
    this.condition = condition.obj;

    pos += 2;

    this.compiler.push_namespace(this);

    return { pos };
  };

  to_sequence = async(sequence) => {
    let obj = {
      type: "loop",
      condition: await this.condition.to_sequence(),
      body: new Array(),
      location: this.abspath,
    };
    for (let c=0; c< this.children.length; c++){
      await this.children[c].to_sequence(obj.body)
    }

    obj.module = this.compiler.running_module
    if (!sequence) return obj;

    sequence.push(obj);
  };
}

export default While;
