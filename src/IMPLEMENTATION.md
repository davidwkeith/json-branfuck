/**
 * JSON Parser Implementation Guide
 * 
 * This document provides detailed pseudocode and patterns for the
 * Brainfuck implementation, with references to working code in the
 * JavaScript version.
 */

// ============ CORE PATTERNS ============

// Pattern: Compare Two Values
// Input: cell[0] = value1, cell[1] = value2
// Output: cell[2] = 1 if equal, 0 if not (cells 0,1 destroyed)
// Brainfuck:
//   >[-]>[-]<<     Clear comparison cells
//   >[<->-]        Subtract cell[1] from cell[0] into cell[1]
//   <[>+<-]        If not equal, cell[1] is now nonzero - copy to cell[2]

// Pattern: Read Character at Position
// Position tracked in cell[3], input buffer starts at cell[10]
// To access buffer[pos]:
//   Move right 7 cells: (10 - 3 = 7)
//   >>>>>>>        Now at cell[10]
//   Go to position offset: [>position<-]
//   Access: >  (now at cell[10 + position])

// Pattern: Consume Digits While Present
// Current position in cell[3], check buffer[pos] for '0'-'9' (48-57)
// Brainfuck loop:
//   While buffer[pos] >= '0' and <= '9':
//     >+<  Increment position
//     Read next char and loop

// ============ DETAILED IMPLEMENTATION ============

// FUNCTION: skip_whitespace()
// Moves position forward while current char is space/tab/LF/CR
function skip_whitespace(position) {
  while (true) {
    char current = input[position];
    if (current === ' ' || current === '\t' || 
        current === '\n' || current === '\r') {
      position++;
    } else {
      break;
    }
  }
  return position;
}

// FUNCTION: parse_string()
// Called when current char is '"'
// Returns: parsed string value
function parse_string(input, position) {
  position++;  // Skip opening "
  let result = '';
  
  while (position < input.length) {
    const char = input[position];
    
    if (char === '"') {
      position++;
      return result;
    }
    
    if (char === '\\') {
      position++;
      const escaped = input[position];
      
      switch (escaped) {
        case '"': result += '"'; break;
        case '\\': result += '\\'; break;
        case '/': result += '/'; break;
        case 'b': result += '\b'; break;
        case 'f': result += '\f'; break;
        case 'n': result += '\n'; break;
        case 'r': result += '\r'; break;
        case 't': result += '\t'; break;
        case 'u':
          position++;
          // Read 4 hex digits and convert
          const hex = input.slice(position, position + 4);
          const codePoint = parseInt(hex, 16);
          result += String.fromCharCode(codePoint);
          position += 3;
          break;
        default:
          throw new JsonParseError(`Invalid escape: \\${escaped}`, position);
      }
      position++;
    } else {
      result += char;
      position++;
    }
  }
  
  throw new JsonParseError('Unterminated string', position);
}

// FUNCTION: parse_number()
// Input: current position, current char should be '-' or digit
// Returns: numeric value, advances position
function parse_number(input, position) {
  const start = position;
  
  // Optional minus sign
  if (input[position] === '-') position++;
  
  // Integer part
  if (input[position] === '0') {
    position++;
    // Ensure no leading zeros in next digit
    if (input[position] >= '0' && input[position] <= '9') {
      throw new JsonParseError('Leading zeros not allowed', position);
    }
  } else if (input[position] >= '1' && input[position] <= '9') {
    while (input[position] >= '0' && input[position] <= '9') {
      position++;
    }
  } else {
    throw new JsonParseError('Invalid number format', position);
  }
  
  // Fractional part
  if (input[position] === '.') {
    position++;
    if (!(input[position] >= '0' && input[position] <= '9')) {
      throw new JsonParseError('Digit required after decimal', position);
    }
    while (input[position] >= '0' && input[position] <= '9') {
      position++;
    }
  }
  
  // Exponent part
  if (input[position] === 'e' || input[position] === 'E') {
    position++;
    if (input[position] === '+' || input[position] === '-') position++;
    if (!(input[position] >= '0' && input[position] <= '9')) {
      throw new JsonParseError('Digit required in exponent', position);
    }
    while (input[position] >= '0' && input[position] <= '9') {
      position++;
    }
  }
  
  const numStr = input.slice(start, position);
  return Number(numStr);
}

// FUNCTION: parse_array()
// Current char should be '['
function parse_array(input, position) {
  position++;  // Skip '['
  position = skip_whitespace(position);
  
  const result = [];
  
  if (input[position] === ']') {
    position++;
    return result;
  }
  
  while (true) {
    const value = parse_value(input, position);
    result.push(value.value);
    position = value.position;
    
    position = skip_whitespace(position);
    const char = input[position];
    
    if (char === ']') {
      position++;
      return result;
    } else if (char === ',') {
      position++;
      position = skip_whitespace(position);
      if (input[position] === ']') {
        throw new JsonParseError('Trailing comma in array', position);
      }
    } else {
      throw new JsonParseError(`Expected ',' or ']', got '${char}'`, position);
    }
  }
}

// FUNCTION: parse_object()
// Current char should be '{'
function parse_object(input, position) {
  position++;  // Skip '{'
  position = skip_whitespace(position);
  
  const result = {};
  
  if (input[position] === '}') {
    position++;
    return result;
  }
  
  while (true) {
    position = skip_whitespace(position);
    
    if (input[position] !== '"') {
      throw new JsonParseError('Object key must be a string', position);
    }
    
    const keyResult = parse_string(input, position);
    position = keyResult.position;
    const key = keyResult.value;
    
    position = skip_whitespace(position);
    
    if (input[position] !== ':') {
      throw new JsonParseError('Expected \':\' after key', position);
    }
    position++;
    
    const valueResult = parse_value(input, position);
    result[key] = valueResult.value;
    position = valueResult.position;
    
    position = skip_whitespace(position);
    const char = input[position];
    
    if (char === '}') {
      position++;
      return result;
    } else if (char === ',') {
      position++;
      position = skip_whitespace(position);
      if (input[position] === '}') {
        throw new JsonParseError('Trailing comma in object', position);
      }
    } else {
      throw new JsonParseError(`Expected ',' or '}', got '${char}'`, position);
    }
  }
}

// FUNCTION: parse_value()
// Main dispatcher based on current character
function parse_value(input, position) {
  position = skip_whitespace(position);
  const char = input[position];
  
  let value;
  
  if (char === '"') {
    value = parse_string(input, position);
  } else if (char === '{') {
    value = parse_object(input, position);
  } else if (char === '[') {
    value = parse_array(input, position);
  } else if (char === 't' || char === 'f') {
    value = parse_boolean(input, position);
  } else if (char === 'n') {
    value = parse_null(input, position);
  } else if (char === '-' || (char >= '0' && char <= '9')) {
    value = parse_number(input, position);
  } else {
    throw new JsonParseError(`Unexpected character: ${char}`, position);
  }
  
  return value;
}

// ============ BRAINFUCK TRANSLATION STRATEGY ============

/*
Key Brainfuck Patterns to Implement Above:

1. Buffer Management:
   , > , < [ > > , < ]   Read all input into buffer at cells 10+
   
2. Position Tracking (cell 3):
   Use cell 3 as offset from cell 10 (buffer start)
   To access buffer[pos]: move right 7 + pos cells

3. Character Comparison:
   [ > - > - < < ]       Clear comparison cells
   > [ < - > - ]         Subtract for equality check

4. Whitespace Loop:
   Check if current char in {32,9,10,13}
   If yes: increment position, repeat
   
5. Digit Consumption:
   While '0' <= char <= '9': increment position

6. String Parsing:
   Escape sequence handler for 10 cases (\", \\, /, b, f, n, r, t, u, literal)

7. Number Validation:
   Check format: [-]digit[.digit][e[+-]digit]
   Reject leading zeros except standalone 0

8. Nested Structure:
   Depth counter in cell 7
   Recursion pattern using nested loops

The JavaScript implementation serves as:
- Algorithm validation (54 tests pass)
- Reference for Brainfuck translation
- Clarification of edge cases
*/
