class Utils {
  reserved_path = "language/natives/functions";

  trim_path = (path) => {
    if (!this.no_trim) {
      path = path.split(".");
      path = path.slice(0, path.length > 1 ? -1 : undefined).join("/");
    }
    return path;
  };

  resolve_path = (path) => {
    if (path.startsWith("@")) {
      path = path.split("/");
      path = `${this.account.physical_address}/${path.slice(1).join("/")}`;
    }
    return path;
  };

  reserved_word_configs = () => {
    return {
      Zero_division_error: `@/language/natives/errors/Zero_division_error_`,
      Math_error: `@/language/natives/errors/Math_error_`,
      Importation_error: `@/language/natives/errors/Importation_error_`,
      Syntax_error: `@/language/natives/errors/Syntax_error_`,
      Type_error: `@/language/natives/errors/Type_error_`,
      display: {
        address: `display`,
      },
      net: {
        address: "net",
      },
      Number: {
        address: `number`,
      },
      Boolean: {
        address: `boolean`,
      },
      String: {
        address: `string`,
      },
      Array: {
        address: `array`,
      },
      Twain: {
        address: `twain`,
      },
      twain: {
        address: `Twain`,
      },
    };
  };

  throw_error = (message, token) => {
    token = token || {};
    const detail =
      typeof message === "string"
        ? message
        : typeof message?.message === "string"
          ? message.message
          : String(message);
    const line = Number.isInteger(token.line) ? token.line : null;
    const column = Number.isInteger(token.col) ? token.col : null;
    const code = typeof message?.type === "string"
      ? message.type
      : "AIRCODE_COMPILATION_ERROR";
    const error = new SyntaxError(
      line === null || column === null
        ? detail
        : `${detail}\n\t\tat ${line}:${column}`,
    );
    error.code = code;
    error.path = this.source_path ?? null;
    error.line = line;
    error.column = column;
    error.diagnostics = [{
      code,
      message: detail,
      path: error.path,
      line,
      column,
    }];
    throw error;
  };
}

export default Utils;
