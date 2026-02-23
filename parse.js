#!/usr/bin/env node
/**
 * JSON Parser - Executable Entry Point
 * 
 * Usage: node parse.js < input.json
 *        node parse.js '{"key": "value"}'
 */

import { parse, JsonParseError } from './src/json-parser.js';

const input = process.argv[2] || '';

if (!input) {
  console.error('Usage: parse.js <json-string>');
  console.error('   Or: parse.js < input.json');
  process.exit(1);
}

try {
  const result = parse(input);
  console.log(JSON.stringify(result));
} catch (e) {
  if (e instanceof JsonParseError) {
    console.error(`JsonParseError: ${e.message} at position ${e.position}`);
    process.exit(1);
  }
  throw e;
}
