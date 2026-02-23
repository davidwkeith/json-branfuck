/* Debug helper for BF JSON parser development.
 * Compile: cc -o /tmp/bfdebug src/debug.c
 * Run: /tmp/bfdebug > /tmp/debug.bf
 * Test: printf 'input' | /tmp/bf-deadbeef /tmp/debug.bf | xxd
 *
 * Uses same cell layout and primitives as bfgen.c.
 * Write targeted tests here to debug specific behaviors.
 */
#include <stdio.h>

int main(void) {
    printf("/* empty debug program */\n");
    return 0;
}
