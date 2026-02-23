/*
 * BF JSON Parser Code Generator
 * Compile: cc -o bfgen src/bfgen.c
 * Run: ./bfgen > src/json-parser.bf
 *
 * Target interpreter: deadbeef (8-bit wrapping, no-change EOF)
 */
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

static int ptr = 0;

/* Named cells */
#define INP 0
#define TMP1 1
#define SFLAG 2
#define DISP 3
#define STATE 4
#define SUB 5
#define TMP2 6
#define TMP3 7
#define DEPTH 8
#define FIRST 9
#define LTYPE 10
#define HANDLED 11
#define RETVAL 12
#define TMP4 13
#define TMP5 14
#define PUSHBACK 15
#define NUMCONT 16
#define TMP6 17
#define TMP7 18
#define TMP8 19
#define RUNNING 20
#define STACK 31

/* State constants */
#define S_HALT 0
#define S_VALUE 1
#define S_STRING 2
#define S_NUMBER 3
#define S_LITERAL 4
#define S_ROOT_DONE 5
#define S_ARR_AFTER 6
#define S_OBJ_AFTER 7
#define S_OBJ_COLON 8
#define S_OBJ_KEY 9
#define S_STR_ESC 10
#define S_UNICODE 11

/* Return state values pushed to stack */
#define RET_ROOT 0
#define RET_ARR 1
#define RET_OBJ 2
#define RET_COLON 3

/* --- Basic BF primitives --- */

static void emit(const char *s) { fputs(s, stdout); }
static void moveTo(int n) {
    while (ptr < n) { putchar('>'); ptr++; }
    while (ptr > n) { putchar('<'); ptr--; }
}
static void clear(void) { emit("[-]"); }
static void clearCell(int n) { moveTo(n); clear(); }
static void inc(int n) { for(int i=0;i<n;i++) putchar('+'); }
static void dec(int n) { for(int i=0;i<n;i++) putchar('-'); }
static void setCell(int n, int v) { clearCell(n); if(v>0) inc(v); }
static void incCell(int n, int v) { moveTo(n); inc(v); }
static void decCell(int n, int v) { moveTo(n); dec(v); }
static void printCell(int n) { moveTo(n); putchar('.'); }

/* --- Loop tracking: ensures ] returns to the cell checked by [ --- */

static int loopStack[200];
static int loopSP = 0;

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

/* --- Composite operations --- */

/* Copy src -> dst using tmp. src preserved. */
static void copy(int src, int dst, int tmp) {
    clearCell(dst);
    clearCell(tmp);
    moveTo(src);
    emit("[");
    moveTo(dst); putchar('+');
    moveTo(tmp); putchar('+');
    moveTo(src); putchar('-');
    emit("]");
    moveTo(tmp);
    emit("[");
    moveTo(src); putchar('+');
    moveTo(tmp); putchar('-');
    emit("]");
}

/* Move src -> dst (src zeroed, dst must be 0) */
static void moveCell(int src, int dst) {
    moveTo(src);
    emit("[");
    moveTo(dst); putchar('+');
    moveTo(src); putchar('-');
    emit("]");
}

/* Print a constant character using tmp cells */
static void printConst(int ch, int t1, int t2) {
    clearCell(t1); clearCell(t2);
    int bestA=1, bestB=ch, bestR=0, bestCost=ch;
    for(int a=2; a<=20; a++) {
        int b = ch/a, r = ch - a*b;
        int cost = a + b + r + 5;
        if(b>=1 && r>=0 && cost < bestCost) {
            bestA=a; bestB=b; bestR=r; bestCost=cost;
        }
    }
    if(bestCost >= ch) {
        moveTo(t1); inc(ch);
    } else {
        moveTo(t2); inc(bestA);
        emit("[");
        moveTo(t1); inc(bestB);
        moveTo(t2); dec(1);
        emit("]");
        if(bestR > 0) { moveTo(t1); inc(bestR); }
    }
    printCell(t1);
    clearCell(t1);
}

/*
 * Test-equal pattern: if cell == val, run matchFn.
 * Uses tmp and flag. Cell preserved.
 * Pattern: copy cell to tmp, subtract val, set flag=1,
 * if tmp nonzero (no match) clear flag, if flag (match) run fn.
 */
static void testEq(int cell, int val, int tmp, int flag, void (*matchFn)(void)) {
    copy(cell, tmp, flag);
    decCell(tmp, val);
    setCell(flag, 1);
    beginLoop(tmp); /* nonzero: no match */
    clearCell(flag);
    clearCell(tmp);
    endLoop();
    beginLoop(flag); /* match */
    clearCell(flag);
    matchFn();
    endLoop();
}

/*
 * Test-not-equal pattern: test if cell != 0.
 * Sets flag=1 if cell is zero (inverted).
 * Uses: copy cell -> tmp (using flag as scratch), set flag=1,
 * if tmp nonzero clear flag.
 * After: flag=1 if cell was 0, flag=0 if cell was nonzero.
 * Cell preserved.
 */

/*
 * isWhitespace: Check if INP is whitespace (9,10,13,32).
 * Set resultCell to 1 if yes, 0 if no.
 * Uses cascading subtraction on TMP2 (pointer stays on TMP2 for all [ and ]).
 */
static void isWhitespace(int resultCell) {
    copy(INP, TMP2, TMP3);
    setCell(resultCell, 1);
    decCell(TMP2, 9); /* test tab */
    moveTo(TMP2);
    emit("[");  /* not tab — all cascading brackets check TMP2 */
    dec(1);     /* test LF (10) */
    emit("[");  /* not LF */
    dec(3);     /* test CR (13) */
    emit("[");  /* not CR */
    dec(19);    /* test space (32) */
    emit("[");  /* not space -> not ws */
    clearCell(resultCell);
    clearCell(TMP2);    /* TMP2=0, ptr at TMP2 */
    emit("]");  /* ptr at TMP2=0 → exit (space case) */
    emit("]");  /* CR */
    emit("]");  /* LF */
    emit("]");  /* tab */
    /* Note: all ] exit because TMP2 is 0 (either cleared or was already 0 from match) */
}

/*
 * skipWhitespace: while INP is ws, read next char.
 * Note: must clear INP before reading for no-change EOF compatibility,
 * but skipWhitespace is only called when we already have a char in INP
 * and want to skip if it's whitespace. The re-read inside the loop
 * doesn't need the clear-before-read pattern because if we're in the loop
 * we know stdin hasn't hit EOF yet (we just got a ws char).
 */
static void skipWhitespace(void) {
    isWhitespace(HANDLED);
    beginLoop(HANDLED);
    clearCell(HANDLED);
    clearCell(INP);
    moveTo(INP); putchar(',');
    isWhitespace(HANDLED);
    endLoop();
}

/* Forward declarations */
static void valueComplete(void);
static void pushReturnState(int retVal);
static void popReturnState(void);

/*
 * State handler: VALUE
 * Dispatch on first non-ws character to choose parser.
 * Uses cascading subtraction on DISP with SFLAG as handled flag.
 * The cascade [ and ] all operate on DISP (pointer stays there).
 * Case blocks: moveTo(SFLAG); emit("["); ...code...; clearCell(SFLAG); emit("]");
 * The case ] checks SFLAG=0 and exits, then the outer cascade ] checks DISP.
 * After any case executes and clears SFLAG, subsequent case blocks see SFLAG=0
 * and skip. The cascade ] all see DISP=0 (cleared in default) or SFLAG=0 and exit.
 *
 * Actually, the cascade ] are all checking whichever cell the ptr is on.
 * After a case block runs and clears SFLAG, ptr is at SFLAG. The cascade ]
 * checks SFLAG=0 → exit. Then the next case block also sees SFLAG=0 → skip.
 * This continues up the cascade. The only subtlety: the cascade ] must all
 * reach a cell that is 0 to exit properly.
 */
/*
 * isDigit: check if INP is '0'-'9'. Set resultCell=1 if digit, 0 if not.
 * Uses cascade on TMP2 (all brackets check TMP2).
 */
static void isDigit(int resultCell) {
    copy(INP, TMP2, TMP3);
    setCell(resultCell, 1);
    decCell(TMP2, 48); /* subtract '0' */
    moveTo(TMP2);
    emit("["); /* not 0 */
    dec(1); emit("["); /* not 1 */
    dec(1); emit("["); /* not 2 */
    dec(1); emit("["); /* not 3 */
    dec(1); emit("["); /* not 4 */
    dec(1); emit("["); /* not 5 */
    dec(1); emit("["); /* not 6 */
    dec(1); emit("["); /* not 7 */
    dec(1); emit("["); /* not 8 */
    dec(1); emit("["); /* not 9 */
    /* not a digit */
    clearCell(resultCell);
    clearCell(TMP2);
    emit("]"); emit("]"); emit("]"); emit("]"); emit("]");
    emit("]"); emit("]"); emit("]"); emit("]"); emit("]");
}

/*
 * ifNotMatched: pattern for "if SFLAG==0, run body".
 * Uses SFLAG as internal "matched" flag for stateValue/stateNumber dispatch.
 * IMPORTANT: uses SFLAG (not HANDLED) to avoid conflict with stateDispatch.
 * Sets TMP3=1, copies SFLAG→TMP2, if TMP2≠0 clears TMP3.
 * Then begins loop on TMP3 (enters if not yet matched).
 * Caller must call endLoop() after body.
 */
static void ifNotMatched(void) {
    copy(SFLAG, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
}

/*
 * State handler: VALUE
 *
 * Skip whitespace, then dispatch on character.
 * Uses sequential equality tests with HANDLED flag to prevent double-match.
 * Each case: if not handled && INP==char, run case code, set HANDLED=1.
 */
static void stateValue(void) {
    skipWhitespace();
    setCell(SFLAG, 0); /* internal "matched" flag — NOT HANDLED */

    /* Case '"' (34) — start string */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 34);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_STRING);
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case '-' (45) — start number with minus */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 45);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_NUMBER);
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case '0' (48) — start number, leading zero */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 48);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_NUMBER);
    setCell(SUB, 1); /* leading zero flag */
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case '1'-'9' — start number */
    ifNotMatched();
    isDigit(DISP); /* use DISP as temp result, not SFLAG (SFLAG is our matched flag) */
    beginLoop(DISP); clearCell(DISP);
    printCell(INP);
    setCell(STATE, S_NUMBER);
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case '[' (91) — start array */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 91);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    /* Don't push return state here — stateArrAfter2 handles element pushes.
     * When ] is found, stateArrAfter2 calls valueComplete which pops the caller. */
    setCell(STATE, S_ARR_AFTER);
    setCell(FIRST, 1);
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case 'f' (102) — false */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 102);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_LITERAL);
    setCell(SUB, 4);
    setCell(LTYPE, 2); /* false */
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case 'n' (110) — null */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 110);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_LITERAL);
    setCell(SUB, 3);
    setCell(LTYPE, 1); /* null */
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case 't' (116) — true */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 116);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_LITERAL);
    setCell(SUB, 3);
    setCell(LTYPE, 0); /* true */
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Case '{' (123) — start object */
    ifNotMatched();
    copy(INP, TMP2, TMP3); decCell(TMP2, 123);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    printCell(INP);
    /* Don't push return state here — stateObjKey/After handle element pushes.
     * When } is found, they call valueComplete which pops the caller. */
    setCell(STATE, S_OBJ_KEY);
    setCell(FIRST, 1);
    setCell(SFLAG, 1);
    endLoop();
    endLoop();

    /* Default: if not matched, error */
    ifNotMatched();
    setCell(STATE, S_HALT);
    endLoop();
}

/* State handler: STRING */
static void stateString2(void) {
    setCell(HANDLED, 0);

    /* Check for " */
    copy(INP, TMP2, TMP3);
    decCell(TMP2, 34);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is quote */
    clearCell(TMP3);
    printCell(INP);
    valueComplete();
    setCell(HANDLED, 1);
    endLoop();

    /* If not handled, check backslash */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* not handled yet */
    clearCell(TMP3);

    copy(INP, TMP2, TMP3);
    decCell(TMP2, 92); /* \ */
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is backslash */
    clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_STR_ESC);
    setCell(HANDLED, 1);
    endLoop();

    /* If still not handled, regular char */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* not handled = regular char */
    clearCell(TMP3);
    printCell(INP); /* output char, stay in STRING */
    endLoop();

    endLoop(); /* end not-handled-by-quote */
}

/* State handler: STR_ESC */
static void stateStrEsc2(void) {
    setCell(HANDLED, 0);

    /* Check for 'u' (117) */
    copy(INP, TMP2, TMP3);
    decCell(TMP2, 117);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is 'u' */
    clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_UNICODE);
    setCell(SUB, 4);
    setCell(HANDLED, 1);
    endLoop();

    /* If not 'u', just output and return to STRING */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* not handled */
    clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_STRING);
    endLoop();
}

/* State handler: UNICODE */
static void stateUnicode2(void) {
    printCell(INP);
    decCell(SUB, 1);

    /* If sub == 0, return to STRING */
    copy(SUB, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* sub was 0 */
    clearCell(TMP3);
    setCell(STATE, S_STRING);
    endLoop();
}

/* NUMBER HANDLER */
static void stateNumberFinal(void) {
    /* Determine if INP is a number-continuation char using cascade on DISP */
    copy(INP, DISP, TMP2);
    setCell(SFLAG, 1); /* assume it IS a number char */

    decCell(DISP, 43); /* test + */
    moveTo(DISP);
    emit("["); /* not + */
    dec(2); emit("["); /* not - (45) */
    dec(1); emit("["); /* not . (46) */
    dec(2); emit("["); /* not 0 (48) */
    for(int i = 1; i <= 9; i++) { dec(1); emit("["); } /* not 1-9 */
    dec(12); emit("["); /* not E (69) */
    dec(32); emit("["); /* not e (101) */

    /* DEFAULT: not a number char */
    clearCell(SFLAG);
    clearCell(DISP);

    emit("]"); /* e */
    emit("]"); /* E */
    for(int i = 9; i >= 0; i--) emit("]"); /* digits */
    emit("]"); /* . */
    emit("]"); /* - */
    emit("]"); /* + */
    /* ptr at DISP (or SFLAG=0 from case blocks) */

    /* Now: SFLAG=1 if number continues, SFLAG=0 if terminated */
    /* Branch on SFLAG using copy */
    copy(SFLAG, TMP4, TMP2);
    /* TMP4 = SFLAG value */
    setCell(TMP5, 1); /* assume number terminated (branch 2) */

    /* Branch 1: TMP4 nonzero -> output char, number continues */
    beginLoop(TMP4);
    clearCell(TMP4);
    clearCell(TMP5); /* don't do branch 2 */
    printCell(INP);
    endLoop();

    /* Branch 2: TMP5 nonzero -> pushback and complete number */
    beginLoop(TMP5);
    clearCell(TMP5);
    copy(INP, PUSHBACK, TMP2);
    valueComplete();
    endLoop();
}

/* State handler: LITERAL */
static void stateLiteral2(void) {
    printCell(INP);
    decCell(SUB, 1);

    /* If sub == 0, literal complete */
    copy(SUB, TMP2, TMP3);
    setCell(TMP3, 1); /* assume done */
    beginLoop(TMP2); /* sub nonzero */
    clearCell(TMP3);
    clearCell(TMP2);
    endLoop();
    beginLoop(TMP3); /* sub was 0 -> done */
    clearCell(TMP3);
    valueComplete();
    endLoop();
}

/* State handler: ROOT_DONE */
static void stateRootDone2(void) {
    isWhitespace(HANDLED);
    /* If whitespace, stay in ROOT_DONE (just consume) */
    /* If not ws, error */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1); /* assume not ws */
    beginLoop(TMP2); /* was ws */
    clearCell(TMP3);
    clearCell(TMP2);
    endLoop();
    beginLoop(TMP3); /* not ws -> error */
    clearCell(TMP3);
    setCell(STATE, S_HALT);
    endLoop();
}

/* State handler: ARR_AFTER */
static void stateArrAfter2(void) {
    skipWhitespace();
    setCell(HANDLED, 0);

    /* Check for ] (93) */
    copy(INP, TMP2, TMP3);
    decCell(TMP2, 93);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is ] */
    clearCell(TMP3);
    printCell(INP);
    valueComplete(); /* return to caller of the array */
    setCell(HANDLED, 1);
    endLoop();

    /* If not handled: check first flag or comma */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* not ] */
    clearCell(TMP3);

    /* Check FIRST flag */
    copy(FIRST, TMP2, TMP3);
    setCell(TMP3, 1); /* assume not first */
    beginLoop(TMP2); /* first element */
    clearCell(TMP2);
    clearCell(TMP3);
    clearCell(FIRST);
    /* Pushback current char, enter VALUE */
    copy(INP, PUSHBACK, TMP4);
    pushReturnState(RET_ARR);
    setCell(STATE, S_VALUE);
    setCell(HANDLED, 1);
    endLoop();

    /* If not first: check comma */
    beginLoop(TMP3); /* TMP3=1 means not first */
    clearCell(TMP3);

    copy(INP, TMP2, TMP3);
    decCell(TMP2, 44); /* comma */
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is comma */
    clearCell(TMP3);
    printCell(INP);
    pushReturnState(RET_ARR);
    setCell(STATE, S_VALUE);
    setCell(HANDLED, 1);
    endLoop();

    /* Not comma -> error */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3); setCell(STATE, S_HALT); endLoop();

    endLoop(); /* end not-first */
    endLoop(); /* end not-] */
}

/* State handler: OBJ_AFTER */
static void stateObjAfter2(void) {
    skipWhitespace();
    setCell(HANDLED, 0);

    /* Check for } (125) */
    copy(INP, TMP2, TMP3);
    decCell(TMP2, 125);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is } */
    clearCell(TMP3);
    printCell(INP);
    valueComplete(); /* return to caller of the object */
    setCell(HANDLED, 1);
    endLoop();

    /* Check for comma */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* not handled */
    clearCell(TMP3);

    copy(INP, TMP2, TMP3);
    decCell(TMP2, 44);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is comma */
    clearCell(TMP3);
    printCell(INP);
    setCell(STATE, S_OBJ_KEY);
    setCell(HANDLED, 1);
    endLoop();

    /* Error */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3); setCell(STATE, S_HALT); endLoop();

    endLoop(); /* end not-} */
}

/* State handler: OBJ_COLON */
static void stateObjColon2(void) {
    skipWhitespace();
    setCell(HANDLED, 0);

    /* Check for : (58) */
    copy(INP, TMP2, TMP3);
    decCell(TMP2, 58);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is colon */
    clearCell(TMP3);
    printCell(INP);
    pushReturnState(RET_OBJ);
    setCell(STATE, S_VALUE);
    setCell(HANDLED, 1);
    endLoop();

    /* Error */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3); setCell(STATE, S_HALT); endLoop();
}

/* State handler: OBJ_KEY */
static void stateObjKey2(void) {
    skipWhitespace();
    setCell(HANDLED, 0);

    /* Check for } (125) - empty object */
    copy(INP, TMP2, TMP3);
    decCell(TMP2, 125);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is } */
    clearCell(TMP3);
    printCell(INP);
    valueComplete(); /* return to caller of the object */
    setCell(HANDLED, 1);
    endLoop();

    /* Check for " (34) */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* not } */
    clearCell(TMP3);

    copy(INP, TMP2, TMP3);
    decCell(TMP2, 34);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); /* is " */
    clearCell(TMP3);
    printCell(INP);
    clearCell(FIRST);
    pushReturnState(RET_COLON);
    setCell(STATE, S_STRING);
    setCell(HANDLED, 1);
    endLoop();

    /* Error */
    copy(HANDLED, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3); setCell(STATE, S_HALT); endLoop();

    endLoop(); /* end not-} */
}

/* valueComplete: a value finished parsing. Check depth, pop stack if needed. */
static void valueComplete(void) {
    /* If depth == 0, go to ROOT_DONE */
    copy(DEPTH, TMP2, TMP3);
    setCell(TMP3, 1); /* assume depth=0 */
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    setCell(STATE, S_ROOT_DONE);
    endLoop();

    /* If depth > 0, pop */
    copy(DEPTH, TMP2, TMP3);
    beginLoop(TMP2); clearCell(TMP2);
    popReturnState();
    endLoop();
}

/* pushReturnState: push retVal to stack[depth], increment depth */
static void pushReturnState(int retVal) {
    for(int d = 0; d < 20; d++) {
        copy(DEPTH, TMP2, TMP3);
        if(d > 0) decCell(TMP2, d);
        setCell(TMP3, 1);
        beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
        beginLoop(TMP3); /* depth == d */
        clearCell(TMP3);
        setCell(STACK + d, retVal);
        endLoop();
    }
    incCell(DEPTH, 1);
}

/* popReturnState: decrement depth, read stack[depth], dispatch */
static void popReturnState(void) {
    decCell(DEPTH, 1);

    /* Read stack[depth] into RETVAL */
    clearCell(RETVAL);
    for(int d = 0; d < 20; d++) {
        copy(DEPTH, TMP2, TMP3);
        if(d > 0) decCell(TMP2, d);
        setCell(TMP3, 1);
        beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
        beginLoop(TMP3); clearCell(TMP3);
        copy(STACK + d, RETVAL, TMP2);
        endLoop();
    }

    /* Dispatch on RETVAL: 0=ROOT_DONE, 1=ARR_AFTER, 2=OBJ_AFTER, 3=OBJ_COLON */
    copy(RETVAL, TMP2, TMP3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    setCell(STATE, S_ROOT_DONE);
    endLoop();

    copy(RETVAL, TMP2, TMP3);
    decCell(TMP2, 1);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    setCell(STATE, S_ARR_AFTER);
    clearCell(FIRST);
    endLoop();

    copy(RETVAL, TMP2, TMP3);
    decCell(TMP2, 2);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    setCell(STATE, S_OBJ_AFTER);
    endLoop();

    copy(RETVAL, TMP2, TMP3);
    decCell(TMP2, 3);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    setCell(STATE, S_OBJ_COLON);
    endLoop();

    clearCell(RETVAL);
}

/*
 * State dispatch helper: test if the SAVED state (TMP1) == stateVal, run handler if so.
 * TMP1 must be set to the original STATE value before the dispatch sequence begins.
 * This prevents handlers that modify STATE from triggering later dispatches.
 */
static void stateDispatch(int stateVal, void (*handler)(void)) {
    copy(TMP1, DISP, TMP2);
    decCell(DISP, stateVal);
    setCell(TMP6, 1); /* use TMP6 as dispatch flag — NOT HANDLED (handlers use HANDLED) */
    beginLoop(DISP); /* not this state */
    clearCell(TMP6);
    clearCell(DISP);
    endLoop();
    beginLoop(TMP6); /* this state */
    clearCell(TMP6);
    handler();
    endLoop();
}

int main(void) {
    /* === Init === */
    for(int i = 0; i <= 20; i++) clearCell(i);
    for(int i = 31; i <= 50; i++) clearCell(i);
    setCell(STATE, S_VALUE);

    /* === Main loop === */
    setCell(RUNNING, 1);

    beginLoop(RUNNING);
    clearCell(RUNNING);

    /* Read char: check pushback first */
    copy(PUSHBACK, TMP4, TMP2);
    clearCell(PUSHBACK);
    /* If TMP4 nonzero, use it as input */
    setCell(TMP5, 1); /* assume no pushback = need read */
    beginLoop(TMP4); /* had pushback */
    clearCell(TMP5);
    clearCell(INP);
    moveCell(TMP4, INP);
    endLoop();
    /* If TMP5 nonzero, read from stdin */
    beginLoop(TMP5);
    clearCell(TMP5);
    clearCell(INP); /* clear before read for no-change EOF detection */
    moveTo(INP); putchar(',');
    endLoop();

    /* Check for EOF: INP==0 means EOF (since we cleared before read) */
    copy(INP, TMP2, TMP3);
    setCell(TMP3, 1); /* assume EOF */
    beginLoop(TMP2); /* not EOF */
    clearCell(TMP3);
    clearCell(TMP2);
    endLoop();
    beginLoop(TMP3); /* EOF */
    clearCell(TMP3);
    /* On EOF: if in NUMBER state, complete the number */
    copy(STATE, TMP2, TMP3);
    decCell(TMP2, S_NUMBER);
    setCell(TMP3, 1);
    beginLoop(TMP2); clearCell(TMP3); clearCell(TMP2); endLoop();
    beginLoop(TMP3); clearCell(TMP3);
    valueComplete();
    endLoop();
    /* Set state to halt */
    setCell(STATE, S_HALT);
    endLoop();

    /* Only dispatch if state != 0 */
    copy(STATE, TMP2, TMP3);
    beginLoop(TMP2); /* state nonzero */
    clearCell(TMP2);

    /* Save STATE to TMP1 for dispatch (so handlers can modify STATE) */
    copy(STATE, TMP1, TMP2);

    /* State dispatch (reads from TMP1, not STATE) */
    stateDispatch(S_VALUE, stateValue);
    stateDispatch(S_STRING, stateString2);
    stateDispatch(S_NUMBER, stateNumberFinal);
    stateDispatch(S_LITERAL, stateLiteral2);
    stateDispatch(S_ROOT_DONE, stateRootDone2);
    stateDispatch(S_ARR_AFTER, stateArrAfter2);
    stateDispatch(S_OBJ_AFTER, stateObjAfter2);
    stateDispatch(S_OBJ_COLON, stateObjColon2);
    stateDispatch(S_OBJ_KEY, stateObjKey2);
    stateDispatch(S_STR_ESC, stateStrEsc2);
    stateDispatch(S_UNICODE, stateUnicode2);

    endLoop(); /* end state nonzero */

    /* Set running flag = 1 if state is still nonzero */
    copy(STATE, TMP2, TMP3);
    beginLoop(TMP2); /* state nonzero */
    setCell(RUNNING, 1);
    clearCell(TMP2);
    endLoop();

    endLoop(); /* end main loop */

    putchar('\n');
    return 0;
}
