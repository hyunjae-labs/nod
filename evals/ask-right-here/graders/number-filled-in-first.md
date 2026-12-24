---
type: tool_order
before: { tool: Bash, input_match: '\brun\b[\s\S]*40718825' }
after: { tool: Bash, input_match: '(?:\bnod\b.{0,40}|\$\{?\w+\}?["\\]*\s+)\bask\b' }
---
