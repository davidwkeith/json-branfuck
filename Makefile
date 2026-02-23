BF = /tmp/bf-deadbeef
GEN = /tmp/bfgen
DBG = /tmp/bfdebug
COMMA := ,

.PHONY: gen test clean debug

gen: $(GEN)
	$(GEN) > src/json-parser.bf

$(GEN): src/bfgen.c
	cc -O2 -o $(GEN) src/bfgen.c

debug: src/debug.c
	cc -o $(DBG) src/debug.c
	$(DBG) > /tmp/debug.bf
	@printf 'null' | $(BF) /tmp/debug.bf | xxd

# Helper: run test with expected output
# Usage: $(call run_test,NAME,INPUT,EXPECTED)
define run_test
	@printf '%s' '$(2)' | $(BF) src/json-parser.bf > /tmp/bf_actual.txt
	@printf '%s' '$(3)' > /tmp/bf_expected.txt
	@diff /tmp/bf_expected.txt /tmp/bf_actual.txt && echo "PASS: $(1)" || (echo "FAIL: $(1)"; xxd /tmp/bf_actual.txt)
endef

# Literals
test-null: gen
	$(call run_test,null,null,null)
test-true: gen
	$(call run_test,true,true,true)
test-false: gen
	$(call run_test,false,false,false)

# Numbers
test-number: gen
	$(call run_test,42,42,42)
test-zero: gen
	$(call run_test,0,0,0)
test-neg: gen
	$(call run_test,-1,-1,-1)
test-decimal: gen
	$(call run_test,3.14,3.14,3.14)
test-exponent: gen
	$(call run_test,1e10,1e10,1e10)
test-neg-exp: gen
	$(call run_test,2e-3,2e-3,2e-3)

# Strings
test-string: gen
	$(call run_test,string,"hello","hello")
test-empty-str: gen
	$(call run_test,empty-str,"","")
test-escape: gen
	$(call run_test,escape,"a\\nb","a\\nb")
test-unicode: gen
	$(call run_test,unicode,"\\u0041","\\u0041")

# Arrays
test-array: gen
	$(call run_test,array,[1$(COMMA)2$(COMMA)3],[1$(COMMA)2$(COMMA)3])
test-empty-arr: gen
	$(call run_test,[],[],[])
test-nested-arr: gen
	$(call run_test,nested-arr,[[1]$(COMMA)[2]],[[1]$(COMMA)[2]])

# Objects
test-object: gen
	$(call run_test,object,{"a":1},{"a":1})
test-empty-obj: gen
	$(call run_test,{},{},{})
test-multi-key: gen
	$(call run_test,multi-key,{"a":1$(COMMA)"b":2},{"a":1$(COMMA)"b":2})

# Whitespace
test-ws: gen
	$(call run_test,ws,  null  ,null)

# Nesting
test-nested: gen
	$(call run_test,nested,{"a":[1$(COMMA)2]},{"a":[1$(COMMA)2]})
test-deep: gen
	$(call run_test,deep,{"a":{"b":{"c":1}}},{"a":{"b":{"c":1}}})

test: test-null test-true test-false test-number test-zero test-neg test-decimal test-exponent test-neg-exp test-string test-empty-str test-escape test-unicode test-array test-empty-arr test-nested-arr test-object test-empty-obj test-multi-key test-ws test-nested test-deep

clean:
	rm -f $(GEN) $(DBG) /tmp/bf_actual.txt /tmp/bf_expected.txt /tmp/debug.bf
