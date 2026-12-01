import Native from "./native.js";

class Global extends Native {
  constructor(compiler) {
    super({ type: "globe", compiler });

    this.path = this.compiler.trim_path(this.compiler.paths.slice(-1)[0]);
  }

  to_sequence = async(sequence) => {
    let body = new Array();
    let conf = {
      type: "module",
      address: `${this.path}`,
      location: this.abspath,
      body,
    };
    this.compiler.running_module = this.abspath
    for (let c=0; c< this.children.length; c++){
      await this.children[c].to_sequence(body)
    }

    sequence.push(conf);
  };
}

export default Global;
