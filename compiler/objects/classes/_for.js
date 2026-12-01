import Native from "../main/native.js";

class For extends Native {
  constructor(token) {
    super(token);
  }

  handle_iterator = async(tokens) => {
    let pos = 0;
    let i;
    let res;
    if (tokens[pos]?.value === "++") {
      i = await this.objectify(tokens[pos + 1]);
      res = await i.greedy(tokens.slice(pos + 2), {
        prefixIncrement: tokens[pos],
      });
      pos += res.pos + 2;
    } else {
      i = await this.objectify(tokens[pos]);
      res = await i.greedy(tokens.slice(pos + 1));
      pos += res.pos + 1;
    }

    this.compiler.current_namespace().push(i);

    return { ...res, obj: i, pos };
  };

  greedy = async(tokens) => {
    let pos = 0;

    pos++;
    let iterator = await this.handle_iterator(tokens.slice(pos));

    pos += iterator.pos;
    this.iterator = iterator.obj;
    this.iterator.lock_sequence();

    pos++;
    let condition = await this.handle_expression(tokens.slice(pos), pos + 1);

    pos += condition.pos;
    this.condition = condition.obj;

    pos++;

    let update = await this.handle_iterator(tokens.slice(pos));
    pos += update.pos;
    this.update = update.obj;
    this.update.lock_sequence();

    pos += 2;

    this.compiler.push_namespace(this);

    return { pos };
  };

  to_sequence = async (sequence) => {
    this.iterator.serialised = false;
    this.update.serialised = false;

    let obj = {
      type: "loop",
      iterator: await this.iterator.to_sequence(),
      condition: await this.condition.config(),
      update: await this.update.to_sequence(),
      body: new Array(),
      location: this.abspath,
      loop_type: "for",
    };
    for (let c=0; c< this.children.length; c++){
      await this.children[c].to_sequence(obj.body)
    }
    obj.module = this.compiler.running_module
    sequence.push(obj);
  };
}

export default For;
