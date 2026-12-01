import Native from "../main/native.js";
import Variable from "./variable.js";

class Class extends Native {
  constructor(token) {
    super(token);

    this.base_classes = new Array();
    this.parameters = new Array();
  }

  instance = async(token) => {
    let _instance = new Variable(token);
    await _instance.async_path()
    _instance.cls = this;

    return _instance;
  };

  greedy = async(tokens) => {
    let pos = 0;

    this.name = tokens[pos];
    if (!this.name || this.name.type !== "variable") {
      this.compiler.throw_error(
        "Expected a class name after 'class'",
        this.name ?? this.token,
      );
    }
    pos++;

    this.identifier = this.name.value;

    await this.set_path();

    this.compiler.push_namespace(this);

    if (
      tokens[pos]?.type === "separator" &&
      tokens[pos]?.value === ":"
    ) {
      pos++;
    } else {
      if (
        tokens[pos]?.type !== "paren" ||
        tokens[pos]?.value !== "("
      ) {
        this.compiler.throw_error(
          "A class header must end with ':' or declare its base classes in parentheses",
          tokens[pos] ?? this.name,
        );
      }
      let res = await this.handle_parameters(tokens.slice(pos), this.base_classes, {
        expr: true,
      });

      pos += res.pos + 1;
    }

    return { pos };
  };

  to_sequence = async (sequence) => {
    if (this.serialised){
      let res = {
        type: 'variable',
        value: this.name.value,
        location: this.abspath,
      };
      if (sequence) return sequence.push(res)
      else return res
    }

    this.serialised = true;

    let obj = {
      type: "class",
      name: this.identifier,
      address: this.abspath,
      properties: {},
      methods: {},
      class_: {properties: {}, methods: {}},
      timestamp:Date.now(),
      base_classes: [],
    };
    
    for (let b=0; b < this.base_classes.length; b++){
      await this.base_classes[b].to_sequence(obj.base_classes)
    }

    for (let c=0; c< this.children.length; c++){
      let child = this.children[c]
      if (child.parameters) {
        if(child.is_static){
          obj.class_.methods[child.name.value] = await child.to_sequence()
        }else obj.methods[child.name.value] = await child.to_sequence();
      }else if(child.type === 'variable' && child.assignment){
        if (child.is_internal) {
          await this.compiler.throw_error(
            "`internal` is only supported for class methods",
            child.token,
          );
        }
        if(child.is_static){
          obj.class_.properties[child.value] = await child.assignment.to_sequence()
        }else obj.properties[child.value] = await child.assignment.to_sequence();
      }
    }
    obj.module = this.compiler.running_module

    if(!sequence){
      return obj;
    }else sequence.push(obj);
  };
}

export default Class;
