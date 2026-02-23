/**
 * Test suite for JSON Parser
 */

import { parse, JsonParseError } from './json-parser.js';

const tests = [
  // Primitives
  { input: 'null', expected: null, name: 'null value' },
  { input: 'true', expected: true, name: 'boolean true' },
  { input: 'false', expected: false, name: 'boolean false' },
  
  // Numbers
  { input: '0', expected: 0, name: 'zero' },
  { input: '42', expected: 42, name: 'integer' },
  { input: '-42', expected: -42, name: 'negative integer' },
  { input: '3.14', expected: 3.14, name: 'decimal' },
  { input: '1.0e2', expected: 100, name: 'scientific notation uppercase' },
  { input: '1.0e+2', expected: 100, name: 'scientific notation with plus' },
  { input: '1.0e-2', expected: 0.01, name: 'scientific notation negative exponent' },
  
  // Strings
  { input: '""', expected: '', name: 'empty string' },
  { input: '"hello"', expected: 'hello', name: 'simple string' },
  { input: '"hello\\nworld"', expected: 'hello\nworld', name: 'escaped newline' },
  { input: '"\\""', expected: '"', name: 'escaped quote' },
  { input: '"\\\\"', expected: '\\', name: 'escaped backslash' },
  { input: '"\\/"', expected: '/', name: 'escaped forward slash' },
  { input: '"\\b\\f\\r\\t"', expected: '\b\f\r\t', name: 'various escapes' },
  { input: '"\\u0041"', expected: 'A', name: 'unicode escape' },
  { input: '"\\u03B1"', expected: 'α', name: 'unicode greek alpha' },
  
  // Arrays
  { input: '[]', expected: [], name: 'empty array' },
  { input: '[1]', expected: [1], name: 'single element array' },
  { input: '[1,2,3]', expected: [1, 2, 3], name: 'array of numbers' },
  { input: '[1, 2, 3]', expected: [1, 2, 3], name: 'array with whitespace' },
  { input: '[null, true, false, 42, "str"]', expected: [null, true, false, 42, 'str'], name: 'mixed array' },
  { input: '[[1,2],[3,4]]', expected: [[1, 2], [3, 4]], name: 'nested array' },
  { input: '[ [ 1 , 2 ] , [ 3 , 4 ] ]', expected: [[1, 2], [3, 4]], name: 'nested array with whitespace' },
  
  // Objects
  { input: '{}', expected: {}, name: 'empty object' },
  { input: '{"a":1}', expected: { a: 1 }, name: 'simple object' },
  { input: '{"a":1,"b":2}', expected: { a: 1, b: 2 }, name: 'object with multiple keys' },
  { input: '{"a": 1, "b": 2}', expected: { a: 1, b: 2 }, name: 'object with whitespace' },
  { input: '{"a":{"b":1}}', expected: { a: { b: 1 } }, name: 'nested object' },
  { input: '{"a":[1,2]}', expected: { a: [1, 2] }, name: 'object with array value' },
  { input: '{"duplicate":"last"}', expected: { duplicate: 'last' }, name: 'duplicate keys use last value' },
  
  // Complex
  { input: '{"users":[{"name":"Alice","age":30},{"name":"Bob","age":25}]}', 
    expected: { users: [{ name: 'Alice', age: 30 }, { name: 'Bob', age: 25 }] },
    name: 'complex nested structure' },
  
  // Whitespace handling
  { input: '  null  ', expected: null, name: 'whitespace around value' },
  { input: '\n[\n1\n,\n2\n]\n', expected: [1, 2], name: 'newlines in array' },
  { input: '\t{\t"a"\t:\t1\t}\t', expected: { a: 1 }, name: 'tabs in object' },
];

const errors = [
  { input: '', name: 'empty input' },
  { input: 'undefined', name: 'undefined literal' },
  { input: '01', name: 'leading zero' },
  { input: '-', name: 'minus without number' },
  { input: '+"5"', name: 'plus sign' },
  { input: '.5', name: 'decimal without leading digit' },
  { input: '5.', name: 'decimal without trailing digit' },
  { input: '5e', name: 'exponent without value' },
  { input: '[1,]', name: 'trailing comma in array' },
  { input: '{"a":1,}', name: 'trailing comma in object' },
  { input: '{1:1}', name: 'non-string key' },
  { input: '{"a":1:2}', name: 'missing comma in object' },
  { input: '[1 2]', name: 'missing comma in array' },
  { input: '"unterminated', name: 'unterminated string' },
  { input: '"\\u00"', name: 'invalid unicode escape' },
  { input: 'null extra', name: 'trailing content' },
  { input: '{]', name: 'mismatched brackets' },
];

// Run tests
let passed = 0;
let failed = 0;

console.log('=== PASSING TESTS ===\n');

for (const test of tests) {
  try {
    const result = parse(test.input);
    if (JSON.stringify(result) === JSON.stringify(test.expected)) {
      console.log(`✓ ${test.name}`);
      passed++;
    } else {
      console.log(`✗ ${test.name}`);
      console.log(`  Expected: ${JSON.stringify(test.expected)}`);
      console.log(`  Got: ${JSON.stringify(result)}`);
      failed++;
    }
  } catch (e) {
    console.log(`✗ ${test.name} - threw error: ${e.message}`);
    failed++;
  }
}

console.log('\n=== ERROR TESTS ===\n');

for (const test of errors) {
  try {
    const result = parse(test.input);
    console.log(`✗ ${test.name} - should have thrown but got: ${JSON.stringify(result)}`);
    failed++;
  } catch (e) {
    if (e instanceof JsonParseError) {
      console.log(`✓ ${test.name} - error: ${e.message} at position ${e.position}`);
      passed++;
    } else {
      console.log(`✗ ${test.name} - wrong error type: ${e.message}`);
      failed++;
    }
  }
}

console.log(`\n=== SUMMARY ===`);
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
console.log(`Total: ${passed + failed}`);
