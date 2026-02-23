# BF JSON Parser

An RFC 8259 JSON parser written in pure Brainfuck. A C code generator (`src/bfgen.c`) emits the ~65KB BF program (`src/json-parser.bf`) that reads JSON from stdin and echoes valid JSON to stdout, stripping insignificant whitespace.

## Requirements

- C compiler (cc/gcc/clang)
- [deadbeef](https://github.com/rdebath/Brainfuck) BF interpreter at `/tmp/bf-deadbeef`
  - 8-bit wrapping cells, no-change EOF behavior

### Building the interpreter

```sh
git clone https://github.com/rdebath/Brainfuck.git /tmp/bf-src
cc -O2 -o /tmp/bf-deadbeef /tmp/bf-src/extras/deadbeef.c
```

## Usage

```sh
# Build the code generator and emit the BF program
make gen

# Run the parser
printf '{"key": [1, true, null]}' | /tmp/bf-deadbeef src/json-parser.bf
# Output: {"key":[1,true,null]}
```

## Tests

```sh
make test       # Run all 22 tests
make test-null  # Run a single test
```

## Supported JSON

All RFC 8259 value types: strings (with `\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, `\uXXXX` escapes), numbers (integer, decimal, exponent, negative), `true`, `false`, `null`, arrays, and objects. Whitespace before/after values is consumed.

## Architecture

`src/bfgen.c` is a C program that prints BF instructions to stdout. It tracks a virtual pointer position at generation time and emits `<`/`>` to navigate a fixed cell layout:

| Cell | Name     | Purpose                        |
|------|----------|--------------------------------|
| 0    | INP      | Current input character        |
| 1    | TMP1     | Saved state for dispatch       |
| 2    | SFLAG    | Switch/match flag              |
| 3    | DISP     | Dispatch scratch               |
| 4    | STATE    | Current parser state           |
| 5    | SUB      | Sub-state (literal count, etc) |
| 6-7  | TMP2-3   | General temporaries            |
| 8    | DEPTH    | Nesting depth                  |
| 9    | FIRST    | First-element flag             |
| 10   | LTYPE    | Literal type (true/false/null) |
| 11   | HANDLED  | Handler-internal flag          |
| 15   | PUSHBACK | Pushback character             |
| 20   | RUNNING  | Main loop flag                 |
| 31+  | STACK    | Nesting return-state stack     |

The parser is an iterative state machine with 12 states. Key implementation details:

- **beginLoop/endLoop** track which cell each `[` tests so `]` returns the pointer there, preventing pointer-drift bugs across branches.
- **Clear-before-read EOF** detection: cell is zeroed before `,`, so a zero after read means EOF (required for deadbeef's no-change EOF).
- **TMP1-based dispatch**: STATE is copied to TMP1 before the dispatch sequence so handlers can modify STATE without triggering later dispatches in the same iteration.
- **stateDispatch uses TMP6**, not HANDLED, to avoid collisions with handlers that use HANDLED internally.
