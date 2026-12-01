import Aircode from "./aircode.js";

class Sequential extends Aircode {
  constructor(account) {
    super(account);
  }

  parse_sequence = (codes, path) => {
    path = this.trim_path(path);
    codes = `@/${path}\n${codes}\n;\n`;

    return codes;
  };
}

export default Sequential;
