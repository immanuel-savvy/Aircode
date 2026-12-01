import { parse_packed_token } from "./packed_token.js";
import { createHash } from "node:crypto";

const objectify = async (token, options) => {
  options = options || {};
  let obj;

  if (is_token_value(token, "<", "operator")) {
    let Adm = (await import("../adminstrator/adm.js")).default;

    obj = new Adm(token);
    obj.type = "twain";
  } else if (token.children) obj = token;
  else if (is_token_value(token, "[", "paren")) {
    let Arr = (await import("../datatypes/array.js")).default;

    obj = new Arr(token, options);
    obj.type = "array";
  } else if (is_token_value(token, "{", "paren")) {
    let Twain = (await import("../datatypes/twain.js")).default;

    obj = new Twain(token, options);
    obj.type = "twain";
  } else if (token.type === "packed_token") {
    obj = await parse_packed_token(token, { ...options });
  } else if (token.type === "sequence") {
    let Seq = (await import("../classes/sequence.js")).default;

    obj = new Seq(token);
  } else if (token.type === "number") {
    let Num = (await import("../datatypes/number.js")).default;
    
    obj = new Num(token, options);
  } else if (token.type === "void") {
    let Void = (await import("../datatypes/void.js")).default;

    obj = new Void(token, options);
  } else if (token.type === "boolean") {
    let Boolean = (await import("../datatypes/boolean.js")).default;

    obj = new Boolean(token, options);
  } else if (token.type === "string") {
    let Str = (await import("../datatypes/string.js")).default;

    obj = new Str(token, options);
  } else if (token.type === "variable") {
    if (["this", 'super'].includes(token.value)) {
      obj = await sort_this(token);
      if (!obj) {
        token.compiler.throw_error(
          `\`${token.value}\` variable must be used in a class scope.`,
          token
        );
      }
      obj.reserved = {address:'super'}
    } else {
      const Var = (await import("../classes/variable.js")).default;
      
      if (options.expr) {
        obj = await find(token, options);
        if (!obj) {
          let compiler = token.compiler;
          if (compiler.reserved_words.includes(token.value)) {
            obj = new Var(token);
            obj.reserved = compiler.reserved_word_configs()[token.value] || {
              address: token.value,
            };
          } else {
            compiler.throw_error(
              `Undeclared identifier: ${token.value}`,
              token
            );
          }
        }
        return obj
      } else {
        if (!obj && !options.types) obj = new Var(token);
      }
    }
  } else if (token.type === "reserved_word") {
    let Res = (await import("../classes/reserved_words.js")).default;

    obj = new Res(token);
  } else if (token.type === "keyword") {
    if (token.value === "if") {
      let If = (await import("../classes/_if.js")).default;

      obj = new If(token);

    } else if (["else", "else if"].includes(token.value)) {
      let compiler = token.compiler;
      let curr = compiler.current_namespace();
      if (curr.value !== "if") {
        compiler.throw_error("Unmatched else statement", token);
      }
      await curr.refresh_children(token);
      obj = curr;
    } else if (token.value === "for") {
      let For = (await import("../classes/_for.js")).default;

      obj = new For(token);
    } else if (token.value === "while") {
      let While = (await import("../classes/_while.js")).default;

      obj = new While(token);
    } else if (token.value === "break") {
      let Break = (await import("../keywords/_break.js")).default;

      obj = new Break(token);

      set_loop(obj, token);
    } else if (token.value === "continue") {
      let Continue = (await import("../keywords/_continue.js")).default;

      obj = new Continue(token);
      set_loop(obj, token);
    } else if (token.value === "fn") {
      let Fn = (await import("../classes/fn.js")).default;

      obj = new Fn(token);
    } else if (token.value === "return") {
      let Return = (await import("../keywords/_return.js")).default;

      obj = new Return(token);
      await set_fn(obj, token);
    } else if (token.value === "raise") {
      let Raise = (await import("../keywords/raise.js")).default;

      obj = new Raise(token);
    } else if (token.value === "class") {
      let Class = (await import("../classes/_class.js")).default;

      obj = new Class(token);
    } else if (token.value === "import") {
      let Import = (await import("../keywords/_import.js")).default;

      obj = new Import(token);
    } else if (token.value === "try") {
      let Try = (await import("../keywords/_try.js")).default;

      obj = new Try(token);
    } else if (token.value === "catch") {
      let curr_ns = token.compiler.current_namespace();
      if (!is_token_value(curr_ns.token, "try", "keyword"))
        token.compiler.throw_error(
          `Catch must be sequel to a try block`,
          token
        );

      curr_ns.flip_polarity();
      obj = curr_ns;
    }
  }
  if (!obj) {
    token.compiler.throw_error(
      `Unexpected token ${JSON.stringify(token.value)}`,
      token,
    );
  }
  await obj.async_path()

  return obj;
};

const is_token_value = (token, value, type) => {
  if (!Array.isArray(value)) value = [value];
  if (!Array.isArray(type)) type = [type];

  return token && type.includes(token.type) && value.includes(token.value);
};

let hashes = new Object();

const g_hash = (data, alg) => {
  alg = (alg || "sha256").replace(/-/g, "").toLowerCase();
  let result = createHash(alg).update(data).digest("hex");

  if (!isNaN(Number(result[0]))) result = `_${result.slice(0, -1)}`;

  return result;
};

const hash = (data, alg) => {
  let res = g_hash(data, alg || "sha-1");

  if (!alg && !isNaN(Number(res[0]))) res = `_${res.slice(0, -1)}`;

  return res;
};

const set_loop = (obj, token) => {
  let ns = obj.token.compiler.namespaces;
  for (let n = ns.length - 1; n >= 0; n--) {
    let nm = ns[n];

    if (["for", "while"].includes(nm.value)) {
      obj.loop = nm;
      return;
    }

    if (["fn", "class"].includes(nm.value)) {
      token.compiler.throw_error(`Control statement outside of a loop`, token);
    }
  }

  token.compiler.throw_error(`Control statement outside of a loop`, token);
};

const set_fn = async (obj, token) => {
  let compiler = token.compiler;
  let ns = compiler.namespaces;

  for (let n = ns.length - 1; n >= 0; n--) {
    let nm = ns[n];

    if (nm.value === "fn") {
      if (is_token_value(token, "return", "keyword")) {
        if (nm.name.value === "__init__") {
          compiler.throw_error(
            "`return` keyword shouldn't be used in an initiator method",
            token
          );
        }
      }
      await obj.set_func(nm);
      break;
    }
  }

  if (!obj.func) {
    compiler.throw_error(
      "`return` keyword must be used within a function scope.",
      token
    );
  }
};

const find = async(token, options) => {
  options = options || {};
  let { types, keywords } = options;

  let ns = token.compiler.namespaces;

  for (let n = ns.length - 1; n >= 0; n--) {
    let nm = ns[n];

    let children = [...nm.children];
    if (nm.value === "if") {
      nm.childs.map((c) => {
        children.push(...c);
      });
    }

    for (let c = 0; c < children.length; c++) {
      let ch = children[c];

      if (ch instanceof (await import("../keywords/_import.js")).default) {
        if (ch.group) {
          if (ch.group.identifier === token.value) {
            return ch;
          }
        } else {
          let fnd = ch.identifiers.find((i) => i.identifier === token.value);
          if (fnd) return fnd;
        }
      } else if (ch.alias) {
        if (ch.alias.identifier === token.value) return ch.alias;
      } else {
        if (ch.identifier === token.value) {
          if (keywords) {
            if (keywords.includes(ch.token.type)) {
              return ch;
            } else ch;
          }
          if (types) {
            if (types.includes(ch.token.value)) return ch;
          } else return ch;
        }
      }
    }

    if (["fn", "class"].includes(nm.value)) {
      for (let p = 0; p < nm.parameters.length; p++) {
        let param = nm.parameters[p];
        if (param.identifier === token.value) return param;
      }
    }
  }
};

const sort_this = async(token) => {
  let ns = token.compiler.namespaces;

  for (let n = ns.length - 1; n >= 0; n--) {
    let spc = ns[n];

    if (spc.base_classes) return await spc.instance(token);
  }
};

export { objectify, is_token_value, hash, find };
