import path from "node:path";
import Native from "../main/native.js";
import { is_token_value } from "../parser/utils.js";

class Import extends Native {
  constructor(token) {
    super(token);

    this.identifiers = [];
  }

  resolve_path = (addr) => {
    const source_path = String(this.compiler.paths.slice(-1)[0] || "")
      .replaceAll("\\", "/")
      .replace(/^\/+/, "");
    const release = /^\.releases\/([a-f0-9]{40,64})\/(.+)$/i.exec(
      source_path,
    );
    const release_root = release
      ? `.releases/${release[1]}/`
      : "";
    const workspace_source_path = release ? release[2] : source_path;
    const source_dir = path.posix.dirname(workspace_source_path);
    const target_path = addr.startsWith("@/")
      ? addr.slice(2)
      : addr.startsWith("./") || addr.startsWith("../")
        ? path.posix.join(source_dir, addr)
        : addr;
    const resolved = path.posix.normalize(target_path);

    if (
      !resolved ||
      resolved === "." ||
      resolved === ".." ||
      resolved.startsWith("../") ||
      path.posix.isAbsolute(resolved)
    ) {
      this.compiler.throw_error("Import path must stay within the service release", this.location?.token);
    }

    return release_root ? `${release_root}${resolved}` : resolved;
  };

  greedy = async (tokens) => {
    let pos = 0;

    let { pos: pos_ } = await this.handle_parameters(tokens, this.identifiers, {
      stopper: (token) => is_token_value(token, ["from", "as"], "keyword"),
      allow_eof: true,
    });

    this.identifiers.map((i) => {
      i.where = this;
      // i.abspath = `$${i.abspath.slice(1)}`
    });

    pos += pos_;
    if (is_token_value(tokens[pos - 1], "from", "keyword")) {
      let { obj, pos: pos_ } = await this.handle_expression(tokens.slice(pos), {
        limit: 1,
      });
      pos += pos_;
      this.location = obj;
    } else {
      if (this.identifiers.length !== 1) {
        this.compiler.throw_error(
          `Invalid syntax: expected one imported identifier, received ${this.identifiers.length}`,
          tokens[pos - 1],
        );
      } else {
        this.location = this.identifiers[0];
      }
    }

    if (is_token_value(tokens[pos], "as", "keyword")) {
      pos++;

      let { obj, pos: pos_ } = await this.handle_expression(tokens.slice(pos), {
        limit: 1,
      });
      pos += pos_;
      this.group = obj;
    }

    return { pos };
  };

  to_sequence = (sequence) => {
    let obj = {
      type: 'import',
      address:
        this.location.type === "string"
          ? this.resolve_path(this.location.value)
          : this.location.value,
      identifiers: this.identifiers.map(i=>i.value),
      identifier_locations: Object.fromEntries(
        this.identifiers.map((identifier) => [
          identifier.value,
          identifier.abspath,
        ]),
      ),
      location: this.abspath
    }
    if (!sequence) return obj;

    sequence.push(obj)
  };
}

export default Import;
