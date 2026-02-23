# JSON Parser

A standards-compliant JSON parser that takes a JSON string as input and
returns the corresponding native data structure. Implements parsing from
scratch — no built-in `JSON.parse` or equivalent.

## Public API

### `parse(input: string)`

Accepts a raw JSON string. Returns the parsed native value. Throws a
`JsonParseError` with a descriptive message and the character position
if the input is malformed.

## Supported Value Types

- **Strings** — delimited by double quotes. Supports escape sequences:
  `\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, and `\uXXXX`
  (including surrogate pairs for characters outside the BMP).
- **Numbers** — integer, decimal, and exponential notation. Leading
  zeros are invalid except for `0` itself. Supports negative numbers.
- **Booleans** — the literals `true` and `false`.
- **Null** — the literal `null`.
- **Arrays** — ordered lists delimited by `[` and `]`, with
  comma-separated values. Trailing commas are invalid.
- **Objects** — unordered key/value collections delimited by `{` and
  `}`. Keys must be strings. Duplicate keys keep the last value.
  Trailing commas are invalid.

## Whitespace

Insignificant whitespace (space, tab, carriage return, newline) is
allowed before and after any structural character or value.

## Error Handling

`JsonParseError` extends the native error type and includes:
- `message` — human-readable description of the problem
- `position` — zero-based character offset where parsing failed

The parser rejects input that has trailing non-whitespace content after
the root value.

## Technology

- Pure Brainfuck, no dependencies
- No dependencies
- Single module in `src/json-parser.bf`
