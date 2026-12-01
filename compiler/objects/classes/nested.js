import Native from "../main/native.js";

class Nested extends Native {
  constructor(obj) {
    super(obj);

    this.nests = new Array();
    this.getter = this.compiler.reserved_word_configs().get;
  }

  link = (obj) => {
    this.nests.push(obj);
  };

  config = async () => {
    let nests = [];
    let obj = {
      type: "nest",
      nests,
      location: this.abspath,
    };

    if (this.assignment) {
      obj.assignment = await this.assignment.to_sequence();
    }

    for (let n = 0; n < this.nests.length; n++) {
      let nst = this.nests[n];

      let res = await nst.to_sequence(null, { nested: this.nests[n - 1] });

      if (n) {
        if (res.type === "call") {
          let id = res.identifier;
          if (
            typeof res.identifier === "string" &&
            !res.identifier.includes("/")
          ) {
            if (nst.declaration.type === "variable") {
              id = await nst.declaration.to_sequence();
            } else
              id = {
                type: nst.type === "number" ? nst.type : "string",
                value: res.identifier,
                location: res.location + "___",
              };
          } else {
          }
          if (id.type === "string" && !isNaN(parseInt(id.value)))
            id.type = "number";
          let prev_nst = nests.slice(-1)[0];

          let nnst;
          if (prev_nst.type === "call") {
            nnst = nests.slice(-1);
          } else nnst = [...nests];
          res.identifier = {
            type: "nest",
            nests: [...nnst, id],
          };
          // nests .splice(0, nests.length -1)
          if (prev_nst.type === "call") {
            nests.pop();
          } else {
            nests.splice(0);
          }
        }
      }

      if (Array.isArray(res)) nests.push(...res);
      else nests.push(res);
    }
    obj.module = this.compiler.running_module;

    return obj;
  };

  to_sequence = async (sequence, options) => {
    let obj = await this.config();
    if (!sequence) return obj;
    sequence.push(obj);
  };
}

export default Nested;
