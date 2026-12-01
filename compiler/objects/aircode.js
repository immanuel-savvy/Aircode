import Global from "./main/global.js";
import { is_token_value, objectify } from "./parser/utils.js";
import Utils from "./utils.js";
import reserved_words from "./lists/reserves.js";
import keywords from "./lists/keywords.js";
import { ops } from "../ops.js";

let num_pattern = /^\d+(\.\d+)?$/;
// let str_pattern = /^["'][^"']*["']$/;
let var_pattern = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

class Aircode extends Utils {
  constructor(account) {
    super();

    this.keywords = keywords;
    this.reserved_words = reserved_words;
    this.datatypes = ["twain", "array", "string", "void", "number", "boolean"];
    this.expr_types = [
      ...this.datatypes,
      "variable",
      "packed_token",
      "reserved_word",
    ];
    this.op_precedence = [
      '||',
      '&&',
      "!=",
      "!",
      "<",
      ">",
      ">=",
      "<=",
      "**",
      "==",
      "*",
      "+",
      "%",
      "-",
      "/",
      "#",
    ];

    this.op_map = new Object();

    this.operators = [
      ...ops.map((op) => {
        this.op_map[op.sign] = op.name;
        return op.sign;
      }),
      "=",
      "!",
      "|",
      "&",
      "%",
    ];
    this.separators = ";:,.";
    this.parens = "}{)(][";

    this.paths = new Array();
    this.namespaces = new Array();
  }

  tokenise = async (codes) => {
    this.codes = codes;
    codes = `${codes}\n`;

    let pos = 0,
      line = 1,
      col = 1,
      tokens = new Array();

    let push_token = (value, type, options) => {
      options = options || {};
      let { col: col_, pos: pos_, line: line_ } = options;

      tokens.push({
        compiler: this,
        value,
        type,
        col: col_ || col - value.length + 1,
        line: line_ || line,
        pos: pos_ || pos - value.length,
      });
    };

    while (pos < codes.length) {
      let char = codes[pos];

      if (char === "\n") {
        line++;
        pos++;
        col = 1;
        continue;
      } else if (codes.slice(pos, pos + 2) === "\\n") {
        line++;
        pos += 2;
        col = 1;
        continue;
      } else {
        char = char.trim();
        if (!char) {
          pos++;
          col++;
          continue;
        }
      }

      if (char === "/" && codes[pos + 1] === "/") {
        pos++;
        col++;
        while (codes[pos] !== "\n" && codes.length > pos) {
          pos++;
          col++;
        }
      } else if (codes.slice(pos, pos + 3) === "###") {
        let s_col = col,
          s_pos = pos,
          s_line = line;
        pos += 3;
        col += 3;

        let sequence = "";
        while (pos < codes.length && codes.slice(pos, pos + 3) !== "###") {
          sequence += codes[pos];
          pos++;

          if (codes[pos] === "\n") {
            line++;
            col = 1;
          } else col++;
        }
        if (pos >= codes.length) {
          this.throw_error(
            "Unterminated block comment",
            { col: s_col, line: s_line, pos: s_pos },
          );
        }
        pos += 3;
        col += 3;

        push_token(sequence, "sequence", {
          col: s_col,
          pos: s_pos,
          line: s_line,
        });
      } else if (
        num_pattern.test(char) ||
        (char === "-" &&
          (/\d/.test(codes[pos + 1]) ||
            (codes[pos + 1] === "." && /\d/.test(codes[pos + 2]))))
      ) {
        const start = { col, line, pos };
        let acc = char;
        pos++;
        col++;
        while (
          num_pattern.test(codes[pos]) ||
          (codes[pos] === "." && !acc.includes(codes[pos]))
        ) {
          if (!codes[pos]) break;

          acc += codes[pos];
          pos++;
          col++;
        }
        if (acc.endsWith("."))
          this.throw_error(`Malformed number literal ${JSON.stringify(acc)}`, start);
        push_token(acc, "number");
      } else if (["'", '"'].includes(char)) {
        const quote = char;
        const start = { col, line, pos };
        let acc = "";
        pos++;
        col++;
        while (pos < codes.length && codes[pos] !== quote) {
          char = codes[pos];
          if (char === "\n") {
            this.throw_error("Unterminated string literal", start);
          }
          if (char === "\\") {
            pos++;
            col++;
            char = codes[pos];
            const escapes = {
              '"': '"',
              "'": "'",
              "\\": "\\",
              "/": "/",
              b: "\b",
              f: "\f",
              n: "\n",
              r: "\r",
              t: "\t",
            };
            if (char === "u") {
              const digits = codes.slice(pos + 1, pos + 5);
              if (!/^[\da-fA-F]{4}$/.test(digits)) {
                this.throw_error("Invalid Unicode escape in string literal", start);
              }
              acc += String.fromCharCode(parseInt(digits, 16));
              pos += 5;
              col += 5;
              continue;
            }
            if (!Object.hasOwn(escapes, char)) {
              this.throw_error("Invalid escape in string literal", start);
            }
            acc += escapes[char];
          } else {
            acc += char;
          }
          pos++;
          col++;
        }
        if (pos >= codes.length) {
          this.throw_error("Unterminated string literal", start);
        }
        pos++;
        col++;
        push_token(acc, "string", start);
      } else if (var_pattern.test(char)) {
        let acc = char;
        pos++;
        col++;
        while (codes[pos] && var_pattern.test(`${codes[pos].trim()}`)) {
          acc += codes[pos];
          pos++;
          col++;
        }

        if (acc === "else") {
          if (codes.slice(pos, pos + 3) === " if") {
            acc = "else if";
            pos += 3;
            col += 3;
          }
        }
        col--;

        let type = ["true", "false"].includes(acc)
          ? "boolean"
          : ["void", "null"].includes(acc)
          ? "void"
          : this.keywords.includes(acc)
          ? "keyword"
          : "variable";

        if (type === "variable") {
          let prev_token = tokens.slice(-1)[0];
          if (
            prev_token &&
            prev_token.type === "separator" &&
            ["."].includes(prev_token.value)
          ) {
            type = "string";
          }
        }

        push_token(acc, type);
        col++;
      } else if (this.operators.includes(char)) {
        let acc = "";
        if (codes.slice(pos, pos + 3) === "**=") {
          char = "**=";
        } else if (
          ["+", "-", "*", "/", "%", "#"].includes(char) &&
          codes[pos + 1] === "="
        ) {
          char = `${char}=`;
        } else if (char === "+" && codes[pos + 1] === "+") {
          char = "++";
        } else if (char === "=" && codes[pos + 1] === "=") {
          char = "==";
        } else if (char === "*" && codes[pos + 1] === "*") {
          char = "**";
        } else if (char === "<" && codes[pos + 1] === "=") {
          char = "<=";
        } else if (char === ">" && codes[pos + 1] === "=") {
          char = ">=";
        } else if (char === "|" && codes[pos + 1] === "|") {
          char = "||";
        } else if (char === "&" && codes[pos + 1] === "&") {
          char = "&&";
        } else if (char === "!" && codes[pos + 1] === "=") {
          char = "!=";
        }

        push_token(`${acc}${char}`, "operator");
        pos += char.length;
        col += char.length;
      } else if (this.parens.includes(char)) {
        push_token(char, "paren");
        pos++;
        col++;
      } else if (this.separators.includes(char)) {
        push_token(char, "separator");
        pos++;
        col++;
      } else {
        this.throw_error(
          `Unexpected character ${JSON.stringify(char)}`,
          { col, line, pos },
        );
      }
    }

    return tokens;
  };

  current_namespace = () => {
    return this.namespaces.slice(-1)[0];
  };

  push_namespace = (obj) => {
    this.namespaces.push(obj);
  };

  parse = async (tokens, options) => {
    let { stopper, namespace } = options || {};

    let pos = 0;
    while (pos < tokens.length) {
      let token = tokens[pos];

      if (typeof stopper === "function") {
        let res = await stopper(tokens, pos, namespace);
        if (res && res.should_break) {
          res.pos += pos;
          return res;
        }
      }
      if (is_token_value(token, ";", "separator")) {
        const closing_namespace = this.current_namespace();
        if (!closing_namespace || closing_namespace === this.global) {
          return this.throw_error("Unexpected extra semicolon", token);
        }
        if (closing_namespace?.pending_static || closing_namespace?.pending_internal) {
          return this.throw_error(
            "A class member modifier must be followed by a class member",
            token,
          );
        }
        this.namespaces.pop()
        pos++;

        continue;
      }

      let curr = namespace || this.current_namespace();
      pos++;

      if (
        is_token_value(token, "++", "operator") &&
        tokens[pos]?.type === "variable" &&
        tokens[pos].line === token.line
      ) {
        const target = await objectify(tokens[pos]);
        const update = await target.greedy(tokens.slice(pos + 1), {
          prefixIncrement: token,
        });
        pos += update.pos + 1;
        curr.push(update.obj || target);
        continue;
      }

      if (is_token_value(token, 'static', 'keyword')){
        if (!is_token_value(curr.token, 'class', 'keyword')){
          return this.throw_error("`static` keyword is only for class members", token)
        }
        if (curr.pending_static) {
          return this.throw_error("`static` modifier cannot be repeated", token)
        }
        curr.pending_static = true
        continue
      }

      if (is_token_value(token, 'internal', 'keyword')){
        if (!is_token_value(curr.token, 'class', 'keyword')){
          return this.throw_error("`internal` keyword is only for class methods", token)
        }
        if (curr.pending_internal) {
          return this.throw_error("`internal` modifier cannot be repeated", token)
        }
        curr.pending_internal = true
        continue
      }

      const class_member =
        curr?.type === "keyword" && curr.value === "class";
      const member_line = tokens
        .slice(pos)
        .filter((member) => member.line === token.line);
      if (
        class_member &&
        token.type === "variable" &&
        is_token_value(tokens[pos], ":", "separator") &&
        !member_line.some((member) =>
          is_token_value(member, "=", "operator")
        )
      ) {
        while (tokens[pos]?.line === token.line) pos += 1;
        continue;
      }

      let obj = await objectify(token);

      let res = await obj.greedy(tokens.slice(pos));
      pos += res.pos;

      if (
        is_token_value(token, "catch", "keyword") ||
        (curr.value === "if" && obj.value === "if" && obj.blocks.length)
      ) {
        continue;
      }

      curr.push(res.obj || obj);
    }
  };

  serialise = async() => {
    let sequence = new Array();
    let curr = this.current_namespace();

    await curr.to_sequence(sequence);
    return sequence;
  };

  air_parser = async (codes, path, options = {}) => {
    this.source_path = path;
    this.paths.push(path);
    this.global = new Global(this);
    await this.global.async_path()
    this.namespaces = [this.global];

    let tokens = await this.tokenise(codes);
    
    await this.parse(tokens);
    if (!path.endsWith(".airc") && this.namespaces.length > 1) {
      const unclosed_namespace = this.current_namespace();
      const namespace_type = unclosed_namespace.token?.value || "block";
      const namespace_name =
        unclosed_namespace.name?.value || unclosed_namespace.identifier;
      const label = namespace_name
        ? `${namespace_type} '${namespace_name}'`
        : namespace_type;
      this.throw_error(
        `Unclosed ${label}: expected ';' before end of file`,
        tokens.at(-1),
      );
    }

    let sequence;
    if (options.module) {
      sequence = [];
      await this.global.to_sequence(sequence);
    } else {
      sequence = await this.serialise();
    }
    this.namespaces = [this.global];
    return sequence;
  };
}

export default Aircode;
