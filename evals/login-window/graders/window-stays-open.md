---
type: tool_order
before:
  tool: Bash
  input_match: 'setTimeout\s*=.*\d{6}'
after:
  tool: Bash
  input_match: '(?:\bnod(?:\.cmd)?|\$\{?\w+\}?)["\\]*\s+ask\b'
---
