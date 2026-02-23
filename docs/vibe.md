# Vibe Log: BF JSON Parser

Development log for a full RFC 8259 JSON parser in pure Brainfuck, built via a C code generator (`src/bfgen.c`). This captures the debugging journey across two Claude Code sessions.

---

## Prior Session: Architecture & Initial Implementation

The project started from a CodeSpeak spec (`spec/main.cs.md`) describing a standards-compliant JSON parser. A previous CoPilot attempt had failed. The approach chosen:

- **C code generator**: `src/bfgen.c` outputs pure BF. A `ptr` variable tracks the BF tape pointer at generation time, emitting `<`/`>` to navigate.
- **deadbeef interpreter**: rdebath/Brainfuck, compiled to `/tmp/bf-deadbeef`. 8-bit wrapping cells.
- **State machine**: 12 states (VALUE, STRING, NUMBER, LITERAL, ROOT_DONE, ARR_AFTER, OBJ_AFTER, OBJ_COLON, OBJ_KEY, STR_ESC, UNICODE, HALT) with an explicit nesting stack.
- **Fixed cell layout**: INP(0), TMP1(1), SFLAG(2), DISP(3), STATE(4), SUB(5), TMP2-3(6-7), DEPTH(8), FIRST(9), LTYPE(10), HANDLED(11), etc. Stack at cell 31+.

The first session wrote the initial bfgen.c and discovered two fundamental issues:

### Discovery 1: Pointer Tracking Across Branches

BF's `]` checks whatever cell the pointer is *currently* on, not the cell that `[` checked. If code inside `[...]` moves the pointer, `]` checks the wrong cell.

**Fix**: `beginLoop(cell)` / `endLoop()` helper functions that record which cell each `[` tests and ensure `]` moves the pointer back:

```c
static void beginLoop(int cell) {
    loopStack[loopSP++] = cell;
    moveTo(cell);
    emit("[");
}
static void endLoop(void) {
    int cell = loopStack[--loopSP];
    moveTo(cell);
    emit("]");
}
```

### Discovery 2: No-Change EOF

The deadbeef interpreter uses "no-change" EOF behavior --- `,` on EOF leaves the cell unchanged (does NOT set to 0). The old pattern (read, check if 0) fails because the cell retains its previous value.

**Fix**: Clear INP to 0 before reading. If still 0 after `,`, it's EOF. Works because NUL is never valid JSON:

```c
clearCell(INP);
moveTo(INP); putchar(',');
```

### Discovery 3: State Dispatch Double-Execution

When `stateDispatch(S_VALUE, stateValue)` runs and the handler changes STATE from 1 to 4, the subsequent `stateDispatch(S_LITERAL, stateLiteral2)` also matches because it reads the *current* STATE value (now 4).

**Fix**: Save STATE to TMP1 before the dispatch sequence. stateDispatch reads from TMP1 instead of STATE.

At the end of the first session, the parser output only a newline for `printf 'null'`. Debug markers showed the stateValue handler was being called, receiving 'n', but the cascading switch wasn't matching any case.

---

## This Session: Three More Bugs

### Bug 4: Cascade Bracket Interference

The cascading subtraction switch in stateValue had this structure:

```
[not "    (enter)
  [not -  (enter)
    ...
    [not n  (SKIP for 'n')
      [not t
        [not {
          DEFAULT: clear SFLAG
        ] end {
        case {: moveTo(SFLAG); [SFLAG; ...code...; ]
      ] end t
      case t: moveTo(SFLAG); [SFLAG; ...code...; ]
    ] end n    <-- matching ] for [not n
    case n: moveTo(SFLAG); [SFLAG; ...code...; ]
```

**The problem**: Each case block adds a `[...]` pair (the SFLAG check). BF's bracket matching counts *all* nested brackets. So `[not n` doesn't match `] end n` --- it matches an earlier `]` because the case-block brackets throw off the nesting count.

Confirmed by a systematic test --- a 3-level cascade with the match at the innermost level worked, but a 5-level cascade with the match at level 3 failed:

```
a (depth 3, match 3): SFLAG=0x01 PASS
b (depth 5, match 3): SFLAG=0x00 FAIL
```

**Fix**: Removed the cascade+case pattern entirely. Replaced with sequential `ifNotMatched()` / equality-test dispatch using `beginLoop`/`endLoop`. Each case is independent:

```c
ifNotMatched();
copy(INP, TMP2, TMP3); decCell(TMP2, 110); // test 'n'
setCell(TMP3, 1);
beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
beginLoop(TMP3); clearCell(TMP3);
// case code...
setCell(SFLAG, 1);
endLoop();
endLoop();
```

### Bug 5: HANDLED Cell Collision

After fixing the cascade, the parser printed 'n' infinitely. stateDispatch used HANDLED (cell 11) as its "matched state" flag:

```c
setCell(HANDLED, 1);
beginLoop(DISP); clearCell(HANDLED); ... endLoop();
beginLoop(HANDLED);  // enter if state matched
clearCell(HANDLED);
handler();           // handler sets HANDLED=1 internally!
endLoop();           // sees HANDLED=1, LOOPS BACK
```

State handlers (stateValue, stateString2, stateArrAfter2, etc.) all use HANDLED internally for their own if-not-handled dispatch. When a handler sets HANDLED=1, stateDispatch's `endLoop()` sees the nonzero cell and re-enters, calling the handler again forever.

**Fix**: stateDispatch now uses TMP6 (cell 17). stateValue uses SFLAG (cell 2) via `ifNotMatched()`. No cell collisions.

### Bug 6: Double Push for Composites

After fixing both above, 10/11 tests passed. The nested test `{"a":[1,2]}` output `{"a":[1,2]` --- missing the closing `}`.

The cause: stateValue pushed a return state when seeing `[` or `{`:

```c
pushReturnState(RET_ARR);   // pushed by stateValue for [
setCell(STATE, S_ARR_AFTER);
```

But stateArrAfter2 *also* pushed RET_ARR for each array element. This created an extra level on the nesting stack. When `]` popped, it returned to ARR_AFTER instead of OBJ_AFTER.

**Fix**: stateValue no longer pushes return states for `[` and `{`. The close-bracket handlers (`]` and `}`) call `valueComplete()` which pops the caller's return state correctly.

---

## Final State

22/22 tests passing:

```
PASS: null          PASS: true          PASS: false
PASS: 42            PASS: 0             PASS: -1
PASS: 3.14          PASS: 1e10          PASS: 2e-3
PASS: string        PASS: empty-str     PASS: escape
PASS: unicode       PASS: array         PASS: []
PASS: nested-arr    PASS: object        PASS: {}
PASS: multi-key     PASS: ws            PASS: nested
PASS: deep
```

954 lines of C generate ~65KB of Brainfuck that parses all RFC 8259 JSON value types: strings with escape sequences, numbers with decimals/exponents/negatives, literals, arrays, objects, arbitrary nesting, and whitespace stripping.

---

## Lessons

1. **BF bracket matching is global, not lexical.** You can't interleave bracket pairs from different "systems" (cascade `[`/`]` and case-block `[`/`]`). The interpreter just counts nesting depth.

2. **Cell ownership matters.** When control flow primitives (stateDispatch, ifNotHandled) use specific cells, every function they call must avoid those cells. This is the BF equivalent of register allocation.

3. **Test in isolation first.** The debug.c pattern --- reproduce the exact BF pattern in a standalone program --- found bugs that were invisible in the full 65KB program.

4. **No-change EOF is a footgun.** Many BF programs assume EOF=0. The clear-before-read pattern is essential for deadbeef and similar interpreters.
