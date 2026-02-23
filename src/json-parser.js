/**
 * JSON Parser - RFC 8259 Compliant
 * Pure implementation, no JSON.parse()
 */

class JsonParseError extends Error {
  constructor(message, position) {
    super(message);
    this.name = 'JsonParseError';
    this.position = position;
  }
}

class JsonParser {
  constructor(input) {
    this.input = input;
    this.pos = 0;
  }

  parse() {
    const value = this.parseValue();
    this.skipWhitespace();
    if (this.pos < this.input.length) {
      throw new JsonParseError(
        'Unexpected content after root value',
        this.pos
      );
    }
    return value;
  }

  parseValue() {
    this.skipWhitespace();
    const char = this.peek();

    if (char === '"') return this.parseString();
    if (char === '{') return this.parseObject();
    if (char === '[') return this.parseArray();
    if (char === 't' || char === 'f') return this.parseBoolean();
    if (char === 'n') return this.parseNull();
    if (char === '-' || (char >= '0' && char <= '9')) return this.parseNumber();

    throw new JsonParseError(
      `Unexpected character: ${char}`,
      this.pos
    );
  }

  parseString() {
    this.consume('"');
    let result = '';

    while (this.pos < this.input.length) {
      const char = this.input[this.pos];

      if (char === '"') {
        this.consume('"');
        return result;
      }

      if (char === '\\') {
        this.pos++;
        if (this.pos >= this.input.length) {
          throw new JsonParseError('Unterminated string escape', this.pos);
        }

        const escaped = this.input[this.pos];
        switch (escaped) {
          case '"': result += '"'; break;
          case '\\': result += '\\'; break;
          case '/': result += '/'; break;
          case 'b': result += '\b'; break;
          case 'f': result += '\f'; break;
          case 'n': result += '\n'; break;
          case 'r': result += '\r'; break;
          case 't': result += '\t'; break;
          case 'u': {
            this.pos++;
            const hex = this.input.slice(this.pos, this.pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              throw new JsonParseError('Invalid unicode escape', this.pos);
            }
            const codePoint = parseInt(hex, 16);
            result += String.fromCharCode(codePoint);
            this.pos += 3;
            break;
          }
          default:
            throw new JsonParseError(`Invalid escape sequence: \\${escaped}`, this.pos);
        }
        this.pos++;
      } else {
        result += char;
        this.pos++;
      }
    }

    throw new JsonParseError('Unterminated string', this.pos);
  }

  parseNumber() {
    const start = this.pos;

    // Optional minus
    if (this.peek() === '-') this.pos++;

    // Integer part
    if (this.peek() === '0') {
      this.pos++;
    } else if (this.peek() >= '1' && this.peek() <= '9') {
      while (this.peek() >= '0' && this.peek() <= '9') this.pos++;
    } else {
      throw new JsonParseError('Invalid number format', this.pos);
    }

    // Fractional part
    if (this.peek() === '.') {
      this.pos++;
      if (!(this.peek() >= '0' && this.peek() <= '9')) {
        throw new JsonParseError('Invalid number: digit required after decimal', this.pos);
      }
      while (this.peek() >= '0' && this.peek() <= '9') this.pos++;
    }

    // Exponent part
    if (this.peek() === 'e' || this.peek() === 'E') {
      this.pos++;
      if (this.peek() === '+' || this.peek() === '-') this.pos++;
      if (!(this.peek() >= '0' && this.peek() <= '9')) {
        throw new JsonParseError('Invalid number: digit required in exponent', this.pos);
      }
      while (this.peek() >= '0' && this.peek() <= '9') this.pos++;
    }

    const numStr = this.input.slice(start, this.pos);
    return Number(numStr);
  }

  parseBoolean() {
    if (this.input.slice(this.pos, this.pos + 4) === 'true') {
      this.pos += 4;
      return true;
    }
    if (this.input.slice(this.pos, this.pos + 5) === 'false') {
      this.pos += 5;
      return false;
    }
    throw new JsonParseError('Invalid boolean', this.pos);
  }

  parseNull() {
    if (this.input.slice(this.pos, this.pos + 4) === 'null') {
      this.pos += 4;
      return null;
    }
    throw new JsonParseError('Invalid null', this.pos);
  }

  parseArray() {
    this.consume('[');
    this.skipWhitespace();

    const result = [];

    if (this.peek() === ']') {
      this.consume(']');
      return result;
    }

    while (true) {
      result.push(this.parseValue());
      this.skipWhitespace();

      const char = this.peek();
      if (char === ']') {
        this.consume(']');
        return result;
      }
      if (char === ',') {
        this.consume(',');
        this.skipWhitespace();
        if (this.peek() === ']') {
          throw new JsonParseError('Trailing comma in array', this.pos);
        }
      } else {
        throw new JsonParseError(`Expected ',' or ']' in array, got: ${char}`, this.pos);
      }
    }
  }

  parseObject() {
    this.consume('{');
    this.skipWhitespace();

    const result = {};

    if (this.peek() === '}') {
      this.consume('}');
      return result;
    }

    while (true) {
      this.skipWhitespace();

      if (this.peek() !== '"') {
        throw new JsonParseError('Object key must be a string', this.pos);
      }

      const key = this.parseString();
      this.skipWhitespace();

      if (this.peek() !== ':') {
        throw new JsonParseError(`Expected ':' after object key, got: ${this.peek()}`, this.pos);
      }
      this.consume(':');

      const value = this.parseValue();
      result[key] = value;

      this.skipWhitespace();
      const char = this.peek();

      if (char === '}') {
        this.consume('}');
        return result;
      }
      if (char === ',') {
        this.consume(',');
        this.skipWhitespace();
        if (this.peek() === '}') {
          throw new JsonParseError('Trailing comma in object', this.pos);
        }
      } else {
        throw new JsonParseError(`Expected ',' or '}' in object, got: ${char}`, this.pos);
      }
    }
  }

  skipWhitespace() {
    while (this.pos < this.input.length) {
      const char = this.input[this.pos];
      if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
        this.pos++;
      } else {
        break;
      }
    }
  }

  peek() {
    return this.pos < this.input.length ? this.input[this.pos] : '';
  }

  consume(expected) {
    if (this.input[this.pos] !== expected) {
      throw new JsonParseError(
        `Expected '${expected}', got: '${this.input[this.pos]}'`,
        this.pos
      );
    }
    this.pos++;
  }
}

function parse(input) {
  return new JsonParser(input).parse();
}

export { parse, JsonParseError };
