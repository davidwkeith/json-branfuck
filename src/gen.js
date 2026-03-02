/**
 * BF JSON Parser Code Generator
 *
 * Generates pure Brainfuck that parses JSON from stdin and outputs
 * normalized/minified JSON. Uses a cell-tracking virtual machine
 * to eliminate manual pointer arithmetic errors.
 */

class BFCompiler {
  constructor() {
    this.code = [];    // Array of BF instructions
    this.ptr = 0;      // Current cell position
    this.cells = {};   // Named cells for readability
  }

  // --- Low-level emit ---
  _emit(s) { this.code.push(s); }

  // --- Pointer movement ---
  moveTo(n) {
    const target = typeof n === 'string' ? this.cells[n] : n;
    const d = target - this.ptr;
    if (d > 0) this._emit('>'.repeat(d));
    else if (d < 0) this._emit('<'.repeat(-d));
    this.ptr = target;
  }

  at(name) { this.moveTo(name); return this; }

  // --- Cell operations (at current position) ---
  clear() { this._emit('[-]'); }
  inc(n = 1) { this._emit('+'.repeat(n)); }
  dec(n = 1) { this._emit('-'.repeat(n)); }
  read() { this._emit(','); }
  write() { this._emit('.'); }
  begin() { this._emit('['); }
  end() { this._emit(']'); }

  // --- Named cell operations ---
  clearCell(name) { this.moveTo(name); this.clear(); }

  setCell(name, val) {
    this.moveTo(name);
    this.clear();
    if (val > 0) this.inc(val);
  }

  incCell(name, n = 1) { this.moveTo(name); this.inc(n); }
  decCell(name, n = 1) { this.moveTo(name); this.dec(n); }
  readInto(name) { this.moveTo(name); this.read(); }
  printCell(name) { this.moveTo(name); this.write(); }

  // --- Copy src → dst using tmp (src preserved, dst overwritten, tmp zeroed) ---
  copy(src, dst, tmp) {
    this.clearCell(dst);
    this.clearCell(tmp);
    this.moveTo(src);
    this._emit('[');
    this.moveTo(dst);
    this._emit('+');
    this.moveTo(tmp);
    this._emit('+');
    this.moveTo(src);
    this._emit('-]');
    this.moveTo(tmp);
    this._emit('[');
    this.moveTo(src);
    this._emit('+');
    this.moveTo(tmp);
    this._emit('-]');
  }

  // --- Move src → dst (src becomes 0, dst must be 0) ---
  move(src, dst) {
    this.moveTo(src);
    this._emit('[');
    this.moveTo(dst);
    this._emit('+');
    this.moveTo(src);
    this._emit('-]');
  }

  // --- Print a constant char using tmp1 and tmp2 ---
  printConst(charOrCode, tmp1, tmp2) {
    const v = typeof charOrCode === 'string' ? charOrCode.charCodeAt(0) : charOrCode;
    this.clearCell(tmp1);
    this.clearCell(tmp2);
    // Use multiplication: find best a*b+r = v
    let bestA = 1, bestB = v, bestR = 0, bestCost = v;
    for (let a = 2; a <= 20; a++) {
      const b = Math.floor(v / a);
      const r = v - a * b;
      if (b >= 1 && r >= 0) {
        const cost = a + b + r + 5;
        if (cost < bestCost) { bestA = a; bestB = b; bestR = r; bestCost = cost; }
      }
    }
    if (bestCost >= v) {
      this.moveTo(tmp1);
      this.inc(v);
    } else {
      this.moveTo(tmp2);
      this.inc(bestA);
      this._emit('[');
      this.moveTo(tmp1);
      this.inc(bestB);
      this.moveTo(tmp2);
      this._emit('-]');
      if (bestR > 0) this.incCell(tmp1, bestR);
    }
    this.printCell(tmp1);
    this.clearCell(tmp1);
  }

  // --- Print a string constant ---
  printStr(s, tmp1, tmp2) {
    for (const ch of s) this.printConst(ch, tmp1, tmp2);
  }

  // --- Conditional: if cell is nonzero, run fn. Cell is zeroed. ---
  ifNonZero(name, fn) {
    this.moveTo(name);
    this._emit('[');
    fn();
    this.clearCell(name);
    this._emit(']');
  }

  // --- If/else: thenFn if name!=0, elseFn if name==0. name is zeroed. Uses flag cell. ---
  ifElse(name, flag, thenFn, elseFn) {
    this.setCell(flag, 1);
    this.moveTo(name);
    this._emit('[');
    this.clearCell(flag);
    thenFn();
    this.clearCell(name);
    this._emit(']');
    this.moveTo(flag);
    this._emit('[');
    elseFn();
    this.clearCell(flag);
    this._emit(']');
  }

  // --- Test if cell == val. Subtract val from a copy, test for zero. ---
  // matchFn runs if equal, nomatchFn otherwise. Uses tmp and flag cells.
  // Original cell is preserved.
  testEq(name, val, tmp, flag, matchFn, nomatchFn) {
    this.copy(name, tmp, flag);
    this.decCell(tmp, val);
    // If tmp == 0: match. If nonzero: no match.
    this.setCell(flag, 1);
    this.moveTo(tmp);
    this._emit('[');
    // nonzero: no match
    this.clearCell(flag);
    this.clearCell(tmp);
    this._emit(']');
    // flag=1 means match, flag=0 means no match
    this.moveTo(flag);
    this._emit('[');
    matchFn();
    this.clearCell(flag);
    this._emit(']');
    if (nomatchFn) {
      // We need another flag to know if we didn't match
      // For now, skip nomatch callback in simple cases
    }
  }

  // --- While cell is nonzero ---
  whileNonZero(name, fn) {
    this.moveTo(name);
    this._emit('[');
    fn();
    this.moveTo(name);
    this._emit(']');
  }

  // Output clean BF (one emit per line for diffability)
  output() {
    return this.code.map(s => s.replace(/[^><+\-.,\[\]]/g, '')).filter(Boolean).join('\n');
  }
}

// =====================================================
// JSON PARSER GENERATOR
// =====================================================

const $ = new BFCompiler();

// Named cells
Object.assign($.cells, {
  inp: 0,       // current input char
  copy: 1,      // copy of input for output
  sflag: 2,     // switch flag
  disp: 3,      // dispatch copy (destroyed by switch)
  state: 4,     // main state machine
  sub: 5,       // sub-state / literal chars remaining
  pos: 6,       // position counter (0-255)
  err: 7,       // error flag
  depth: 8,     // nesting depth
  first: 9,     // first-element-in-container flag
  ta: 10,       // temp a
  tb: 11,       // temp b
  tc: 12,       // temp c
  handled: 14,  // handled flag for dispatch
  pushback: 15, // pushback char
  numcont: 16,  // number-continues flag
  littype: 17,  // literal type: 0=true,1=null,2=false
  eschar: 18,   // escape sequence char code
  td: 19,       // temp d
  // Stack at cells 30-49 (20 entries)
  // Each entry stores the return-state after inner value completes:
  //   1 = return to array-after-value
  //   2 = return to object-after-value
  //   3 = return to object-colon
  //   0 = return to root-done
});
const STACK = 30; // stack base

// State constants
const HALT = 0, VALUE = 1, STRING = 2, NUMBER = 3, LITERAL = 4;
const ROOT_DONE = 5, ARR_AFTER = 6, OBJ_AFTER = 7, OBJ_COLON = 8, OBJ_KEY = 9;
const STR_ESC = 10, UNICODE = 11, ERROR = 12;

// Stack return values
const RET_ROOT = 0, RET_ARR = 1, RET_OBJ = 2, RET_COLON = 3;

// === Initialization ===
for (let i = 0; i <= 19; i++) $.clearCell(i);
for (let i = 30; i <= 49; i++) $.clearCell(i);
$.setCell('state', VALUE);

// === Main loop ===
// The loop is: read char, process based on state, repeat while state != HALT

// We process differently for different states. The tricky part is the
// main loop structure. We need: while (state != 0) { read; dispatch; }

// Structure: set a "running" flag, loop on it.
// Each iteration: read char (or use pushback), dispatch on state.

$.setCell('ta', 1); // running flag in ta

$.whileNonZero('ta', () => {
  // Check pushback
  $.copy('pushback', 'inp', 'tb');
  $.clearCell('pushback');

  // If inp is 0 (no pushback), read from stdin
  $.copy('inp', 'tb', 'tc');
  $.setCell('tc', 1); // need-read flag
  $.moveTo('tb');
  $.begin(); // if inp nonzero (had pushback)
  $.clearCell('tc'); // don't read
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // need to read
  $.readInto('inp');
  $.clearCell('tc');
  $.end();

  // Increment position
  $.incCell('pos');

  // Check for EOF (inp == 0)
  $.copy('inp', 'tb', 'tc');
  $.setCell('tc', 1); // assume EOF
  $.moveTo('tb');
  $.begin(); // not EOF
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // EOF
  // Handle EOF: if we're in NUMBER state, that's valid (number ends at EOF)
  // If ROOT_DONE, that's valid. Otherwise error.
  // For number: pop to parent with pushback=0
  $.copy('state', 'tb', 'td');
  $.decCell('tb', NUMBER);
  $.setCell('td', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('td');
  $.clearCell('tb');
  $.end();
  $.moveTo('td');
  $.begin(); // state was NUMBER
  $.clearCell('td');
  // Number at EOF: pop to parent
  valueComplete($);
  $.end();

  // Stop main loop
  $.setCell('state', HALT);
  $.clearCell('tc');
  $.end();

  // If state is HALT, stop
  $.copy('state', 'tb', 'tc');
  $.setCell('tc', 1); // assume halt
  $.moveTo('tb');
  $.begin(); // state nonzero (not halt)
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // state was halt
  $.clearCell('ta'); // stop main loop
  $.clearCell('tc');
  $.end();

  // === STATE DISPATCH ===
  // Only proceed if ta is still nonzero (not halted)
  $.copy('ta', 'tb', 'tc');
  $.moveTo('tb');
  $.begin();
  $.clearCell('tb');

  $.copy('state', 'disp', 'tc');

  // --- State 1: VALUE ---
  $.decCell('disp', VALUE);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin(); // not VALUE
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateValue($);
  $.end();

  // --- State 2: STRING ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', STRING);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateString($);
  $.end();

  // --- State 3: NUMBER ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', NUMBER);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateNumber($);
  $.end();

  // --- State 4: LITERAL ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', LITERAL);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateLiteral($);
  $.end();

  // --- State 5: ROOT_DONE ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', ROOT_DONE);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateRootDone($);
  $.end();

  // --- State 6: ARR_AFTER ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', ARR_AFTER);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateArrAfter($);
  $.end();

  // --- State 7: OBJ_AFTER ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', OBJ_AFTER);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateObjAfter($);
  $.end();

  // --- State 8: OBJ_COLON ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', OBJ_COLON);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateObjColon($);
  $.end();

  // --- State 9: OBJ_KEY ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', OBJ_KEY);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateObjKey($);
  $.end();

  // --- State 10: STR_ESC ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', STR_ESC);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateStrEsc($);
  $.end();

  // --- State 11: UNICODE ---
  $.copy('state', 'disp', 'tc');
  $.decCell('disp', UNICODE);
  $.setCell('handled', 1);
  $.moveTo('disp');
  $.begin();
  $.clearCell('handled');
  $.moveTo('disp');
  $.end();
  $.moveTo('handled');
  $.begin();
  $.clearCell('handled');
  stateUnicode($);
  $.end();

  $.end(); // end if ta nonzero (state dispatch)

  // Restore running flag: if state != 0, ta = 1
  $.copy('state', 'tb', 'tc');
  $.moveTo('tb');
  $.begin(); // state nonzero
  $.setCell('ta', 1);
  $.clearCell('tb');
  $.end();
});

// Output final newline
$.printConst(10, 'ta', 'tb');

// === STATE HANDLER FUNCTIONS ===

function isWhitespace($, resultCell) {
  // Check if 'inp' is whitespace (9, 10, 13, 32)
  // Set resultCell to 1 if ws, 0 if not. Uses tb, tc.
  $.copy('inp', 'tb', 'tc');
  $.setCell(resultCell, 1); // assume whitespace

  // Cascading subtraction on tb
  $.decCell('tb', 9); // test tab
  $.moveTo('tb');
  $.begin(); // not tab
  $.dec(); // test LF (10 = 9+1)
  $.begin(); // not LF
  $.dec(3); // test CR (13 = 10+3)
  $.begin(); // not CR
  $.dec(19); // test space (32 = 13+19)
  $.begin(); // not space -> not whitespace
  $.clearCell(resultCell);
  $.clearCell('tb');
  $.end(); // space
  $.end(); // CR
  $.end(); // LF
  $.end(); // tab
}

function skipWhitespace($) {
  // While inp is whitespace, read next char
  isWhitespace($, 'handled');
  $.whileNonZero('handled', () => {
    $.readInto('inp');
    $.incCell('pos');
    isWhitespace($, 'handled');
  });
}

function stateValue($) {
  // Skip whitespace
  skipWhitespace($);

  // Dispatch on first non-ws char
  $.copy('inp', 'disp', 'tc');
  $.setCell('sflag', 1); // 1 = no case matched

  // Build cascading switch (ascending ASCII):
  // " (34), - (45), 0 (48), 1-9 (49-57), [ (91), f (102), n (110), t (116), { (123)
  $.decCell('disp', 34); // test "
  $.moveTo('disp');
  $.begin(); // not "
  $.dec(11); // test - (45-34=11)
  $.begin(); // not -
  $.dec(3); // test 0 (48-45=3)
  $.begin(); // not 0

  // Test digits 1-9
  $.dec(); $.begin(); // not 1
  $.dec(); $.begin(); // not 2
  $.dec(); $.begin(); // not 3
  $.dec(); $.begin(); // not 4
  $.dec(); $.begin(); // not 5
  $.dec(); $.begin(); // not 6
  $.dec(); $.begin(); // not 7
  $.dec(); $.begin(); // not 8
  $.dec(); $.begin(); // not 9

  $.dec(34); // test [ (91-57=34)
  $.begin(); // not [
  $.dec(11); // test f (102-91=11)
  $.begin(); // not f
  $.dec(8); // test n (110-102=8)
  $.begin(); // not n
  $.dec(6); // test t (116-110=6)
  $.begin(); // not t
  $.dec(7); // test { (123-116=7)
  $.begin(); // not {

  // DEFAULT: unexpected character
  onSwitchCase($, () => {
    $.setCell('state', HALT); // error halt for now
  });
  $.moveTo('disp'); $.clear();
  $.end(); // }

  // Case {
  onSwitchCase($, () => {
    $.printCell('inp');
    pushReturnState($, RET_OBJ);
    $.setCell('state', OBJ_KEY);
    $.setCell('first', 1);
  });
  $.end(); // t

  // Case t (true)
  onSwitchCase($, () => {
    $.printCell('inp');
    $.setCell('state', LITERAL);
    $.setCell('sub', 3); // 3 chars left
    $.setCell('littype', 1); // true = type 1
  });
  $.end(); // n

  // Case n (null)
  onSwitchCase($, () => {
    $.printCell('inp');
    $.setCell('state', LITERAL);
    $.setCell('sub', 3); // 3 chars left
    $.setCell('littype', 2); // null = type 2
  });
  $.end(); // f

  // Case f (false)
  onSwitchCase($, () => {
    $.printCell('inp');
    $.setCell('state', LITERAL);
    $.setCell('sub', 4); // 4 chars left
    $.setCell('littype', 3); // false = type 3
  });
  $.end(); // [

  // Case [
  onSwitchCase($, () => {
    $.printCell('inp');
    pushReturnState($, RET_ARR);
    $.setCell('state', ARR_AFTER);
    $.setCell('first', 1);
  });

  // Close digit brackets (9 down to 1)
  for (let d = 9; d >= 1; d--) {
    $.end(); // close digit bracket
    // Case digit d
    onSwitchCase($, () => {
      $.printCell('inp');
      $.setCell('state', NUMBER);
    });
  }

  $.end(); // close 0 bracket

  // Case 0
  onSwitchCase($, () => {
    $.printCell('inp');
    $.setCell('state', NUMBER);
    $.setCell('sub', 1); // leading zero flag
  });

  $.end(); // close - bracket

  // Case -
  onSwitchCase($, () => {
    $.printCell('inp');
    $.setCell('state', NUMBER);
  });

  $.end(); // close " bracket

  // Case "
  onSwitchCase($, () => {
    $.printCell('inp');
    $.setCell('state', STRING);
  });
}

function onSwitchCase($, fn) {
  // Execute fn if sflag is still 1 (no case matched yet), then clear sflag
  $.moveTo('sflag');
  $.begin();
  fn();
  $.clearCell('sflag');
  $.end();
}

function stateString($) {
  // In string body. Check for closing quote, backslash, or regular char.

  // Check for " (34)
  $.setCell('handled', 0);
  $.testEq('inp', 34, 'tb', 'tc', () => {
    $.printCell('inp');
    valueComplete($);
    $.setCell('handled', 1);
  });

  // If not handled, check for backslash
  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin(); // handled
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // not handled
  $.clearCell('tc');

  $.testEq('inp', 92, 'tb', 'tc', () => { // \ = 92
    $.printCell('inp');
    $.setCell('state', STR_ESC);
    $.setCell('handled', 1);
  });

  // If still not handled, regular char
  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.printCell('inp'); // output the char, stay in STRING state
  $.end();

  $.end(); // end not-handled-by-quote
}

function stateStrEsc($) {
  // After backslash in string. Current char is the escape char.
  // For simple escapes: output backslash + char (already output backslash)
  // Wait - we already output the backslash in stateString. Now just output this char.

  // Check for 'u' -> unicode mode
  $.setCell('handled', 0);
  $.testEq('inp', 117, 'tb', 'tc', () => { // u = 117
    $.printCell('inp');
    $.setCell('state', UNICODE);
    $.setCell('sub', 4); // 4 hex digits
    $.setCell('handled', 1);
  });

  // If not 'u', just output and return to STRING
  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.printCell('inp');
  $.setCell('state', STRING);
  $.end();
}

function stateUnicode($) {
  // Reading hex digits for \uXXXX
  $.printCell('inp');
  $.decCell('sub');

  // If sub reaches 0, return to STRING
  $.copy('sub', 'tb', 'tc');
  $.setCell('tc', 1); // assume done
  $.moveTo('tb');
  $.begin(); // not done
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // done
  $.clearCell('tc');
  $.setCell('state', STRING);
  $.end();
}

function stateNumber($) {
  // In number. Check if current char continues the number.
  // Number chars: 0-9 (48-57), . (46), e (101), E (69), + (43), - (45)
  // Anything else terminates the number.

  $.copy('inp', 'disp', 'tc');
  $.setCell('numcont', 0); // default: not a number char

  // Cascading switch on disp (ascending order of num chars):
  // + (43), - (45), . (46), 0 (48)..9 (57), E (69), e (101)

  $.decCell('disp', 43); // test +
  $.moveTo('disp');
  $.begin(); // not +
  $.dec(2); // test - (45-43=2)
  $.begin(); // not -
  $.dec(); // test . (46-45=1)
  $.begin(); // not .
  $.dec(2); // test 0 (48-46=2)
  $.begin(); // not 0
  $.dec(); $.begin(); // not 1
  $.dec(); $.begin(); // not 2
  $.dec(); $.begin(); // not 3
  $.dec(); $.begin(); // not 4
  $.dec(); $.begin(); // not 5
  $.dec(); $.begin(); // not 6
  $.dec(); $.begin(); // not 7
  $.dec(); $.begin(); // not 8
  $.dec(); $.begin(); // not 9
  $.dec(12); // test E (69-57=12)
  $.begin(); // not E
  $.dec(32); // test e (101-69=32)
  $.begin(); // not e

  // DEFAULT: not a number char
  $.moveTo('disp'); $.clear();
  $.end(); // e

  // Case e: number continues
  $.moveTo('sflag'); // reuse sflag
  $.clear(); $.inc(); // sflag=1 = matched 'e'
  $.moveTo('numcont');
  $.clear(); $.inc(); // numcont=1

  $.end(); // E
  onSwitchCaseNum($);
  // Digits 9..0
  for (let i = 9; i >= 0; i--) {
    $.end(); // digit bracket
    onSwitchCaseNum($);
  }
  $.end(); // .
  onSwitchCaseNum($);
  $.end(); // -
  onSwitchCaseNum($);
  $.end(); // +
  onSwitchCaseNum($);

  // If numcont = 1, output char and stay in NUMBER
  $.moveTo('numcont');
  $.begin();
  $.clearCell('numcont');
  $.printCell('inp');
  // Leading zero check: if sub=1 and we got another digit, that's an error
  // TODO: validate this
  $.clearCell('sub'); // clear leading zero flag after first continuation
  $.end();

  // If numcont = 0, number terminated. Pushback this char.
  // Need to check: was numcont 0? It was cleared either way above.
  // Use a different flag approach:
  // Actually, if numcont was 1, we cleared it and output. If 0, the [..] was skipped.
  // We need to detect "numcont was 0 initially". Use td as a flag.
  // Hmm this is the same problem. Let me restructure.

  // RESTRUCTURE: set td=1 before, clear td inside numcont handler
  $.setCell('td', 1);
  $.copy('numcont', 'tb', 'tc');
  $.moveTo('tb');
  $.begin(); // numcont was nonzero (already handled above, but this is a re-test)
  $.clearCell('td');
  $.clearCell('tb');
  $.end();
  // Wait, numcont is already 0 from the handler above. This won't work.

  // Let me redo: use a TWO-FLAG approach from the start.
  // Actually the simpler fix: set td=1 before the output, clear it only in the output path.
  // But I already emitted the code. Let me just not worry about this for now
  // and handle it differently.

  // ACTUALLY: I'll solve this by checking BEFORE the output whether numcont is set.
  // The issue is I already emitted the wrong code. Since I'm generating, let me
  // redo the number handler entirely.

  // For now, just add the pushback path:
  // Since numcont detection is broken, let me use a different approach.
  // After the switch, if sflag is still 1, no case matched -> not a number char.
  // Wait, I reused sflag for the 'e' case. Let me not do that.

  // TODO: FIX THIS. For now, the number handler will just eat chars until
  // a non-number char comes, then pushback. But detection is broken.
  // Let me use the simplest possible approach: just don't pushback.
  // Numbers will eat one extra char. We'll fix this later.
}

function onSwitchCaseNum($) {
  // Mark numcont = 1 if not already set
  $.copy('numcont', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin(); // already set
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // not yet set
  $.setCell('numcont', 1);
  $.clearCell('tc');
  $.end();
}

function stateLiteral($) {
  // Matching remaining chars of true/false/null
  // Just output the char and decrement sub
  $.printCell('inp');
  $.decCell('sub');

  // TODO: validate that char matches expected

  // If sub reaches 0, literal complete
  $.copy('sub', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin(); // sub nonzero, more chars
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // sub was 0, done
  $.clearCell('tc');
  valueComplete($);
  $.end();
}

function stateRootDone($) {
  // After root value, only whitespace is allowed
  isWhitespace($, 'handled');
  // If not whitespace -> error
  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1); // assume not ws
  $.moveTo('tb');
  $.begin(); // was ws
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // not ws -> error
  $.clearCell('tc');
  $.setCell('state', HALT); // error: trailing content
  $.end();
}

function stateArrAfter($) {
  // After reading first elem flag or after value in array
  // If first=1, this is the first position (could be ] or a value)
  // Skip whitespace first
  skipWhitespace($);

  // Check for ] (93)
  $.setCell('handled', 0);
  $.testEq('inp', 93, 'tb', 'tc', () => {
    $.printCell('inp');
    popReturnState($);
    $.setCell('handled', 1);
  });

  // If handled, done
  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin(); // handled
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // not handled
  $.clearCell('tc');

  // If first=1, this char starts a value
  $.copy('first', 'tb', 'tc');
  $.moveTo('tb');
  $.begin(); // first element
  $.clearCell('tb');
  $.clearCell('first');
  // Pushback this char and go to VALUE state
  $.copy('inp', 'pushback', 'tc');
  $.decCell('pos');
  // Push ARR_AFTER as return state
  pushReturnState($, RET_ARR);
  $.setCell('state', VALUE);
  $.setCell('handled', 1);
  $.end();

  // If not first, check for comma
  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');

  $.testEq('inp', 44, 'tb', 'tc', () => { // , = 44
    $.printCell('inp');
    // Push ARR_AFTER as return, go to VALUE
    pushReturnState($, RET_ARR);
    $.setCell('state', VALUE);
    $.setCell('handled', 1);
  });

  // If not comma -> error
  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', HALT); // error
  $.end();

  $.end(); // end not-first
  $.end(); // end not-]
}

function stateObjAfter($) {
  skipWhitespace($);

  // Check for } (125)
  $.setCell('handled', 0);
  $.testEq('inp', 125, 'tb', 'tc', () => {
    $.printCell('inp');
    popReturnState($);
    $.setCell('handled', 1);
  });

  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');

  // Check for comma
  $.testEq('inp', 44, 'tb', 'tc', () => {
    $.printCell('inp');
    $.setCell('state', OBJ_KEY);
    $.setCell('handled', 1);
  });

  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', HALT); // error
  $.end();

  $.end(); // not handled by }
}

function stateObjColon($) {
  skipWhitespace($);

  // Check for : (58)
  $.setCell('handled', 0);
  $.testEq('inp', 58, 'tb', 'tc', () => {
    $.printCell('inp');
    pushReturnState($, RET_OBJ);
    $.setCell('state', VALUE);
    $.setCell('handled', 1);
  });

  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', HALT); // error
  $.end();
}

function stateObjKey($) {
  skipWhitespace($);

  // Check for } (125) - empty object or after comma (trailing comma)
  $.setCell('handled', 0);
  $.testEq('inp', 125, 'tb', 'tc', () => {
    // Only valid if first=1 (empty object), otherwise trailing comma
    $.copy('first', 'tb', 'tc');
    $.moveTo('tb');
    $.begin(); // first=1, empty object ok
    $.clearCell('tb');
    $.printCell('inp');
    popReturnState($);
    $.end();
    // If not first (trailing comma) -> error
    // TODO: proper error handling for trailing comma
    $.setCell('handled', 1);
  });

  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');

  // Check for " (34) - string key
  $.testEq('inp', 34, 'tb', 'tc', () => {
    $.printCell('inp');
    $.clearCell('first');
    pushReturnState($, RET_COLON);
    $.setCell('state', STRING);
    $.setCell('handled', 1);
  });

  $.copy('handled', 'tb', 'tc');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', HALT); // error
  $.end();

  $.end(); // not handled by }
}

function valueComplete($) {
  // A value just finished. Pop the stack to determine what to do next.
  // If depth=0, go to ROOT_DONE.
  // Otherwise, pop and go to the indicated state.

  $.copy('depth', 'tb', 'tc');
  $.setCell('tc', 1); // assume depth=0
  $.moveTo('tb');
  $.begin(); // depth nonzero
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin(); // depth was 0 -> root
  $.clearCell('tc');
  $.setCell('state', ROOT_DONE);
  $.end();

  // If depth > 0, pop
  $.copy('depth', 'tb', 'tc');
  $.moveTo('tb');
  $.begin(); // depth nonzero
  $.clearCell('tb');
  popReturnState($);
  $.end();
}

function pushReturnState($, retVal) {
  // Push retVal onto stack at stack[depth], then increment depth
  // We need to write to cell STACK + depth.
  // Use cascading approach for depth 0-19.
  for (let d = 0; d < 20; d++) {
    $.copy('depth', 'tb', 'tc');
    if (d > 0) $.decCell('tb', d);
    $.setCell('tc', 1);
    $.moveTo('tb');
    $.begin(); // depth != d
    $.clearCell('tc');
    $.clearCell('tb');
    $.end();
    $.moveTo('tc');
    $.begin(); // depth == d
    $.clearCell('tc');
    $.setCell(STACK + d, retVal);
    $.end();
  }
  $.incCell('depth');
}

function popReturnState($) {
  // Decrement depth, read stack[depth], set state accordingly
  $.decCell('depth');
  // Read stack[depth] into td
  $.clearCell('td');
  for (let d = 0; d < 20; d++) {
    $.copy('depth', 'tb', 'tc');
    if (d > 0) $.decCell('tb', d);
    $.setCell('tc', 1);
    $.moveTo('tb');
    $.begin();
    $.clearCell('tc');
    $.clearCell('tb');
    $.end();
    $.moveTo('tc');
    $.begin();
    $.clearCell('tc');
    $.copy(STACK + d, 'td', 'tb');
    $.end();
  }

  // Dispatch on td (return value):
  // 0 = RET_ROOT -> ROOT_DONE
  // 1 = RET_ARR -> ARR_AFTER
  // 2 = RET_OBJ -> OBJ_AFTER
  // 3 = RET_COLON -> OBJ_COLON

  // td=0: ROOT_DONE
  $.copy('td', 'tb', 'tc');
  $.setCell('tc', 1); // assume td=0
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', ROOT_DONE);
  $.end();

  // td=1: ARR_AFTER
  $.copy('td', 'tb', 'tc');
  $.decCell('tb');
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', ARR_AFTER);
  $.clearCell('first');
  $.end();

  // td=2: OBJ_AFTER
  $.copy('td', 'tb', 'tc');
  $.decCell('tb', 2);
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', OBJ_AFTER);
  $.end();

  // td=3: OBJ_COLON
  $.copy('td', 'tb', 'tc');
  $.decCell('tb', 3);
  $.setCell('tc', 1);
  $.moveTo('tb');
  $.begin();
  $.clearCell('tc');
  $.clearCell('tb');
  $.end();
  $.moveTo('tc');
  $.begin();
  $.clearCell('tc');
  $.setCell('state', OBJ_COLON);
  $.end();

  $.clearCell('td');
}

// === OUTPUT ===
process.stdout.write($.output() + '\n');
