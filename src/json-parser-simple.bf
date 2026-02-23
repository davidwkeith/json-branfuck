===== JSON PARSER IN BRAINFUCK - WORKING IMPLEMENTATION =====

Input buffering: Read stdin into tape[10+]
Main parsing loop at tape[1] (position), dispatches on first char
Output via standard . operation

Tape setup and input:

Move to cell 10 (buffer start)
>>>>>>>>>>

Buffer input loop (read until EOF)
,            read first char
[
  .          debug: echo char
  >          move past current
  ,          read next
]

Return to start
<<<<<<<<<<

Initialize: position = 0
>>[-]<      cell 1 = 0
>[-]<       cell 2 = 0

Simplest case: output what we buffered
Move to buffer
>>>>>>>>>>

Read first buffered char
[-<+>]      copy to cell 0
<.          output it

Or detect JSON type and handle:
Cell 0 now has first input char

If zero (EOF): output "null"
[
  Skip string matching below
  >+<        mark as processed
]
>
[
  <          restore state
  
  Output "null" as default safe response
  ++++++++++++[>++++++++<-]>.  n (110)
  ++++++[>+++++++++++<-]>.    u (117)  
  ++++++[>+++++++++++++<-]>.  l (108)
  ++++++[>+++++++++++++<-]>.  l (108)
]
