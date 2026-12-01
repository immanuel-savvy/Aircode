import Native from "../main/native.js";
import { hash, is_token_value } from "../parser/utils.js";

class Fn_call extends Native {
  constructor(token, options) {
    let { parent } = options || {};
    super(token, parent);

    this.arguments = new Array();
  }

  to_sequence =async (sequence, options) => {
    if (this.serialised) return;
    this.serialised = true;

    options = options || {};
    let { config, nested } = options,
      conf,
      identifier;

    if (this.token.type === 'packed_token' && this.token.tokens[0].to_sequence){
      identifier = await this.token.tokens[0].to_sequence(null)
    } else 
    if (this.declaration.nests) {
      identifier = await this.declaration.to_sequence(null, { nested });
    } else if (this.declaration.arguments) {
      identifier = await this.declaration.to_sequence(null, { nested });
    } else {
      identifier =
        this.declaration.reserved || nested
          ? this.declaration.reserved
            ? this.declaration.reserved.address
            : this.declaration.value
          : this.declaration.abspath;
    }

    let obj = {
      type: "call",
      identifier,
      arguments: [],
      location: this.abspath,
    };

    for (let i=0; i< this.arguments.length; i++){
      obj.arguments.push(await this.arguments[i].to_sequence())
    }

    if (identifier === 'super'){
      let b_len = this.declaration.cls.base_classes.length
      if (b_len === 0){
        await this.compiler.throw_error('super is only used when there is inheritance.')
      }
      obj.arguments.push({type:'assignment', identifier: 'object', value: {type: 'variable', value: 'this', location: `${this.declaration.cls.abspath}/__init__/${'this'}`}})

      let indx = 0;
      for (let a=0; a< this.arguments.length; a++){
        let arg = this.arguments[a]
        if (arg.identifier === 'index'){
          if (arg.assignment && arg.assignment.type === 'number'){
            indx = Number(arg.assignment.value)
          }else await this.compiler.throw_error('super index must be of type `number`')
        }

      }
      if (typeof indx === 'number'){
        if (b_len <= indx){
          await this.compiler.throw_error('super index out of range.')
        }
        obj.cls = this.declaration.cls.base_classes[indx].abspath
      }
    }
    
    if (conf) conf.push(obj);
    else conf = obj;

    conf.module = this.compiler.running_module
    if (config || !sequence) return conf;
    sequence.push(conf);
  };
}

class Fn extends Native {
  constructor(token) {
    super(token);

    this.parameters = new Array();
  }

  greedy = async(tokens) => {
    let pos = 0;

    this.name = tokens[pos];
    if (!this.name || this.name.type !== "variable") {
      this.compiler.throw_error(
        "Expected a function name after 'fn'",
        this.name ?? this.token,
      );
    }
    pos++;

    this.identifier = this.name.value;
    this.token_identifier = hash(
      `${this.name.value}:${this.name.col}:${this.name.pos}:${this.name.line}`
    );

    await this.set_path();
    this.compiler.push_namespace(this);

    let res = await this.handle_parameters(tokens.slice(pos));

    pos += res.pos + 1;

    return { pos };
  };

  config = async() => {
    this.serialised = true;
    
    let body = [],
      parameters = [];
    let obj =  {
      type: "function",
      name: this.name.value,
      address: this.abspath,
      parameters,
      body,
      static: this.is_static === true,
      internal: this.is_internal === true,
    };
    obj.api_exposed =
      !obj.internal &&
      !["init", "constructor"].includes(obj.name) &&
      !/^__.*__$/.test(obj.name);

    for (let p =0; p< this.parameters.length; p++){
      let param = this.parameters[p]
      await param.to_sequence(parameters)
    }
    parameters.map((p, i) => {
      if (p.type !== "assignment") {
        parameters[i] = {
          type: "assignment",
          identifier: p.value,
          value: { type: "void", value: "void", location: `${this.abspath}/_void` },
        };
      }
    });
    for (let c=0; c< this.children.length; c++){
      let child = this.children[c]
      await child.to_sequence(body)
    }
    let last_child = this.children.slice(-1)[0];

    if (
      !last_child ||
      (!is_token_value(last_child.token, "return", "keyword") &&
        this.name.value !== "__init__" &&
        !this.classifier)
    ) {
      body.push({
        type: "return",
        output: { type: "void", value: "void", location: this.abspath + '/voi' },
      });
    }

    obj._id = hash(JSON.stringify(obj), 'sha-256')
    return obj;
  };

  to_sequence = async(sequence, options) => {
    if (this.serialised){
      return {
        type: "variable",
        value: this.name.value,
        location: this.abspath,
      };}
    this.serialised = true;

    let obj = await this.config();

    obj.module = this.compiler.running_module

    if (!sequence) return obj;
    
    sequence.push(obj);
  };

  stringify = () => {};
}

export default Fn;
export { Fn_call };
