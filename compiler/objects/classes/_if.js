import Bool from "../datatypes/boolean.js";
import Native from "../main/native.js";

class If extends Native {
  constructor(token) {
    super(token);

    this.childs = [];
    this.predicates = [];
    this.blocks = [];
  }

  refresh_children = async (token) => {
    this.childs.push([...this.children]);

    token.identifier = await this.set_path(token, true);

    this.blocks.push(token);
    this.children = [];
  };

  greedy = async (tokens) => {
    let pos = 0;

    let recent_block = this.blocks.slice(-1)[0];
    if (this.blocks.length && recent_block.value === "else") {
      let bool =  new Bool({ value: "true", type: "boolean", compiler: this.compiler })
      await bool.async_path()
      this.add_predicate(
       bool
      );

      pos += 1;
    } else {
      if (!this.blocks.length) {
        this.compiler.push_namespace(this);
      }
      pos++;

      let res = await this.handle_expression(tokens.slice(pos), pos);
      this.add_predicate(res.obj);

      pos += res.pos + 2;
    }

    return { pos };
  };

  add_predicate = (obj) => {
    this.predicates.push(obj);
  };

  to_sequence = async (sequence) => {
    let blocks = new Array();
    for (let p = 0; p < this.predicates.length; p++) {
      let pred = this.predicates[p];

      let obj = { predicate: await pred.config(), body: new Array() };
      let bdy = this.childs[p] || this.children;

      for (let b=0; b< bdy.length; b++){
        await bdy[b].to_sequence(obj.body)
      }
      blocks.push(obj);
    }

    let conf = {
      type: "condition",
      blocks,
      location: this.abspath,
    };

    conf.module = this.compiler.running_module
    if(sequence)
    sequence.push(conf);
  else return conf
  };
}

export default If;
