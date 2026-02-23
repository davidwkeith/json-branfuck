# JSON Parser in Brainfuck - Development Notes

## Algorithm Strategy

### Memory Layout
```
Cells 0-9: Working/temporary cells
Cell 10+: Input buffer
```

### Key Subroutines Needed
1. **Read Input** - Read all chars into buffer
2. **Skip Whitespace** - Move through space/tab/LF/CR
3. **Peek** - Get current char without advancing
4. **Advance** - Move to next position
5. **Compare Char** - Check if current == expected
6. **Parse Value** - Dispatch to correct parser based on first char
7. **Parse String** - Handle quotes and escapes (\", \\, \/, \b, \f, \n, \r, \t, \uXXXX)
8. **Parse Number** - Integer, decimal, exponent validation
9. **Parse Boolean** - true/false literals
10. **Parse Null** - null literal
11. **Parse Array** - [value, value, ...]
12. **Parse Object** - {key: value, key: value, ...}
13. **Error Handler** - Output error message + position

### Brainfuck Complexity Analysis

**Character I/O:**
- Reading a char: ,
- Writing a char: .
- To output "error": 101-114-114 = sequence of value adjustments + . for each char

**Arithmetic:**
- Increment: + (repeat N times for value N)
- Decrement: - (repeat N times)
- Optimized: [-] to zero, [>+<] to move a value, etc.

**Looping:**
- [ ... ] loops while cell is nonzero
- Typically used for decrementing counters or consuming input

### Translation Strategy for Key Operations

**Reading input stream:**
```brainfuck
,                         # Read char to cell 0
[>+<-]                   # Move to cell 1 and back for processing
```

**Whitespace check (space=32, tab=9, newline=10, carriage return=13):**
```brainfuck
# Compare with space (32)
# Use subtraction method: copy char to temp, subtract 32, if zero then space
```

**Character comparison:**
```brainfuck
# To check if cell 0 equals ASCII value N:
# Copy cell 0 to cell 1, subtract N from cell 1, check if zero
```

**String escape sequences:**
```brainfuck
# When we see \, next char tells us which escape:
# \" = 34, \\ = 92, \/ = 47, \b = 8, \f = 12, \n = 10, \r = 13, \t = 9
# For \uXXXX, read 4 hex digits and convert
```

## Key Implementation Decisions

1. **Error Reporting**: Will output position as decimal number (requires ASCII digit conversion)
2. **Object/Array Nesting**: Use a stack to track depth (alternative: recursive pattern)
3. **Value Storage**: Position/return values stored in designated cells
4. **Efficiency**: Some operations optimized with nested loops rather than naive approaches

## Testing Strategy

Before full Brainfuck implementation, the JavaScript version validates all edge cases:
- ✓ All primitive types
- ✓ Escape sequences and unicode
- ✓ Nested structures
- ✓ Whitespace handling
- ✓ Error cases with position reporting

This gives us confidence the algorithm is correct before translating to Brainfuck.
