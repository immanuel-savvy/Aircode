class Config {
  constructor(account){
    this.account = account;
  }

  expr = async (op, left, right, location)=>{
    let conf = {type: 'nest', nests: new Array(), location}
    left = this.handle_variable(left) || await this.code(JSON.stringify(left), `${location}/${await this.account.vm.hash(left)}`)
    
    if(left.literal) left = await left.to_address()
    if (right){
      right = this.handle_variable(right) || await this.code(JSON.stringify(right), `${location}/${await this.account.vm.hash(right)}`)
      if(right.literal) right = await right.to_address()
    }
    conf.nests.push(left)
    conf.nests.push({
      type: 'call',
      identifier: `__${op}__`,
      arguments: right? [right]: [],
      location: `${location}/__${op}__`
    })

    return await this.exec(conf)
  }

  assign = async(address, value)=>{
    let conf = {type: 'assignment', identifier: address}
    value = this.handle_variable(value) || await this.code(JSON.stringify(value), address.split('/').slice(0,-1).join('/'))
    if (value.literal) value = await value.to_address()
    conf.value = value

    return await this.exec(conf)
  }

  call = async(address, args, location)=>{
    let args_ = new Array()
    let conf = {identifier: address, arguments: args_, location, type:'call'}
    for(let prop in args){
      let arg = args[prop], res = this.handle_variable(arg);
      if (!res){
        res = await this.code(JSON.stringify(arg), `${location}/${await this.account.vm.hash(arg, 'sha1')}`)
        res = await res.to_address()
      }
     
      args_.push({...res, identifier: prop})
    }

    return await this.exec(conf)
  }

  handle_variable = (str_token)=>{
    let res;
    if (typeof str_token === 'string' && str_token.startsWith('$')){
      str_token = str_token.slice(1)
      res = {
        type: 'variable',
        value: str_token.split('/').slice(-1)[0],
        location: `${this.account.chain.physical_address}/${str_token}`
      }
    }
    return res;
  }

  code = async(str, path, exec)=>{
    let sequence = this.account.compiler.air_parser(str, path)
    sequence = sequence[0].body
    if(sequence.length === 1) sequence = sequence[0]

    return exec ? await this.exec(sequence, path) : sequence;
  }

  exec = async(sequence, path) => {
    let res = await this.account.run({config: sequence, physical_address: path})

    return res;
  }
}

export default Config;